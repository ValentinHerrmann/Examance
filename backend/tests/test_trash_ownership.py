"""Restoring from the trash writes only among the teacher's own rows; whatever cannot come back yet stays in the trash (docs/dev/trash.md)."""
from __future__ import annotations

import json
import uuid
import zlib
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.course import Course
from app.models.criterion_sheet import CriterionSheet
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exam_exercise import ExamExercise
from app.models.exam_statistics import ExamStatistics
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution
from app.models.exercise_resource import ExerciseResource
from app.models.exercise_score import ExerciseScore
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import blob_store, trash, trash_snapshots

from .factors import create_teacher, sign_in, unique_email
from .test_courses import SEALED, _course, _student
from .test_criterion_sheets import _content
from .test_exam_contributions import EXAMS, PROPOSALS, _changed_fork, _propose, setup  # noqa: F401
from .test_exercise_resources import PNG_B64
from .test_exercise_scores import _exam_with_submission
from .test_trash import _groups, _score

pytestmark = pytest.mark.asyncio


async def _colleague(db: AsyncSession) -> Teacher:
    return await create_teacher(db, unique_email("trash-colleague"))


def _exam(owner: Teacher, exam_id: str, **extra: Any) -> Exam:
    return Exam(
        id=uuid.UUID(exam_id), teacher_id=owner.id, title="Kollegium", retention_until=date(2027, 12, 31), **extra
    )


async def _drop(db: AsyncSession, model: Any, row_id: str) -> None:
    await db.execute(delete(model).where(model.id == uuid.UUID(row_id)))
    await db.commit()


async def _restore(client: AsyncClient, group_id: object) -> dict[str, Any]:
    resp = await client.post(f"/api/v1/trash/{group_id}/restore")
    assert resp.status_code == 200, resp.text
    body: dict[str, Any] = resp.json()
    return body


async def _counts(client: AsyncClient) -> dict[str, int]:
    """The row counts of the only trash entry."""
    (group,) = await _groups(client)
    entries: Any = group["entries"]
    counts: dict[str, int] = entries[0]["label"]["counts"]
    return counts


def test_every_table_of_a_restore_has_an_owner_rule() -> None:
    names = set(trash_snapshots.TABLE_ORDER)
    for name in trash_snapshots.TABLE_ORDER:
        names |= {fk.referred_table.name for fk in trash_snapshots.table_of(name).foreign_key_constraints}
    for name in names - {"teachers"}:
        assert name in trash._OWNED_BY or name in trash._OWNED_THROUGH, name


