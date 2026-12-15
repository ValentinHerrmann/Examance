"""Versions of an exam (A/B groups and retakes, issues #339, #348): reading, replacing and resolving the version a link names."""
from __future__ import annotations

import uuid
from collections.abc import Sequence

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam import Exam
from app.models.exam_version import ExamVersion
from app.models.scan_submission import ScanSubmission
from app.schemas.exam import ExamVersionIn


async def fetch_versions_for_exams(
    exam_ids: list[uuid.UUID], db: AsyncSession
) -> dict[uuid.UUID, list[ExamVersion]]:
    """Every listed exam's versions in one query, in print order."""
    by_exam: dict[uuid.UUID, list[ExamVersion]] = {exam_id: [] for exam_id in exam_ids}
    if not exam_ids:
        return by_exam
    rows = await db.scalars(
        select(ExamVersion)
        .where(ExamVersion.exam_id.in_(exam_ids))
        .order_by(ExamVersion.order_index.asc(), ExamVersion.label.asc())
    )
    for version in rows:
        by_exam[version.exam_id].append(version)
    return by_exam


async def fetch_exam_versions(exam_id: uuid.UUID, db: AsyncSession) -> list[ExamVersion]:
    return (await fetch_versions_for_exams([exam_id], db))[exam_id]


def default_version_id(versions: Sequence[ExamVersion]) -> uuid.UUID:
    """The version older clients address without naming one: the first in print order."""
    return versions[0].id


def resolve_version_id(
    requested: uuid.UUID | None, known: set[uuid.UUID], default: uuid.UUID
) -> uuid.UUID:
    """The version a link or MC group belongs to; an id outside this exam is a 400, never stored."""
    if requested is None:
        return default
    if requested not in known:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unknown version_id for this exam.",
        )
    return requested


def apply_page_code_rule(exam: Exam, versions: Sequence[object]) -> None:
    """Several versions are told apart only by their page codes, so those are forced on."""
    if len(versions) >= 2:
        exam.page_codes = True


async def create_versions(
    exam: Exam, wanted: list[ExamVersionIn], legacy_breaks: list[str] | None, db: AsyncSession
) -> list[ExamVersion]:
    """A new exam's versions; none given creates version A with the legacy breaks."""
    if not wanted:
        rows = [ExamVersion(id=uuid.uuid4(), exam_id=exam.id, kind="group", label="A",
                            order_index=0, page_breaks=legacy_breaks or None)]
    else:
        rows = [_row(exam.id, v) for v in wanted]
    db.add_all(rows)
    await db.flush()
    apply_page_code_rule(exam, rows)
    return sorted(rows, key=lambda v: (v.order_index, v.label))


def _row(exam_id: uuid.UUID, v: ExamVersionIn) -> ExamVersion:
    return ExamVersion(
        id=v.id, exam_id=exam_id, kind=v.kind, label=v.label, order_index=v.order_index,
        datum=v.datum or None, page_breaks=v.page_breaks or None,
    )


async def versions_with_results(exam_id: uuid.UUID, versions: Sequence[ExamVersion], db: AsyncSession) -> set[uuid.UUID]:
    """Versions that hold results: server submissions, soft-deleted and trashed ones included; a paper without a version belongs to the first."""
    from app.services import (
        trash,  # trash reaches the routers' dependencies; a top-level import would cycle
    )

    held: set[uuid.UUID | None] = set(
        await db.scalars(select(ScanSubmission.version_id).where(ScanSubmission.exam_id == exam_id).distinct())
    )
    held |= await trash.trashed_submission_versions(db, exam_id)
    if None in held and versions:
        held.add(default_version_id(versions))
    return {vid for vid in held if vid is not None}


async def replace_versions(
    exam: Exam, wanted: list[ExamVersionIn], db: AsyncSession
) -> list[ExamVersion]:
    """Updates, adds and drops versions to match *wanted* (labels unique, as the schema checks); dropping one that holds results is a 409."""
    ordered = await fetch_exam_versions(exam.id, db)
    current = {v.id: v for v in ordered}
    wanted_ids = {v.id for v in wanted}
    dropped = [vid for vid in current if vid not in wanted_ids]
    if dropped:
        if set(dropped) & await versions_with_results(exam.id, ordered, db):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A version that holds results cannot be removed.",
                headers={"code": "ERR_VERSION_HAS_RESULTS"},
            )
        # Its links and MC groups go with it (ON DELETE CASCADE).
        await db.execute(delete(ExamVersion).where(ExamVersion.id.in_(dropped)))
        await db.flush()
    # uq_exam_versions_label is checked per row, so relabelled rows step aside first (a swap A<->B would clash).
    relabelled = [current[v.id] for v in wanted if v.id in current and current[v.id].label != v.label]
    for i, parked in enumerate(relabelled):
        parked.label = f"~{i}"
    if relabelled:
        await db.flush()
    for v in wanted:
        row = current.get(v.id)
        if row is None:
            db.add(_row(exam.id, v))
            continue
        row.kind = v.kind
        row.label = v.label
        row.order_index = v.order_index
        row.datum = v.datum or None
        row.page_breaks = v.page_breaks or None
    try:
        await db.flush()
    except IntegrityError:
        # A version id another exam already uses: refuse it like a known MC group id.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A version with this id already exists.",
        ) from None
    versions = await fetch_exam_versions(exam.id, db)
    apply_page_code_rule(exam, versions)
    return versions
