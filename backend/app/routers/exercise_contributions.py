"""Proposals back to a shared original — /api/v1/exercises/contributions/* (issue #65). Registered before the exercises router, whose `/{exercise_id}` would otherwise capture these paths. Only the owner and the contributor of a proposal ever see it; anyone else gets 404."""
from __future__ import annotations

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import DB, CurrentTeacher, get_teaching_teacher
from app.errors import api_error
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.teacher import Teacher
from app.schemas.exercise_contributions import (
    ContributionAccept,
    ContributionCount,
    ContributionDetail,
    ContributionReject,
    ContributionSummary,
    PendingForGroup,
)
from app.services import audit as audit_svc
from app.services import contribution_views as views
from app.services import exercise_contributions as contrib
from app.services import trash, trash_snapshots
from app.services.capabilities import require_exercise_sharing
from app.services.latex_resources import resource_response

router = APIRouter(
    prefix="/exercises/contributions",
    tags=["exercise-contributions"],
    dependencies=[Depends(get_teaching_teacher)],
)


@router.get("")
async def list_contributions(
    db: DB,
    teacher: CurrentTeacher,
    direction: Annotated[Literal["incoming", "outgoing"], Query()] = "incoming",
) -> list[ContributionSummary]:
    """Proposals to the caller's exercises (incoming) or from the caller (outgoing)."""
    column = (
        ExerciseContribution.owner_id
        if direction == "incoming"
        else ExerciseContribution.contributor_id
    )
    rows = (
        await db.execute(
            select(ExerciseContribution)
            .where(column == teacher.id, contrib.STANDALONE)
            .order_by(ExerciseContribution.created_at.desc())
            .limit(200)
        )
    ).scalars().all()
    return await views.summaries(rows, teacher, db)


@router.get("/summary")
async def contribution_count(
    db: DB,
    teacher: CurrentTeacher,
) -> ContributionCount:
    """Pending proposals: the incoming total (tab badge) and per own group (library tag)."""
    pending = and_(ExerciseContribution.status == "pending", contrib.STANDALONE)
    incoming = (
        await db.execute(
            select(ExerciseContribution.source_group_id, func.count())
            .where(ExerciseContribution.owner_id == teacher.id, pending)
            .group_by(ExerciseContribution.source_group_id)
        )
    ).tuples().all()
    outgoing = (
        await db.execute(
            select(Exercise.exercise_group_id, func.count())
            .select_from(ExerciseContribution)
            .join(Exercise, Exercise.id == ExerciseContribution.from_exercise_id)
            .where(
                ExerciseContribution.contributor_id == teacher.id,
                Exercise.teacher_id == teacher.id,
                Exercise.exercise_group_id.is_not(None),
                pending,
            )
            .group_by(Exercise.exercise_group_id)
        )
    ).tuples().all()
    by_group: dict[uuid.UUID, PendingForGroup] = {}
    for gid, n in incoming:
        if gid is not None:
            by_group.setdefault(gid, PendingForGroup(group_id=gid)).incoming = n
    for copy_gid, n in outgoing:
        if copy_gid is not None:
            by_group.setdefault(copy_gid, PendingForGroup(group_id=copy_gid)).outgoing = n
    return ContributionCount(
        incoming_pending=sum(n for _gid, n in incoming), pending_by_group=list(by_group.values())
    )


@router.get("/{contribution_id}")
async def get_contribution(
    contribution_id: uuid.UUID,
    db: DB,
    teacher: CurrentTeacher,
) -> ContributionDetail:
    """The proposal; the owner also gets the current row it applies to and a file comparison."""
    row = await contrib.load_for(teacher, contribution_id, db)
    return await views.detail(row, teacher, db)


@router.get("/{contribution_id}/resources/{resource_id}")
async def download_contribution_resource(
    contribution_id: uuid.UUID,
    resource_id: uuid.UUID,
    db: DB,
    teacher: CurrentTeacher,
) -> Response:
    """A proposed file, for the owner and the contributor only; served like exercise resources."""
    row = await contrib.load_for(teacher, contribution_id, db)
    file = await db.get(ExerciseContributionResource, resource_id)
    if file is None or file.contribution_id != row.id:
        raise api_error(status.HTTP_404_NOT_FOUND, "Resource not found", "ERR_RESOURCE_NOT_FOUND")
    return resource_response(file.content, file.mime_type, file.filename)


@router.post("/{contribution_id}/accept")
async def accept_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    body: ContributionAccept,
    db: DB,
    teacher: Annotated[Teacher, Depends(require_exercise_sharing)],
) -> ContributionSummary:
    """Adopt a proposal as a new version (or a new variant at version 1); the owner may edit it. Nothing is updated in place, so the owner's exams keep the rows they link."""
    await contrib.accept(
        teacher,
        contribution_id,
        db,
        latex_override=body.latex_body,
        as_variant=body.as_variant,
        variant_key=body.variant_key,
    )
    await audit_svc.log(db, request, teacher, "CONTRIBUTION_ACCEPTED", contribution_id)
    row = await contrib.load_for(teacher, contribution_id, db, refresh=True)
    (summary,) = await views.summaries([row], teacher, db)
    return summary


async def _trash_contribution(
    trash_scope: trash.TrashScope,
    snap: trash_snapshots.Snapshot,
    contribution_id: uuid.UUID,
    db: AsyncSession,
) -> None:
    """Stored only after the decision went through, i.e. for the owner or contributor who made it."""
    row = await db.get(ExerciseContribution, contribution_id)
    target = await db.get(Exercise, row.target_exercise_id) if row and row.target_exercise_id else None
    label = {
        "contribution_id": str(contribution_id),
        "exercise_name": target.name if target else None,
        "variant_key": row.variant_key if row else None,
    }
    await trash_scope.capture(db, "contribution", snap, label=label)


@router.post("/{contribution_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    body: ContributionReject,
    trash_scope: trash.Trash,
    db: DB,
    teacher: CurrentTeacher,
) -> None:
    """Decline a proposal (owner); its content leaves for the trash (issue #125). Never gated."""
    snap = await trash_snapshots.snapshot_contribution(db, contribution_id, "rejected")
    await contrib.decide_without_merge(
        teacher, contribution_id, db, status="rejected", note=body.note
    )
    await _trash_contribution(trash_scope, snap, contribution_id, db)
    await audit_svc.log(db, request, teacher, "CONTRIBUTION_REJECTED", contribution_id)


@router.post("/{contribution_id}/withdraw", status_code=status.HTTP_204_NO_CONTENT)
async def withdraw_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    trash_scope: trash.Trash,
    db: DB,
    teacher: CurrentTeacher,
) -> None:
    """Take back an own pending proposal; its content leaves for the trash (issue #125). Never gated."""
    snap = await trash_snapshots.snapshot_contribution(db, contribution_id, "withdrawn")
    await contrib.decide_without_merge(teacher, contribution_id, db, status="withdrawn")
    await _trash_contribution(trash_scope, snap, contribution_id, db)
    await audit_svc.log(db, request, teacher, "CONTRIBUTION_WITHDRAWN", contribution_id)
