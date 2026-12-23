"""Changes that waited on a device while a person was erased (docs/dev/trash.md, "Changes that arrive after an erasure")."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import erasures, trash_snapshots
from app.services.tokens import sha256_hex

from .factors import sign_in, unique_email
from .test_courses import SEALED
from .test_exercise_scores import _exam_with_submission

pytestmark = pytest.mark.asyncio

ANNA = "a" * 64
SECOND = 1_000
MINUTE = 60 * SECOND
HOUR = 60 * MINUTE
ERASURE = {"X-Results-Write": "erasure"}


def waiting(ms: int | str) -> dict[str, str]:
    return {"X-Waiting-Ms": str(ms)}


async def _add_student(client: AsyncClient, exam_id: str, headers: dict[str, str] | None = None, pseudonym: str = ANNA) -> Response:
    body = {"pseudonym_hmac": pseudonym, "pseudonym_version": 1,
            "pii_ciphertext_b64": SEALED["payload_ciphertext_b64"], "iv_b64": SEALED["payload_iv_b64"], "encryption_salt_b64": SEALED["key_id_b64"]}
    return await client.post(f"/api/v1/exams/{exam_id}/students", json=body, headers=headers)


async def _add_paper(client: AsyncClient, exam_id: str, headers: dict[str, str] | None = None) -> Response:
    body = {"id": str(uuid.uuid4()), "pseudonym_hmac": ANNA, "pseudonym_version": 1}
    return await client.post(f"/api/v1/exams/{exam_id}/submissions", json=body, headers=headers)


async def _erase(client: AsyncClient, exam_id: str, headers: dict[str, str] | None = None) -> None:
    resp = await client.delete(f"/api/v1/exams/{exam_id}/students/{ANNA}?permanent=true", headers={**ERASURE, **(headers or {})})
    assert resp.status_code == 204, resp.text


async def _rows(client: AsyncClient, exam_id: str) -> tuple[int, int]:
    base = f"/api/v1/exams/{exam_id}"
    return len((await client.get(f"{base}/students")).json()), len((await client.get(f"{base}/submissions")).json())


@pytest.fixture
async def exam_id(client: AsyncClient, db: AsyncSession) -> str:
    return (await _exam_with_submission(client, db, unique_email("waited")))[0]


async def test_a_change_made_before_the_erasure_answers_410(client: AsyncClient, exam_id: str) -> None:
    await _erase(client, exam_id)
    for add in (_add_student, _add_paper):
        refused = await add(client, exam_id, waiting(HOUR))
        assert (refused.status_code, refused.headers["code"]) == (410, "ERR_PERSON_ERASED")
    assert await _rows(client, exam_id) == (0, 0)


async def test_adding_the_same_person_again_works_at_once_and_after_waiting(client: AsyncClient, exam_id: str) -> None:
    await _erase(client, exam_id)
    # Sent at once: no waiting time. Queued after the erasure: a wait shorter than the erasure is old.
    assert (await _add_student(client, exam_id)).status_code == 201
    assert (await _add_paper(client, exam_id, waiting(0))).status_code == 201
    assert await _rows(client, exam_id) == (1, 1)
    # A change from before the erasure leaves the person's new record alone.
    assert (await _add_student(client, exam_id, waiting(HOUR))).status_code == 410
    assert await _rows(client, exam_id) == (1, 1)


async def test_erased_and_added_again_without_a_connection(client: AsyncClient, exam_id: str) -> None:
    """Both wait on one device: the erasure counts from when it was asked for, not from when it arrived."""
    await _erase(client, exam_id, waiting(20 * MINUTE))
    assert (await _add_student(client, exam_id, waiting(20 * MINUTE - 5 * SECOND))).status_code == 201
    assert (await _add_paper(client, exam_id, waiting(10 * MINUTE))).status_code == 201
    assert (await _add_student(client, exam_id, waiting(HOUR))).status_code == 410


async def test_only_an_announced_erasure_counts(client: AsyncClient, exam_id: str) -> None:
    """The web app also removes unused placeholder students for good; a scan waiting for one must still arrive."""
    resp = await client.delete(f"/api/v1/exams/{exam_id}/students/{ANNA}?permanent=true")
    assert resp.status_code == 204
    assert (await _add_student(client, exam_id, waiting(HOUR))).status_code == 201
    assert (await _add_paper(client, exam_id, waiting(HOUR))).status_code == 201


async def test_other_people_exams_and_accounts_are_not_affected(
    client: AsyncClient, exam_id: str, client_factory: Any, db: AsyncSession
) -> None:
    created = await client.post("/api/v1/exams", json={"title": "Second", "retention_until": "2027-12-31"})
    other_exam = created.json()["id"]
    await _erase(client, exam_id)
    assert (await _add_student(client, exam_id, waiting(HOUR), pseudonym="c" * 64)).status_code == 201
    # The same version-1 value in another exam.
    assert (await _add_student(client, other_exam, waiting(HOUR))).status_code == 201
    (colleague,) = await client_factory(1)
    foreign = (await _exam_with_submission(colleague, db, unique_email("colleague")))[0]
    assert (await _add_student(colleague, foreign, waiting(HOUR))).status_code == 201


@pytest.mark.parametrize("value", ["", "abc", "-5", "1.5"])
async def test_an_unreadable_waiting_time_is_like_none(client: AsyncClient, exam_id: str, value: str) -> None:
    await _erase(client, exam_id)
    assert (await _add_student(client, exam_id, waiting(value))).status_code == 201


async def test_a_very_long_wait_is_older_than_any_erasure(client: AsyncClient, exam_id: str) -> None:
    await _erase(client, exam_id)
    assert (await _add_student(client, exam_id, waiting("9" * 400))).status_code == 410


async def test_the_log_keeps_the_time_the_deletion_ran(client: AsyncClient, exam_id: str, db: AsyncSession) -> None:
    await _erase(client, exam_id, waiting(HOUR))
    asked_target = erasures.exam_student(uuid.UUID(exam_id), ANNA)
    newest = select(AuditLog.created_at).order_by(AuditLog.created_at.desc()).limit(1)
    asked = await db.scalar(newest.where(AuditLog.target_hash == sha256_hex(asked_target)))
    ran = await db.scalar(newest.where(AuditLog.target_hash == sha256_hex(ANNA)))
    assert asked is not None
    assert ran is not None
    assert (ran - asked).total_seconds() > 3600


async def test_the_erasure_reaches_what_a_write_put_into_the_trash_while_it_waited(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    exam_id, _, paper = await _exam_with_submission(client, db, unique_email("waitedtrash"))
    layer = {"id": paper, "pseudonym_hmac": ANNA, "pseudonym_version": 1,
             "annotation_ciphertext_b64": SEALED["payload_ciphertext_b64"], "annotation_iv_b64": SEALED["payload_iv_b64"]}
    assert (await client.post(f"/api/v1/exams/{exam_id}/submissions", json=layer)).status_code == 201
    begin = erasures.begin

    async def after_a_cleared_layer(session: AsyncSession, teacher: Teacher) -> None:
        """The write that held the account lock commits just before the erasure gets it."""
        snap = await trash_snapshots.snapshot_grading(session, uuid.UUID(paper), scores=False)
        now = datetime.now(UTC)
        session.add(TrashItem(teacher_id=teacher.id, group_id=uuid.uuid4(), kind="annotations", exam_id=uuid.UUID(exam_id),
                              label={"pseudonym_hmac": ANNA}, payload=snap.encode(), blob_refs=[], deleted_at=now, purge_after=now + timedelta(days=7)))
        await session.flush()
        await begin(session, teacher)

    monkeypatch.setattr(erasures, "begin", after_a_cleared_layer)
    await _erase(client, exam_id)
    assert (await db.scalars(select(TrashItem.id).where(TrashItem.exam_id == uuid.UUID(exam_id)))).all() == []


# --- roster students, seats and teams ----------------------------------------------------------


async def _course(client: AsyncClient, db: AsyncSession) -> tuple[str, str]:
    await sign_in(client, db, unique_email("waitedcourse"))
    course, student = str(uuid.uuid4()), str(uuid.uuid4())
    assert (await client.post("/api/v1/courses", json={"id": course, "title": "10a"})).status_code == 201
    assert (await client.put(f"/api/v1/roster/students/{student}", json=SEALED)).status_code == 200
    return course, student


async def _seats(client: AsyncClient, course: str, headers: dict[str, str] | None = None, **extra: Any) -> Response:
    return await client.patch(f"/api/v1/courses/{course}", json={"details": SEALED, **extra}, headers=headers)


async def _teams(client: AsyncClient, course: str, headers: dict[str, str] | None = None) -> Response:
    return await client.put(f"/api/v1/gradebook/items/{uuid.uuid4()}", json={**SEALED, "course_id": course}, headers=headers)


async def test_seats_and_teams_from_before_a_roster_erasure_are_asked_about(client: AsyncClient, db: AsyncSession) -> None:
    course, student = await _course(client, db)
    url = f"/api/v1/roster/students/{student}"
    # Nobody erased: waiting changes are taken.
    assert (await _seats(client, course, waiting(HOUR))).status_code == 200
    assert (await client.delete(f"{url}?permanent=true", headers=ERASURE)).status_code == 204

    assert (await client.put(url, json=SEALED, headers=waiting(HOUR))).headers["code"] == "ERR_PERSON_ERASED"
    # A stale version does not hide the question.
    for held in (await _seats(client, course, waiting(HOUR)), await _teams(client, course, waiting(HOUR)),
                 await _seats(client, course, waiting(HOUR), expected_updated_at="2020-01-01T00:00:00Z")):
        assert (held.status_code, held.headers["code"]) == (409, "ERR_ERASED_SINCE")
    new_course = {"id": str(uuid.uuid4()), "title": "10b", "details": SEALED}
    assert (await client.post("/api/v1/courses", json=new_course, headers=waiting(HOUR))).status_code == 409

    # Confirmed by the teacher (sent without a waiting time), made later, or without seats: taken.
    assert (await _seats(client, course)).status_code == 200
    assert (await _teams(client, course, waiting(0))).status_code == 200
    renamed = await client.patch(f"/api/v1/courses/{course}", json={"title": "10c"}, headers=waiting(HOUR))
    assert renamed.status_code == 200
    # Added again on purpose: a new student with an id of their own.
    assert (await client.put(f"/api/v1/roster/students/{uuid.uuid4()}", json=SEALED, headers=waiting(0))).status_code == 200


async def test_ordinary_deletes_and_exam_erasures_do_not_hold_seats(client: AsyncClient, db: AsyncSession, exam_id: str) -> None:
    await _erase(client, exam_id)
    course, student = str(uuid.uuid4()), str(uuid.uuid4())
    await client.post("/api/v1/courses", json={"id": course, "title": "10a"})
    await client.put(f"/api/v1/roster/students/{student}", json=SEALED)
    assert (await client.delete(f"/api/v1/roster/students/{student}")).status_code == 204
    assert (await _seats(client, course, waiting(HOUR))).status_code == 200
