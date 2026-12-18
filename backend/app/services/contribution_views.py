"""Read models of exercise proposals, shared by the exercise and exam proposal routers (issues #65, #251)."""
from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_group import ExerciseGroup
from app.models.teacher import Teacher
from app.schemas.exam import ExerciseResponse
from app.schemas.exercise_contributions import (
    ContributionDetail,
    ContributionFile,
    ContributionSummary,
)
from app.services import exercise_contributions as contrib
from app.services.exercise_sharing import resource_digests


def _library_group(
    row: ExerciseContribution, incoming: bool, copy_groups: dict[uuid.UUID, uuid.UUID | None]
) -> uuid.UUID | None:
    """The viewer's library group the proposal belongs to: the author's source group, or the contributor's copy while it is theirs."""
    if incoming:
        return row.source_group_id
    return copy_groups.get(row.from_exercise_id) if row.from_exercise_id else None


async def summaries(
    rows: Sequence[ExerciseContribution], viewer: Teacher, db: AsyncSession
) -> list[ContributionSummary]:
    """Summaries as *viewer* sees them, with one query per lookup kind rather than per row."""
    teacher_ids = {r.contributor_id if r.owner_id == viewer.id else r.owner_id for r in rows}
    emails = dict(
        (await db.execute(select(Teacher.id, Teacher.email).where(Teacher.id.in_(teacher_ids))))
        .tuples()
        .all()
    )
    names = dict(
        (
            await db.execute(
                select(ExerciseGroup.id, ExerciseGroup.name).where(
                    ExerciseGroup.id.in_({r.source_group_id for r in rows})
                )
            )
        )
        .tuples()
        .all()
    )
    # The contributor's group a proposal came from, if that row is still theirs.
    from_ids = {r.from_exercise_id for r in rows if r.from_exercise_id is not None}
    copy_groups = dict(
        (
            await db.execute(
                select(Exercise.id, Exercise.exercise_group_id).where(
                    Exercise.id.in_(from_ids), Exercise.teacher_id == viewer.id
                )
            )
        )
        .tuples()
        .all()
    )
    # Derived from the author's current rows, so only the author gets it.
    stale_by_id = await contrib.staleness_many(
        [r for r in rows if r.owner_id == viewer.id and r.status == "pending"], db
    )
    out: list[ContributionSummary] = []
    for row in rows:
        incoming = row.owner_id == viewer.id
        st = stale_by_id.get(row.id, contrib.Staleness(False, False))
        out.append(
            ContributionSummary(
                id=row.id,
                direction="incoming" if incoming else "outgoing",
                exercise_name=(names.get(row.source_group_id) if row.source_group_id else None) or row.name,
                kind=row.kind,  # type: ignore[arg-type]
                variant_key=row.variant_key,
                message=row.message,
                status=row.status,  # type: ignore[arg-type]
                decision_note=row.decision_note,
                created_at=row.created_at,
                decided_at=row.decided_at,
                counterpart_email=emails.get(row.contributor_id if incoming else row.owner_id),
                stale=st.stale,
                target_gone=st.target_gone,
                result_exercise_id=row.result_exercise_id,
                library_group_id=_library_group(row, incoming, copy_groups),
            )
        )
    return out


async def detail(row: ExerciseContribution, teacher: Teacher, db: AsyncSession) -> ContributionDetail:
    """The proposal as *teacher* sees it; the owner also gets the current row it applies to and a file comparison."""
    (summary,) = await summaries([row], teacher, db)
    files = list(
        (
            await db.execute(
                select(ExerciseContributionResource).where(
                    ExerciseContributionResource.contribution_id == row.id
                )
            )
        ).scalars()
    )
    base = None
    base_files: dict[str, str] = {}
    if row.owner_id == teacher.id and row.status == "pending":
        base = await contrib.resolve_base(row, db)
        if base is not None:
            digests = await resource_digests([base.id], db)
            base_files = {name: sha for name, _mime, sha in digests.get(base.id, [])}
    out: list[ContributionFile] = []
    for f in files:
        old = base_files.get(f.filename)
        change: Literal["added", "changed", "unchanged"] = "changed"
        if old is None:
            change = "added"
        elif old == f.content_sha256:
            change = "unchanged"
        out.append(ContributionFile(filename=f.filename, change=change, resource_id=f.id))
    proposed = {f.filename for f in files}
    out.extend(
        ContributionFile(filename=name, change="removed")
        for name in sorted(base_files)
        if name not in proposed
    )
    return ContributionDetail(
        **summary.model_dump(),
        latex_body=row.latex_body,
        question_type=row.question_type,
        correct_answers=row.correct_answers,
        max_points=row.max_points,
        penalty=row.penalty,
        latex_title=row.latex_title,
        base=ExerciseResponse.from_exercise(base) if base is not None else None,
        files=out,
    )
