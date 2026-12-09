"""Reading an exam with its exercises and MC groups, and the response built from them."""
from __future__ import annotations

import uuid
from typing import NamedTuple

from sqlalchemy import Select, distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import Course
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.grading_review import GradingReview
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.schemas.exam import (
    ExamFields,
    ExamMcGroupResponse,
    ExamResponse,
    ExamSummaryResponse,
    ExamVersionResponse,
    ExerciseResponse,
    ExtraNotes,
)
from app.services.exam_versions import fetch_exam_versions, fetch_versions_for_exams
from app.services.result_shares import open_objection_counts, unflagged_reply_counts

# (exercise, order_index, mc_group_id, sub_index, version_id): the exercise with its place in the exam; version None only for legacy links.
ExerciseRow = tuple[Exercise, int, uuid.UUID | None, int | None, uuid.UUID | None]

# Columns copied by name. `exercises` stays out: on an Exam it is the ORM relationship of that name, and reading it lazy-loads, which fails on an async session.
_EXAM_COLUMNS = ExamResponse.model_fields.keys() - {
    "extra_notes",
    "exercises",
    "mc_groups",
    "versions",
}
_SUMMARY_COLUMNS = ExamFields.model_fields.keys() - {"extra_notes", "versions"}


async def find_own_exam(db: AsyncSession, teacher_id: uuid.UUID, exam_id: uuid.UUID) -> Exam | None:
    """The teacher's live exam, or None for a missing, foreign or soft-deleted one: the one ownership check for exams (issue #299), so no caller forgets `deleted_at`."""
    return await db.scalar(
        select(Exam).where(Exam.id == exam_id, Exam.teacher_id == teacher_id, Exam.deleted_at.is_(None))
    )


async def find_own_exercise(
    db: AsyncSession, teacher_id: uuid.UUID, exercise_id: uuid.UUID
) -> Exercise | None:
    """The teacher's own exercise, or None (a shared or foreign row too): the one ownership check for writing or linking an exercise (issue #299)."""
    return await db.scalar(
        select(Exercise).where(Exercise.id == exercise_id, Exercise.teacher_id == teacher_id)
    )


async def find_own_course(db: AsyncSession, teacher_id: uuid.UUID, course_id: uuid.UUID) -> Course | None:
    """The teacher's course, or None for a missing or foreign one: the one ownership check for courses (issue #374)."""
    return await db.scalar(select(Course).where(Course.id == course_id, Course.teacher_id == teacher_id))


def exercise_response(row: ExerciseRow, default_version: uuid.UUID | None = None) -> ExerciseResponse:
    """An exercise as embedded in an exam. Share state and provenance are library-only fields."""
    ex, order_index, mc_group_id, sub_index, version_id = row
    return ExerciseResponse.from_exercise(
        ex,
        order_index=order_index,
        mc_group_id=mc_group_id,
        sub_index=sub_index,
        version_id=version_id or default_version,
        is_shared=False,
        shared_at=None,
        copied_from_exercise_id=None,
    )


def exam_response(
    exam: Exam,
    exercises: list[ExerciseRow],
    mc_groups: list[ExamMcGroup],
    versions: list[ExamVersion],
) -> ExamResponse:
    members: dict[uuid.UUID, list[tuple[int, uuid.UUID]]] = {}
    for ex, _, group_id, sub_index, _version in exercises:
        if group_id is not None:
            members.setdefault(group_id, []).append((sub_index or 0, ex.id))
    default_version = versions[0].id if versions else None

    return ExamResponse(
        **{name: getattr(exam, name) for name in _EXAM_COLUMNS},
        extra_notes=ExtraNotes.model_validate(exam.extra_notes) if exam.extra_notes else None,
        versions=[ExamVersionResponse.model_validate(v, from_attributes=True) for v in versions],
        exercises=[exercise_response(row, default_version) for row in exercises],
        mc_groups=[
            ExamMcGroupResponse.model_validate(g, from_attributes=True).model_copy(
                update={"member_ids": [mid for _, mid in sorted(members.get(g.id, []))]}
            )
            for g in mc_groups
        ],
    )


async def fetch_exercises_for_exams(
    exam_ids: list[uuid.UUID], db: AsyncSession
) -> dict[uuid.UUID, list[ExerciseRow]]:
    """Every listed exam's exercises in one query (plus one for legacy links)."""
    by_exam: dict[uuid.UUID, list[ExerciseRow]] = {exam_id: [] for exam_id in exam_ids}
    if not exam_ids:
        return by_exam

    result = await db.execute(
        select(
            ExamExercise.exam_id,
            Exercise,
            ExamExercise.order_index,
            ExamExercise.mc_group_id,
            ExamExercise.sub_index,
            ExamExercise.version_id,
        )
        .join(ExamExercise, Exercise.id == ExamExercise.exercise_id)
        .where(ExamExercise.exam_id.in_(exam_ids))
        .order_by(ExamExercise.order_index.asc(), ExamExercise.sub_index.asc())
    )
    for exam_id, exercise, order, group_id, sub_index, version_id in result.all():
        by_exam[exam_id].append((exercise, order, group_id, sub_index, version_id))

    # Legacy exams link via exercise.exam_id instead of the junction table.
    legacy_ids = [exam_id for exam_id, rows in by_exam.items() if not rows]
    if legacy_ids:
        legacy = await db.execute(
            select(Exercise)
            .where(Exercise.exam_id.in_(legacy_ids))
            .order_by(Exercise.order_index.asc())
        )
        for exercise in legacy.scalars().all():
            if exercise.exam_id is not None:
                by_exam[exercise.exam_id].append((exercise, exercise.order_index, None, None, None))

    return by_exam


