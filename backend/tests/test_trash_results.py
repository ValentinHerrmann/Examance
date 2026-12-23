"""Results in the server trash: a browser that takes them over gets every row, only what it names is erased, and an erasure reaches every entry."""
from __future__ import annotations

import base64
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.result_delivery import ResultDelivery
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import blob_store
from app.services.trash_snapshots import decode_doc

from .factors import sign_in, unique_email
from .test_courses import SEALED, _course, _student
from .test_exercise_scores import IV_B64, _exam_with_submission
from .test_gradebook import _item
from .test_trash import _groups, _score

pytestmark = pytest.mark.asyncio

ANNA, BEN = "a7" * 32, "b7" * 32
PURGE = "/api/v1/user/purge-server-student-data"
PERMANENT = {"permanent": "true"}


async def _ids(client: AsyncClient) -> list[str]:
    resp = await client.get("/api/v1/trash/results")
    assert resp.status_code == 200, resp.text
    ids: list[str] = resp.json()
    return ids


async def _results(client: AsyncClient, entry_id: str) -> dict[str, Any]:
    resp = await client.get(f"/api/v1/trash/results/{entry_id}")
    assert resp.status_code == 200, resp.text
    body: dict[str, Any] = resp.json()
    return body


async def _paper(client: AsyncClient, exam_id: str, pseudonym: str) -> str:
    resp = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": pseudonym,
            "scan_ciphertext_b64": base64.b64encode(pseudonym.encode()).decode(),
            "scan_iv_b64": IV_B64,
        },
    )
    assert resp.status_code == 201, resp.text
    sub_id: str = resp.json()["id"]
    return sub_id


async def _payloads(db: AsyncSession, email: str) -> list[dict[str, Any]]:
    owner = select(Teacher.id).where(Teacher.email == email)
    return [decode_doc(p) for p in await db.scalars(select(TrashItem.payload).where(TrashItem.teacher_id.in_(owner)))]


@pytest.mark.parametrize("as_file", [False, True])
async def test_an_entry_hands_out_every_result_with_its_scan(
    client: AsyncClient, db: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, as_file: bool
) -> None:
    if as_file:
        monkeypatch.setattr(settings, "BLOB_STORAGE_DIR", str(tmp_path))
        monkeypatch.setattr(settings, "BLOB_STORAGE_BACKEND", "fs")
        blob_store.init()
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("take-exam"))
    await _score(client, exam_id, sub_id, exercise_id)
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204

    (entry_id,) = await _ids(client)
    body = await _results(client, entry_id)
    (group,) = await _groups(client)
    assert (body["group_id"], body["kind"], body["exam_id"]) == (group["group_id"], "exam", exam_id)
    assert (body["deleted_at"], body["purge_after"]) == (group["deleted_at"], group["purge_after"])
    assert [s["pii_ciphertext_b64"] for s in body["students"]] == [base64.b64encode(b"EncryptedPII").decode()]
    assert [(s["id"], s["has_scan"], s["scan_ciphertext_b64"]) for s in body["submissions"]] == [(sub_id, True, None)]
    assert [s["exercise_id"] for s in body["scores"]] == [exercise_id]

    scan = await client.get(f"/api/v1/trash/results/{entry_id}/scans/{sub_id}")
    assert (scan.status_code, scan.content, scan.headers["x-scan-iv"]) == (200, b"EncryptedScan", IV_B64)

    # Taken over: the exam stays restorable, its results and their scan files are gone.
    resp = await client.post(PURGE, json={"trash_entries": [entry_id]})
    assert resp.json()["purged_trash_entries"] == 1
    assert await _ids(client) == []
    if as_file:
        assert list(blob_store.iter_refs("scans")) == []
    restored = (await client.post(f"/api/v1/trash/{group['group_id']}/restore")).json()
    assert set(restored["restored"]) == {"exams", "exam_exercises", "exam_versions"}
    assert restored["skipped"] == []


