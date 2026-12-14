"""Per-exercise scores — /api/v1/exams/{id}/submissions/{id}/scores. The payload (score, selected options, OMR metadata) is sealed client-side; the server stores only the ciphertext. Writes are keyed on (submission, exercise): idempotent, safe to replay offline."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import (
    DB,
    get_exam_for_teacher,
    get_submission_for_teacher,
    get_teaching_teacher,
)
from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exercise import Exercise
from app.models.exercise_score import ExerciseScore
from app.models.scan_submission import ScanSubmission
from app.schemas.binary import GCM_IV_BYTES, decode_b64, encode_b64_or_none
from app.schemas.exercise_score import ExerciseScoreBulkPut, ExerciseScoreResponse
from app.services import trash, trash_snapshots
from app.services.capabilities import require_server_results_writable
from app.services.sealed_rows import insert_or_winner

router = APIRouter(
    prefix="/exams/{exam_id}/submissions/{submission_id}/scores",
    tags=["exercise-scores"],
    dependencies=[Depends(get_teaching_teacher)],
)
# Exam-wide read: one request for the stats page instead of one per submission.
exam_router = APIRouter(
    prefix="/exams/{exam_id}/scores",
    tags=["exercise-scores"],
    dependencies=[Depends(get_teaching_teacher)],
)



def _to_response(row: ExerciseScore) -> ExerciseScoreResponse:
    return ExerciseScoreResponse(
        id=row.id,
        submission_id=row.submission_id,
        exercise_id=row.exercise_id,
        payload_ciphertext_b64=encode_b64_or_none(row.payload_ciphertext),
        payload_iv_b64=encode_b64_or_none(row.payload_iv),
        updated_at=row.updated_at,
    )


@router.get("")
async def list_scores(
    db: DB,
    submission: Annotated[ScanSubmission, Depends(get_submission_for_teacher)],
) -> list[ExerciseScoreResponse]:
    rows = await db.execute(
        select(ExerciseScore).where(ExerciseScore.submission_id == submission.id)
    )
    return [_to_response(row) for row in rows.scalars()]


@exam_router.get("")
async def list_exam_scores(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ExerciseScoreResponse]:
    rows = await db.execute(
        select(ExerciseScore)
        .join(ScanSubmission, ScanSubmission.id == ExerciseScore.submission_id)
        .where(ScanSubmission.exam_id == exam.id, ScanSubmission.deleted_at.is_(None))
    )
    return [_to_response(row) for row in rows.scalars()]


async def _stored(
    db: AsyncSession, submission_id: uuid.UUID, exercise_ids: set[uuid.UUID]
) -> dict[uuid.UUID, ExerciseScore]:
    rows = await db.scalars(
        select(ExerciseScore).where(
            ExerciseScore.submission_id == submission_id,
            ExerciseScore.exercise_id.in_(exercise_ids),
        )
    )
    return {row.exercise_id: row for row in rows}


async def _insert(
    db: AsyncSession, submission_id: uuid.UUID, exercise_id: uuid.UUID, wanted_id: uuid.UUID | None
) -> ExerciseScore:
    """Insert the (submission, exercise) row; a concurrent first PUT loses the race and gets the winner's row."""
    # A client id that already belongs to another row is ignored, never reused.
    taken = wanted_id is not None and await db.get(ExerciseScore, wanted_id) is not None
    row = ExerciseScore(submission_id=submission_id, exercise_id=exercise_id)
    if wanted_id is not None and not taken:
        row.id = wanted_id
    winner = select(ExerciseScore).where(
        ExerciseScore.submission_id == submission_id, ExerciseScore.exercise_id == exercise_id
    )
    row, _ = await insert_or_winner(db, row, lambda: db.scalar(winner))
    return row


@router.put(
    "",
    dependencies=[Depends(require_server_results_writable)],
)
async def put_scores(
    body: ExerciseScoreBulkPut,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    submission: Annotated[ScanSubmission, Depends(get_submission_for_teacher)],
) -> list[ExerciseScoreResponse]:
    """Upsert the listed scores; unlisted ones are left alone (clearing is a DELETE). Rows resolve by (submission_id, exercise_id), never by the client's id, so a replay updates in place instead of answering 409."""
    requested = {s.exercise_id for s in body.scores}
    if requested:
        linked = set(
            await db.scalars(
                select(ExamExercise.exercise_id).where(ExamExercise.exam_id == exam.id)
            )
        )
        if not linked:
            # Legacy exams link via exercise.exam_id, like the exam fetch does.
            linked = set(await db.scalars(select(Exercise.id).where(Exercise.exam_id == exam.id)))
        if requested - linked:
            raise api_error(
                status.HTTP_404_NOT_FOUND,
                "One or more exercises are not part of this exam.",
                "ERR_EXERCISE_NOT_IN_EXAM",
            )

    existing = await _stored(db, submission.id, requested)

    for item in body.scores:
        payload = (
            decode_b64(item.payload_ciphertext_b64, "payload_ciphertext_b64")
            if item.payload_ciphertext_b64
            else None
        )
        iv = (
            decode_b64(item.payload_iv_b64, "payload_iv_b64", expected_len=GCM_IV_BYTES)
            if item.payload_iv_b64
            else None
        )
        row = existing.get(item.exercise_id)
        if row is None:
            row = await _insert(db, submission.id, item.exercise_id, item.id)
            # A repeated exercise in one batch updates this row instead of inserting a duplicate.
            existing[item.exercise_id] = row
        row.payload_ciphertext = payload
        row.payload_iv = iv

    await db.flush()
    return await list_scores(submission=submission, db=db)


async def _delete_scores(
    db: AsyncSession,
    trash_scope: trash.TrashScope,
    exam: Exam,
    submission: ScanSubmission,
    exercise_id: uuid.UUID,
    permanent: bool,
) -> Response:
    """Idempotent: deleting what is not there is already the requested state. Unless *permanent*, the trash keeps a copy (issue #125)."""
    snap = await trash_snapshots.snapshot_scores(db, submission.id, exercise_id)
    if permanent:
        await trash.purge_submission(db, trash_scope.teacher, exam.id, submission.id, exercise_id)
    else:
        label = await trash_snapshots.result_label(db, exam, submission.pseudonym_hmac)
        label["submission_id"] = str(submission.id)
        label["exercise_id"] = str(exercise_id)
        await trash_scope.capture(db, "scores", snap, label=label, exam_id=exam.id)
    await snap.delete(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


_PERMANENT = Query(description="Skip the trash (GDPR erasure).")


@router.delete("/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_score(
    exercise_id: uuid.UUID,
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    submission: Annotated[ScanSubmission, Depends(get_submission_for_teacher)],
    permanent: Annotated[bool, _PERMANENT] = False,
) -> Response:
    return await _delete_scores(db, trash_scope, exam, submission, exercise_id, permanent)