async def fetch_exam_exercises(exam_id: uuid.UUID, db: AsyncSession) -> list[ExerciseRow]:
    return (await fetch_exercises_for_exams([exam_id], db))[exam_id]


async def fetch_mc_groups_for_exams(
    exam_ids: list[uuid.UUID], db: AsyncSession
) -> dict[uuid.UUID, list[ExamMcGroup]]:
    """Every listed exam's MC groups in one query, keyed by exam id."""
    by_exam: dict[uuid.UUID, list[ExamMcGroup]] = {exam_id: [] for exam_id in exam_ids}
    if not exam_ids:
        return by_exam
    result = await db.execute(
        select(ExamMcGroup)
        .where(ExamMcGroup.exam_id.in_(exam_ids))
        .order_by(ExamMcGroup.order_index.asc())
    )
    for group in result.scalars().all():
        by_exam[group.exam_id].append(group)
    return by_exam


async def fetch_exam_mc_groups(exam_id: uuid.UUID, db: AsyncSession) -> list[ExamMcGroup]:
    return (await fetch_mc_groups_for_exams([exam_id], db))[exam_id]


async def load_exam_response(exam: Exam, db: AsyncSession) -> ExamResponse:
    """*exam* with its current exercises, MC groups and versions, read from the database."""
    return exam_response(
        exam,
        await fetch_exam_exercises(exam.id, db),
        await fetch_exam_mc_groups(exam.id, db),
        await fetch_exam_versions(exam.id, db),
    )


async def load_exam_responses(exams: list[Exam], db: AsyncSession) -> list[ExamResponse]:
    """Several exams' responses with one query per table."""
    ids = [e.id for e in exams]
    exercises = await fetch_exercises_for_exams(ids, db)
    groups = await fetch_mc_groups_for_exams(ids, db)
    versions = await fetch_versions_for_exams(ids, db)
    return [exam_response(e, exercises[e.id], groups[e.id], versions[e.id]) for e in exams]


async def _counts[K](db: AsyncSession, query: Select[K, int]) -> dict[K, int]:
    return dict((await db.execute(query)).tuples().all())


async def _exercise_counts(exam_ids: list[uuid.UUID], db: AsyncSession) -> dict[uuid.UUID, int]:
    """Distinct exercises per exam, so one linked in groups A and B counts once; legacy exams link via exercise.exam_id."""
    linked = await _counts(
        db,
        select(ExamExercise.exam_id, func.count(distinct(ExamExercise.exercise_id)))
        .where(ExamExercise.exam_id.in_(exam_ids))
        .group_by(ExamExercise.exam_id),
    )
    legacy_ids = [exam_id for exam_id in exam_ids if exam_id not in linked]
    if not legacy_ids:
        return linked
    legacy = await _counts(
        db,
        select(Exercise.exam_id, func.count(Exercise.id))
        .where(Exercise.exam_id.in_(legacy_ids))
        .group_by(Exercise.exam_id),
    )
    return {**{exam_id: n for exam_id, n in legacy.items() if exam_id is not None}, **linked}


class _SubmissionCounts(NamedTuple):
    """Named after the summary's fields, so a row spreads straight into the response."""

    submission_count: int
    graded_count: int
    avg_score: float | None
    review_record_count: int


_NO_SUBMISSIONS = _SubmissionCounts(0, 0, None, 0)


async def load_exam_summaries(exams: list[Exam], db: AsyncSession) -> list[ExamSummaryResponse]:
    """Overview rows for several exams: one grouped query per count, never one per exam (issue #414)."""
    ids = [e.id for e in exams]
    if not ids:
        return []
    versions = await fetch_versions_for_exams(ids, db)
    exercises = await _exercise_counts(ids, db)
    students = await _counts(
        db,
        select(StudentIdentity.exam_id, func.count())
        .where(StudentIdentity.exam_id.in_(ids), StudentIdentity.deleted_at.is_(None))
        .group_by(StudentIdentity.exam_id),
    )
    # COUNT/AVG(total_score) skip nulls: the graded ones, in the same pass; a review record is 1:1 with its submission, so the join adds no rows.
    sub_rows = await db.execute(
        select(
            ScanSubmission.exam_id,
            func.count(),
            func.count(ScanSubmission.total_score),
            func.avg(ScanSubmission.total_score),
            func.count(GradingReview.id),
        )
        .outerjoin(GradingReview, GradingReview.submission_id == ScanSubmission.id)
        .where(ScanSubmission.exam_id.in_(ids), ScanSubmission.deleted_at.is_(None))
        .group_by(ScanSubmission.exam_id)
    )
    submissions = {row[0]: _SubmissionCounts(*row[1:]) for row in sub_rows.tuples().all()}
    objections = await open_objection_counts(db, ids)
    unflagged = await unflagged_reply_counts(db, ids)
    return [
        ExamSummaryResponse(
            **{name: getattr(e, name) for name in _SUMMARY_COLUMNS},
            extra_notes=ExtraNotes.model_validate(e.extra_notes) if e.extra_notes else None,
            versions=[ExamVersionResponse.model_validate(v, from_attributes=True) for v in versions[e.id]],
            exercise_count=exercises.get(e.id, 0),
            student_count=students.get(e.id, 0),
            **submissions.get(e.id, _NO_SUBMISSIONS)._asdict(),
            open_objection_count=objections.get(e.id, 0),
            unflagged_reply_count=unflagged.get(e.id, 0),
        )
        for e in exams
    ]