async def test_without_named_entries_the_trash_waits_out_its_days(client: AsyncClient, db: AsyncSession) -> None:
    """What a web app from before the takeover sends."""
    exam_id, _, sub_id = await _exam_with_submission(client, db, unique_email("take-old"))
    assert (await client.delete(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")).status_code == 204
    before = await _groups(client)
    for kwargs in ({}, {"json": {}}, {"json": {"trash_entries": [str(uuid.uuid4())]}}):
        resp = await client.post(PURGE, **kwargs)
        assert (resp.status_code, resp.json()["purged_trash_entries"]) == (200, 0)
    assert await _groups(client) == before


async def test_only_the_named_entries_of_the_own_account_go(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, _, sub_id = await _exam_with_submission(client, db, unique_email("take-foreign"))
    assert (await client.delete(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")).status_code == 204
    (foreign,) = await _ids(client)

    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("take-own"))
    assert (await client.get(f"/api/v1/trash/results/{foreign}")).status_code == 404
    assert (await client.get(f"/api/v1/trash/results/{foreign}/scans/{sub_id}")).status_code == 404
    url = await _score(client, exam_id, sub_id, exercise_id)
    assert (await client.delete(f"{url}/{exercise_id}")).status_code == 204
    (taken,) = await _ids(client)
    # Deleted on another device after the browser read the list.
    assert (await client.delete(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")).status_code == 204
    resp = await client.post(PURGE, json={"trash_entries": [taken, foreign]})
    assert resp.json()["purged_trash_entries"] == 1
    (left,) = await _ids(client)
    assert (await _results(client, left))["kind"] == "submission"
    assert await db.get(TrashItem, uuid.UUID(foreign)) is not None


async def test_a_cleared_grading_hands_out_what_the_clear_removed(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("take-clear"))
    await _score(client, exam_id, sub_id, exercise_id)
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}"
    assert (await client.patch(f"{url}/score", json={"total_score": 4.5})).status_code == 200
    assert (await client.delete(f"{url}/grading")).status_code == 204
    (entry_id,) = await _ids(client)
    body = await _results(client, entry_id)
    (cleared,) = body["cleared"]
    assert (cleared["id"], cleared["total_score"], cleared["pseudonym_hmac"]) == (sub_id, 4.5, ANNA)
    assert len(body["scores"]) == 1
    assert (await client.post(PURGE, json={"trash_entries": [entry_id]})).status_code == 200
    assert await _groups(client) == []


async def test_a_course_hands_out_its_pupils_and_details(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("take-course"))
    course_id, student_id = await _course(client), await _student(client)
    item_id = await _item(client, course_id)
    enrolment = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=enrolment)).status_code == 200
    grade = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=grade)).status_code == 200
    assert (await client.patch(f"/api/v1/courses/{course_id}", json={"details": SEALED})).status_code == 200
    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    (entry_id,) = await _ids(client)
    body = await _results(client, entry_id)
    assert body["course_title"] == "10a Mathe"
    assert [d["id"] for d in body["course_details"]] == [course_id]
    assert [(e["course_id"], e["student_id"]) for e in body["enrolments"]] == [(course_id, student_id)]
    assert [i["id"] for i in body["grade_items"]] == [item_id]
    assert [(g["item_id"], g["student_id"]) for g in body["grade_entries"]] == [(item_id, student_id)]
    assert body["grade_items"][0]["payload_ciphertext_b64"] == SEALED["payload_ciphertext_b64"]


async def test_erasing_a_student_reaches_entries_that_hold_others_too(client: AsyncClient, db: AsyncSession) -> None:
    """A deleted exercise keeps everyone's scores and a restored exam may leave results waiting: one student goes, the rest stays."""
    email = unique_email("erase-shared")
    exam_id, exercise_id, anna_sub = await _exam_with_submission(client, db, email)
    ben_sub = await _paper(client, exam_id, BEN)
    for sub in (anna_sub, ben_sub):
        await _score(client, exam_id, sub, exercise_id)
    assert (await client.delete(f"/api/v1/exercises/{exercise_id}")).status_code == 204
    # Anna's paper went to the trash before her erasure: only that entry still knows its id.
    assert (await client.delete(f"/api/v1/exams/{exam_id}/submissions/{anna_sub}")).status_code == 204
    assert (await client.delete(f"/api/v1/exams/{exam_id}/students/{ANNA}", params=PERMANENT)).status_code == 204
    (doc,) = await _payloads(db, email)
    assert [s["submission_id"] for s in doc["rows"]["exercise_scores"]] == [ben_sub]
    (group,) = await _groups(client)
    assert group["entries"][0]["label"]["counts"]["exercise_scores"] == 1  # type: ignore[index]
    body = (await client.post(f"/api/v1/trash/{group['group_id']}/restore")).json()
    assert body["restored"]["exercise_scores"] == 1
    assert body["skipped"] == []


async def test_erasing_a_student_whose_results_only_wait_in_the_trash(client: AsyncClient, db: AsyncSession) -> None:
    """Hybrid: the exam came back, its results still wait on the server, and there is no live student row."""
    email = unique_email("erase-waiting")
    exam_id, exercise_id, anna_sub = await _exam_with_submission(client, db, email)
    ben_sub = await _paper(client, exam_id, BEN)
    for sub in (anna_sub, ben_sub):
        await _score(client, exam_id, sub, exercise_id)
    teacher = (await db.scalars(select(Teacher).where(Teacher.email == email))).one()
    teacher.storage_mode = "hybrid"
    await db.commit()
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204
    (group,) = await _groups(client)
    assert (await client.post(f"/api/v1/trash/{group['group_id']}/restore")).status_code == 200
    db.add(
        ResultDelivery(
            teacher_id=teacher.id, exam_id=uuid.UUID(exam_id), student_key=ANNA, channel="email",
            status="sent", watch_until=datetime.now(UTC),
        )
    )
    await db.commit()

    assert (await client.delete(f"/api/v1/exams/{exam_id}/students/{ANNA}", params=PERMANENT)).status_code == 204
    (doc,) = await _payloads(db, email)
    assert [s["pseudonym_hmac"] for s in doc["rows"]["student_identities"]] == [BEN]
    assert [s["id"] for s in doc["rows"]["scan_submissions"]] == [ben_sub]
    assert [s["submission_id"] for s in doc["rows"]["exercise_scores"]] == [ben_sub]
    assert (await db.scalars(select(ResultDelivery).where(ResultDelivery.exam_id == uuid.UUID(exam_id)))).all() == []
    # The last one leaves nothing behind.
    assert (await client.delete(f"/api/v1/exams/{exam_id}/students/{BEN}", params=PERMANENT)).status_code == 204
    assert await _groups(client) == []
    # Without the permanent flag an unknown student is still not found.
    assert (await client.delete(f"/api/v1/exams/{exam_id}/students/{BEN}")).status_code == 404


async def test_deleting_a_student_ends_the_delivery_status_with_the_link(client: AsyncClient, db: AsyncSession) -> None:
    email = unique_email("erase-delivery")
    exam_id, _, _ = await _exam_with_submission(client, db, email)
    teacher = (await db.scalars(select(Teacher).where(Teacher.email == email))).one()
    course_id = await _course(client)
    owners: list[dict[str, Any]] = [
        {"exam_id": uuid.UUID(exam_id)}, {"course_id": uuid.UUID(course_id), "scope_key": "c" * 64},
    ]
    for owner in owners:
        for key in (ANNA, BEN):
            db.add(ResultDelivery(teacher_id=teacher.id, student_key=key, channel="email", status="sent", watch_until=datetime.now(UTC), **owner))
    await db.commit()
    assert (await client.delete(f"/api/v1/exams/{exam_id}/shares", params={"student_key": ANNA})).status_code == 204
    assert (await client.delete(f"/api/v1/sheet-shares/students/{ANNA}")).status_code == 204
    keys = (await db.scalars(select(ResultDelivery.student_key).where(ResultDelivery.teacher_id == teacher.id))).all()
    assert keys == [BEN, BEN]


async def test_erasing_a_roster_student_reaches_the_trash_without_a_live_row(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("erase-roster"))
    student_id = await _student(client)
    assert (await client.delete(f"/api/v1/roster/students/{student_id}")).status_code == 204
    assert len(await _groups(client)) == 1
    assert (await client.delete(f"/api/v1/roster/students/{student_id}", params=PERMANENT)).status_code == 204
    assert await _groups(client) == []


async def test_permanent_course_and_grade_deletes_take_earlier_copies(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("erase-grade"))
    course_id, anna, ben = await _course(client), await _student(client), await _student(client)
    item_id, other_item = await _item(client, course_id), await _item(client, course_id)
    for item, student in ((item_id, anna), (item_id, ben), (other_item, anna)):
        entry = str(uuid.uuid4())
        body = {**SEALED, "item_id": item, "student_id": student}
        for permanent in ({}, PERMANENT) if student == ben else ({},):
            assert (await client.put(f"/api/v1/gradebook/entries/{entry}", json=body)).status_code == 200
            assert (await client.delete(f"/api/v1/gradebook/entries/{entry}", params=permanent)).status_code == 204
    assert len(await _groups(client)) == 2, "only the copy of the same grade went"
    assert (await client.delete(f"/api/v1/gradebook/items/{item_id}", params=PERMANENT)).status_code == 204
    assert len(await _groups(client)) == 1
    assert (await client.delete(f"/api/v1/courses/{course_id}", params=PERMANENT)).status_code == 204
    assert await _groups(client) == []


async def test_the_purge_reaches_rows_and_trash_without_a_live_exam(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, _, _ = await _exam_with_submission(client, db, unique_email("take-none-live"))
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204
    resp = await client.post(PURGE, json={"trash_entries": await _ids(client)})
    assert resp.json()["purged_trash_entries"] == 1
    assert await _ids(client) == []
    assert (await db.scalars(select(StudentIdentity).where(StudentIdentity.exam_id == uuid.UUID(exam_id)))).all() == []
    assert (await db.scalars(select(ScanSubmission).where(ScanSubmission.exam_id == uuid.UUID(exam_id)))).all() == []