@pytest.mark.parametrize("pseudonym_version", [None, 7])
async def test_an_exam_waits_with_all_its_results_while_its_id_is_in_use(
    client: AsyncClient,
    db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    pseudonym_version: int | None,
) -> None:
    monkeypatch.setattr(settings, "BLOB_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "BLOB_STORAGE_BACKEND", "fs")
    blob_store.init()
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("trash-own-exam"))
    url = await _score(client, exam_id, sub_id, exercise_id)
    ref = await db.scalar(select(ScanSubmission.scan_path).where(ScanSubmission.id == uuid.UUID(sub_id)))
    assert ref is not None
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204
    before = await _counts(client)
    extra = {} if pseudonym_version is None else {"pseudonym_version": pseudonym_version}
    db.add(_exam(await _colleague(db), exam_id, **extra))
    await db.commit()

    (group,) = await _groups(client)
    body = await _restore(client, group["group_id"])
    assert body["restored"] == {}
    # One line for the exam, none for each of its rows.
    assert body["skipped"] == [{"table": "exams", "id": exam_id, "reason": "waiting"}]
    for model in (StudentIdentity, ScanSubmission):
        assert await db.scalar(select(model.exam_id).where(model.exam_id == uuid.UUID(exam_id))) is None
    assert await _counts(client) == before
    db.expire_all()
    assert ref in await trash.all_blob_refs(db)
    assert ref in {r for r, _ in blob_store.iter_refs("scans")}

    await _drop(db, Exam, exam_id)
    body = await _restore(client, group["group_id"])
    assert body["skipped"] == []
    assert body["restored"] == before
    assert (await client.get(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")).status_code == 200
    assert len((await client.get(url)).json()) == 1
    assert await _groups(client) == []


async def test_a_submission_and_its_scores_wait_while_its_id_is_in_use(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("trash-own-sub"))
    await _score(client, exam_id, sub_id, exercise_id)
    assert (await client.delete(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")).status_code == 204
    other_exam, pseudonym = str(uuid.uuid4()), uuid.uuid4().hex * 2
    db.add(_exam(await _colleague(db), other_exam))
    await db.flush()
    db.add(StudentIdentity(
            pseudonym_hmac=pseudonym, exam_id=uuid.UUID(other_exam), pii_ciphertext=b"x", iv=b"\x00" * 12, encryption_salt=b"s" * 16
        ))
    await db.flush()
    db.add(ScanSubmission(id=uuid.UUID(sub_id), exam_id=uuid.UUID(other_exam), pseudonym_hmac=pseudonym, scan_iv=b"\x00" * 12))
    await db.commit()

    (group,) = await _groups(client)
    body = await _restore(client, group["group_id"])
    assert body["restored"] == {}
    assert [s["reason"] for s in body["skipped"]] == ["waiting"]

    await _drop(db, ScanSubmission, sub_id)
    body = await _restore(client, group["group_id"])
    assert body["skipped"] == []
    assert body["restored"] == {"scan_submissions": 1, "exercise_scores": 1}


async def test_cleared_grading_refills_only_an_own_submission(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, _, sub_id = await _exam_with_submission(client, db, unique_email("trash-own-fill"))
    sub_url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}"
    assert (await client.patch(f"{sub_url}/score", json={"total_score": 4.5})).status_code == 200
    assert (await client.delete(f"{sub_url}/grading")).status_code == 204
    exam = await db.scalar(select(Exam).where(Exam.id == uuid.UUID(exam_id)))
    assert exam is not None
    owner_id = exam.teacher_id
    exam.teacher_id = (await _colleague(db)).id
    await db.commit()

    (group,) = await _groups(client)
    body = await _restore(client, group["group_id"])
    assert body == {"restored": {}, "skipped": [{"table": "scan_submissions", "id": sub_id, "reason": "waiting"}]}
    total = select(ScanSubmission.total_score).where(ScanSubmission.id == uuid.UUID(sub_id))
    assert await db.scalar(total) is None

    exam.teacher_id = owner_id
    await db.commit()
    assert (await _restore(client, group["group_id"]))["restored"] == {"scan_submissions": 1}
    assert (await client.get(sub_url)).json()["total_score"] == 4.5


async def test_a_course_waits_with_its_students_and_exam_links(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("trash-own-course"))
    course_id, student_id = await _course(client), await _student(client)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=body)).status_code == 200
    created = await client.post(
        "/api/v1/exams", json={"title": "KA", "retention_until": "2027-12-31", "course_id": course_id}
    )
    assert created.status_code == 201, created.text
    exam_url = f"/api/v1/exams/{created.json()['id']}"
    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    before = await _counts(client)
    db.add(Course(id=uuid.UUID(course_id), teacher_id=(await _colleague(db)).id, title="Kollegium"))
    await db.commit()

    (group,) = await _groups(client)
    result = await _restore(client, group["group_id"])
    assert result["restored"] == {}
    assert (await client.get(exam_url)).json()["course_id"] is None
    assert await _counts(client) == before

    await _drop(db, Course, course_id)
    assert (await _restore(client, group["group_id"]))["skipped"] == []
    assert (await client.get(exam_url)).json()["course_id"] == course_id


async def test_an_exercise_file_returns_only_to_an_own_exercise(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("trash-own-file"))
    ex = await client.post("/api/v1/exercises", json={"name": "Bild", "latex_body": "x", "max_points": 1})
    ex_id = ex.json()["id"]
    file = await client.post(
        f"/api/v1/exercises/{ex_id}/resources",
        json={"filename": "fig.png", "content_b64": PNG_B64, "mime_type": "image/png"},
    )
    assert file.status_code in (200, 201), file.text
    assert (await client.delete(f"/api/v1/exercises/{ex_id}")).status_code == 204
    db.add(Exercise(id=uuid.UUID(ex_id), teacher_id=(await _colleague(db)).id, name="Kollegium", latex_body="y"))
    await db.commit()

    (group,) = await _groups(client)
    body = await _restore(client, group["group_id"])
    assert body["restored"] == {}
    assert [s["reason"] for s in body["skipped"]] == ["waiting"]
    files = select(ExerciseResource.id).where(ExerciseResource.exercise_id == uuid.UUID(ex_id))
    assert await db.scalar(files) is None

    await _drop(db, Exercise, ex_id)
    assert (await _restore(client, group["group_id"]))["restored"] == {"exercises": 1, "exercise_resources": 1}


async def _forget_note(db: AsyncSession, group_id: object, key: str) -> None:
    """Turns the group's entry into one from before the capture wrote *key*."""
    item = (await db.scalars(select(TrashItem).where(TrashItem.group_id == uuid.UUID(str(group_id))))).one()
    doc = trash_snapshots.decode_doc(item.payload)
    del doc["meta"][key]
    item.payload = zlib.compress(json.dumps(doc).encode())
    await db.commit()


@pytest.mark.parametrize("old_entry", [False, True])
async def test_an_exam_keeps_its_link_to_an_exercise_shared_before_issue_65(
    client: AsyncClient, db: AsyncSession, old_entry: bool
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("trash-own-shared"))
    await _score(client, exam_id, sub_id, exercise_id)
    exercise = await db.scalar(select(Exercise).where(Exercise.id == uuid.UUID(exercise_id)))
    assert exercise is not None
    exercise.teacher_id = (await _colleague(db)).id
    await db.commit()
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204

    (group,) = await _groups(client)
    if old_entry:
        await _forget_note(db, group["group_id"], "shared_exercises")
    body = await _restore(client, group["group_id"])
    assert body["skipped"] == []
    assert body["restored"]["exam_exercises"] == 1
    assert body["restored"]["exercise_scores"] == 1


async def _exercise_in_a_colleagues_exam(client: AsyncClient, db: AsyncSession) -> tuple[str, str, Exam]:
    """An own exercise a colleague's exam links and has points for (from before issue #65), moved to the trash; returns (exercise id, trash group, exam)."""
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, unique_email("trash-own-linked"))
    await _score(client, exam_id, sub_id, exercise_id)
    exam = await db.scalar(select(Exam).where(Exam.id == uuid.UUID(exam_id)))
    assert exam is not None
    exam.teacher_id = (await _colleague(db)).id
    await db.commit()
    assert (await client.delete(f"/api/v1/exercises/{exercise_id}")).status_code == 204
    (group,) = await _groups(client)
    return exercise_id, str(group["group_id"]), exam


async def test_a_restored_exercise_returns_to_the_exams_that_linked_it(client: AsyncClient, db: AsyncSession) -> None:
    _, group_id, _ = await _exercise_in_a_colleagues_exam(client, db)
    body = await _restore(client, group_id)
    assert body == {"restored": {"exercises": 1, "exam_exercises": 1, "exercise_scores": 1}, "skipped": []}
    assert await _groups(client) == []


@pytest.mark.parametrize("case", ["other owner", "not noted", "other exam"])
async def test_only_the_noted_exams_of_the_same_owner_get_their_links_back(
    client: AsyncClient, db: AsyncSession, case: str
) -> None:
    exercise_id, group_id, exam = await _exercise_in_a_colleagues_exam(client, db)
    if case == "other owner":
        exam.teacher_id = (await _colleague(db)).id
    elif case == "not noted":
        await _forget_note(db, group_id, "linked_exams")
    else:
        # The submission now belongs to another exam, which the capture did not note.
        other = _exam(await _colleague(db), str(uuid.uuid4()))
        db.add(other)
        await db.flush()
        await db.execute(update(StudentIdentity).where(StudentIdentity.exam_id == exam.id).values(exam_id=other.id))
        await db.execute(update(ScanSubmission).where(ScanSubmission.exam_id == exam.id).values(exam_id=other.id))
    await db.commit()

    body = await _restore(client, group_id)
    links = 1 if case == "other exam" else 0
    assert body["restored"] == {"exercises": 1, **({"exam_exercises": 1} if links else {})}
    assert {s["reason"] for s in body["skipped"]} == {"parent_missing"}
    linked = select(ExamExercise.exam_id).where(ExamExercise.exercise_id == uuid.UUID(exercise_id))
    assert len(list(await db.scalars(linked))) == links
    scores = select(ExerciseScore.id).where(ExerciseScore.exercise_id == uuid.UUID(exercise_id))
    assert await db.scalar(scores) is None
    assert (await _counts(client))["exercise_scores"] == 1


async def test_proposals_wait_with_their_exam(setup, db: AsyncSession) -> None:  # noqa: F811
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    assert (await a.delete(f"{EXAMS}/{exam['id']}")).status_code == 204
    db.add(_exam(await _colleague(db), exam["id"]))
    await db.commit()

    (group,) = await _groups(a)
    assert (await _restore(a, group["group_id"]))["restored"] == {}
    await _drop(db, Exam, exam["id"])
    assert (await _restore(a, group["group_id"]))["skipped"] == []
    proposal = uuid.UUID(sent["id"])
    source = select(ExamContribution.source_exam_id).where(ExamContribution.id == proposal)
    assert await db.scalar(source) == uuid.UUID(exam["id"])
    parts = select(ExerciseContribution.id).where(ExerciseContribution.exam_contribution_id == proposal)
    assert len(list(await db.scalars(parts))) == 2


async def test_withdrawn_proposal_parts_come_back_for_their_contributor(setup) -> None:  # noqa: F811
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    withdrawn = await b.post(f"{PROPOSALS}/{sent['id']}/withdraw")
    assert withdrawn.status_code == 204, withdrawn.text
    (group,) = await _groups(b)
    body = await _restore(b, group["group_id"])
    assert body["restored"]["exercise_contributions"] == 2
    assert not {s["reason"] for s in body["skipped"]} & {"waiting", "gone", "parent_missing"}
    parts = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()["parts"]
    assert sorted(p["latex_body"] for p in parts) == ["\\BE Teil A besser", "\\BE Zusatz"]


async def test_erasing_a_waiting_exam_forgets_its_statistics_and_closes_its_proposals(
    setup, db: AsyncSession  # noqa: F811
) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    exam_id = uuid.UUID(exam["id"])
    owner_id = await db.scalar(select(Exam.teacher_id).where(Exam.id == exam_id))
    assert owner_id is not None
    db.add(
        ExamStatistics(
            teacher_id=owner_id, exam_id=exam_id, keep_after_exam_delete=False, payload_ciphertext=b"sealed",
            payload_iv=b"\x00" * 12, byte_size=6, computed_at=datetime.now(UTC),
        )
    )
    await db.commit()
    assert (await a.delete(f"{EXAMS}/{exam_id}")).status_code == 204
    db.add(_exam(await _colleague(db), exam["id"]))
    await db.commit()

    (group,) = await _groups(a)
    assert (await a.delete(f"/api/v1/trash/{group['group_id']}")).status_code == 204
    assert await db.scalar(select(ExamStatistics.id).where(ExamStatistics.exam_id == exam_id)) is None
    outgoing = (await b.get(PROPOSALS, params={"direction": "outgoing"})).json()
    assert [p["status"] for p in outgoing if p["id"] == sent["id"]] == ["rejected"]


@pytest.mark.parametrize(
    ("path", "body", "model"),
    [
        ("exams", {"title": "KA", "retention_until": "2027-12-31"}, Exam),
        ("exercises", {"name": "Aufgabe", "latex_body": "x", "max_points": 1}, Exercise),
        ("courses", {"title": "8a"}, Course),
        ("criterion-sheets", {"name": "Referat", "content": _content()}, CriterionSheet),
    ],
)
async def test_an_id_in_the_trash_stays_reserved_for_its_account(
    client: AsyncClient, db: AsyncSession, path: str, body: dict[str, Any], model: Any
) -> None:
    body = {**body, "id": str(uuid.uuid4())}
    url = f"/api/v1/{path}"
    await sign_in(client, db, unique_email("trash-reserved"))
    assert (await client.post(url, json=body)).status_code == 201
    assert (await client.delete(f"{url}/{body['id']}")).status_code == 204
    # The own trash never blocks an own create.
    again = await client.post(url, json=body)
    assert again.status_code == 201, again.text
    await _drop(db, model, body["id"])

    await sign_in(client, db, unique_email("trash-reserved-2"))
    refused = await client.post(url, json=body)
    assert refused.status_code == 409, refused.text
    assert (await client.post(url, json={**body, "id": str(uuid.uuid4())})).status_code == 201
