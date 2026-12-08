"""Courses, persistent students and enrolments (issue #374)."""
from __future__ import annotations

import base64
import uuid
from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.services.courses import purge_server_roster

from .factors import sign_in, unique_email

pytestmark = pytest.mark.asyncio

_B64 = base64.b64encode
SEALED = {
    "payload_ciphertext_b64": _B64(b"sealed").decode(),
    "payload_iv_b64": _B64(bytes(12)).decode(),
    "key_id_b64": _B64(bytes(16)).decode(),
}


async def _course(client: AsyncClient, title: str = "10a Mathe") -> str:
    course_id = str(uuid.uuid4())
    resp = await client.post("/api/v1/courses", json={"id": course_id, "title": title})
    assert resp.status_code == 201, resp.text
    return course_id


async def _student(client: AsyncClient) -> str:
    student_id = str(uuid.uuid4())
    resp = await client.put(f"/api/v1/roster/students/{student_id}", json=SEALED)
    assert resp.status_code == 200, resp.text
    return student_id


async def test_course_create_is_create_only(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("course-create"))
    course_id = await _course(client)
    again = await client.post("/api/v1/courses", json={"id": course_id, "title": "x"})
    assert again.status_code == 409
    listed = (await client.get("/api/v1/courses")).json()
    assert [c["title"] for c in listed] == ["10a Mathe"]
    assert listed[0]["details"] is None


async def test_course_details_and_archive_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("course-details"))
    course_id = await _course(client)
    resp = await client.patch(
        f"/api/v1/courses/{course_id}", json={"details": SEALED, "archived": True}
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["details"]["payload_ciphertext_b64"] == SEALED["payload_ciphertext_b64"]
    assert body["archived_at"] is not None
    cleared = await client.patch(f"/api/v1/courses/{course_id}", json={"details": None})
    assert cleared.json()["details"] is None


async def test_course_reseal_with_stale_expected_updated_at_is_refused(
    client: AsyncClient, db: AsyncSession
) -> None:
    """A writer that read an older version gets 412, so its sealed copy never overwrites newer seating plans."""
    await sign_in(client, db, unique_email("course-stale"))
    course_id = await _course(client)
    url = f"/api/v1/courses/{course_id}"
    read = next(c for c in (await client.get("/api/v1/courses")).json() if c["id"] == course_id)
    first = await client.patch(url, json={"details": SEALED, "expected_updated_at": read["updated_at"]})
    assert first.status_code == 200, first.text
    second = await client.patch(url, json={"details": SEALED, "expected_updated_at": read["updated_at"]})
    assert second.status_code == 412, second.text
    assert second.headers["code"] == "ERR_SEALED_ROW_STALE"


async def test_enrolment_needs_own_course_and_student(
    client_factory, db: AsyncSession
) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("enrol-a"))
    await sign_in(bob, db, unique_email("enrol-b"))
    course_id = await _course(alice)
    student_id = await _student(alice)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    ok = await alice.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)
    assert ok.status_code == 200, ok.text
    foreign = await bob.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)
    assert foreign.status_code == 404
    # The pair is unique: a second enrolment of the same student in the course is refused.
    dup = await alice.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)
    assert dup.status_code == 409
    assert (await bob.get("/api/v1/roster/students")).json() == []


async def test_roster_student_of_another_account_is_not_overwritten(
    client_factory, db: AsyncSession
) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("roster-a"))
    await sign_in(bob, db, unique_email("roster-b"))
    student_id = await _student(alice)
    resp = await bob.put(f"/api/v1/roster/students/{student_id}", json=SEALED)
    assert resp.status_code == 404


async def test_exam_links_only_own_course(client_factory, db: AsyncSession) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("link-a"))
    await sign_in(bob, db, unique_email("link-b"))
    course_id = await _course(alice)
    retention = (date.today() + timedelta(days=365)).isoformat()
    exam = await alice.post(
        "/api/v1/exams",
        json={"title": "KA 1", "retention_until": retention, "course_id": course_id},
    )
    assert exam.status_code == 201, exam.text
    assert exam.json()["course_id"] == course_id
    foreign = await bob.post(
        "/api/v1/exams",
        json={"title": "KA 1", "retention_until": retention, "course_id": course_id},
    )
    assert foreign.status_code == 404
    unlinked = await alice.patch(f"/api/v1/exams/{exam.json()['id']}", json={"course_id": None})
    assert unlinked.json()["course_id"] is None


async def test_course_delete_goes_to_trash_and_restores_exam_link(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("course-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)).status_code == 200
    retention = (date.today() + timedelta(days=365)).isoformat()
    exam = await client.post(
        "/api/v1/exams",
        json={"title": "KA 2", "retention_until": retention, "course_id": course_id},
    )
    exam_id = exam.json()["id"]
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    assert (await client.get(f"/api/v1/exams/{exam_id}")).json()["course_id"] is None
    assert (await client.get("/api/v1/roster/enrolments")).json() == []
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [c["id"] for c in (await client.get("/api/v1/courses")).json()] == [course_id]
    assert len((await client.get("/api/v1/roster/enrolments")).json()) == 1
    assert (await client.get(f"/api/v1/exams/{exam_id}")).json()["course_id"] == course_id


async def test_stripped_course_restores_without_server_results(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Regression: a trashed course stripped of its pupil data is a title only and comes back for a hybrid account."""
    teacher = await sign_in(client, db, unique_email("course-strip"))
    course_id = await _course(client)
    student_id = await _student(client)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)).status_code == 200
    assert (await client.patch(f"/api/v1/courses/{course_id}", json={"details": SEALED})).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    await purge_server_roster(db, teacher)
    teacher.allow_server_results = False
    teacher.storage_mode = "hybrid"
    await db.commit()
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    listed = (await client.get("/api/v1/courses")).json()
    assert [c["id"] for c in listed] == [course_id]
    assert listed[0]["details"] is None


async def test_roster_reminder_setting(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("roster-reminder"))
    assert (await client.get("/api/v1/user/capabilities")).json()["roster_reminder_months"] is None
    resp = await client.put("/api/v1/user/roster-reminder", json={"roster_reminder_months": 36})
    assert resp.json()["roster_reminder_months"] == 36
    bad = await client.put("/api/v1/user/roster-reminder", json={"roster_reminder_months": 0})
    assert bad.status_code == 422


async def test_permanent_enrolment_delete_is_audited(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("enrol-audit"))
    course_id = await _course(client)
    student_id = await _student(client)
    enrolment_id = str(uuid.uuid4())
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{enrolment_id}", json=body)).status_code == 200
    resp = await client.delete(f"/api/v1/roster/enrolments/{enrolment_id}?permanent=true")
    assert resp.status_code == 204
    actions = (
        await db.execute(select(AuditLog.action).where(AuditLog.teacher_id == teacher.id))
    ).scalars().all()
    assert "DELETE" in actions
