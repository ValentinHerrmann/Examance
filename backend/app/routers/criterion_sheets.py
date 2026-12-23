"""Criterion sheets — /api/v1/criterion-sheets (issue #387, docs/dev/criterion_sheets.md). The account's plaintext library of rubrics; sharing, copying and resync need the `exercise_sharing` switch. Visibility is decided only in app/services/criterion_sheets.py."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.dependencies import DB, TeachingTeacher, get_teaching_teacher
from app.models.criterion_sheet import CriterionSheet
from app.models.teacher import Teacher
from app.schemas.criterion_sheets import (
    CriterionSheetIn,
    CriterionSheetPatch,
    CriterionSheetResponse,
    CriterionSheetResync,
    CriterionSheetResyncPreview,
    CriterionSheetSharing,
    RubricContent,
    SharedCriterionSheet,
)
from app.services import audit as audit_svc
from app.services import criterion_sheets as sheets
from app.services import fork_network, sealed_rows, shared_networks, trash, trash_snapshots
from app.services.capabilities import ensure_exercise_sharing, require_exercise_sharing

router = APIRouter(
    prefix="/criterion-sheets",
    tags=["criterion-sheets"],
    dependencies=[Depends(get_teaching_teacher)],
)

SharingTeacher = Annotated[Teacher, Depends(require_exercise_sharing)]
_Permanent = Annotated[bool, Query(description="Skip the trash.")]


def _out(row: CriterionSheet, update: bool | None = None) -> CriterionSheetResponse:
    return CriterionSheetResponse(
        id=row.id,
        name=row.name,
        content=RubricContent.model_validate(row.content),
        is_public=row.is_public,
        copied_from_id=row.copied_from_id,
        update_available=update,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _dump(content: RubricContent) -> dict[str, object]:
    return content.model_dump(by_alias=True, exclude_none=True)


# Static paths first: `/shared` must match before `/{sheet_id}`.


@router.get("/shared")
async def list_shared_sheets(db: DB, teacher: SharingTeacher) -> list[SharedCriterionSheet]:
    """Sheets other accounts shared; read-only, only ever copied. Grouped by fork network; forks without own changes are left out and only counted (issue #251)."""
    view = await shared_networks.criterion_sheet_view(teacher, db)
    rows = await db.scalars(
        select(CriterionSheet)
        .where(sheets.shared_with_clause(teacher))
        .order_by(CriterionSheet.name)
    )
    return [
        SharedCriterionSheet(
            id=r.id,
            name=r.name,
            content=RubricContent.model_validate(r.content),
            updated_at=r.updated_at,
            network=view.info.get(r.id),
        )
        for r in rows
        if r.id not in view.hidden
    ]


@router.get("")
async def list_criterion_sheets(db: DB, teacher: TeachingTeacher) -> list[CriterionSheetResponse]:
    """The account's own sheets, with an update flag on copies whose source changed."""
    rows = list(
        await db.scalars(
            select(CriterionSheet)
            .where(CriterionSheet.teacher_id == teacher.id)
            .order_by(CriterionSheet.name)
        )
    )
    updates = await sheets.update_available(db, teacher, rows) if teacher.allow_exercise_sharing else {}
    return [_out(r, updates.get(r.id)) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_criterion_sheet(
    body: CriterionSheetIn, db: DB, teacher: TeachingTeacher
) -> CriterionSheetResponse:
    """Create a sheet; a client-minted id that already exists answers 409."""
    sheet_id = body.id or uuid.uuid4()
    if await db.get(CriterionSheet, sheet_id) is not None or await trash.id_reserved(
        db, teacher, "criterion_sheet", sheet_id
    ):
        raise sheets.conflict()
    now = datetime.now(UTC)
    row = CriterionSheet(
        id=sheet_id,
        teacher_id=teacher.id,
        name=body.name.strip(),
        content=_dump(body.content),
        is_public=False,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    # Two first writes of one client-minted id race past the check above: the loser answers 409 too, never 500.
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise sheets.conflict() from None
    return _out(row)


@router.get("/{sheet_id}")
async def get_criterion_sheet(
    sheet_id: uuid.UUID, db: DB, teacher: TeachingTeacher
) -> CriterionSheetResponse:
    row = await sheets.own_sheet(db, teacher, sheet_id)
    updates = await sheets.update_available(db, teacher, [row]) if teacher.allow_exercise_sharing else {}
    return _out(row, updates.get(row.id))


@router.patch("/{sheet_id}")
async def update_criterion_sheet(
    sheet_id: uuid.UUID, body: CriterionSheetPatch, db: DB, teacher: TeachingTeacher
) -> CriterionSheetResponse:
    """Change name or content; grade items keep the snapshot they were made with; a stale `expected_updated_at` answers 412."""
    row = await sheets.own_sheet(db, teacher, sheet_id)
    if body.expected_updated_at is not None:
        sealed_rows.require_unchanged(row.updated_at, body.expected_updated_at)
    if body.name is not None:
        row.name = body.name.strip()
    if body.content is not None:
        row.content = _dump(body.content)
    row.updated_at = datetime.now(UTC)
    await db.flush()
    return _out(row)


@router.delete("/{sheet_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_criterion_sheet(
    sheet_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    """Delete a sheet into the trash; copies others made stay theirs."""
    row = await sheets.own_sheet(db, teacher, sheet_id)
    snap = await trash_snapshots.snapshot_criterion_sheet(db, row.id)
    if permanent:
        await trash.purge_copies(db, teacher, ("criterion_sheet",), sheet_id=row.id)
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        await trash_scope.capture(
            db, "criterion_sheet", snap, label={"sheet_id": str(row.id), "sheet_name": row.name}
        )
    await snap.delete(db)


@router.put("/{sheet_id}/sharing")
async def set_criterion_sheet_sharing(
    sheet_id: uuid.UUID,
    body: CriterionSheetSharing,
    request: Request,
    db: DB,
    teacher: TeachingTeacher,
) -> CriterionSheetResponse:
    """Share or unshare an own sheet, forks too (issue #251); unsharing is always allowed."""
    row = await sheets.own_sheet(db, teacher, sheet_id)
    if body.shared:
        ensure_exercise_sharing(teacher)
    if row.is_public != body.shared:
        row.is_public = body.shared
        action = "CRITERION_SHEET_SHARED" if body.shared else "CRITERION_SHEET_UNSHARED"
        await audit_svc.log(db, request, teacher, action, row.id)
        await db.flush()
    return _out(row)


@router.post("/{sheet_id}/copy", status_code=status.HTTP_201_CREATED)
async def copy_criterion_sheet(
    sheet_id: uuid.UUID, request: Request, db: DB, teacher: SharingTeacher
) -> CriterionSheetResponse:
    """Copy a shared sheet into the own library, linked to its source for resync."""
    source = await sheets.shared_sheet(db, teacher, sheet_id)
    nodes = await fork_network.load_nodes(db, shared_networks.SHEET_NETWORK, [source.id])
    row = sheets.copy_of(source, teacher, fork_network.fork_root(source.id, nodes))
    db.add(row)
    await audit_svc.log(db, request, teacher, "CRITERION_SHEET_COPIED", source.id)
    await db.flush()
    return _out(row, False)


async def _copy_and_source(db: DB, teacher: Teacher, sheet_id: uuid.UUID) -> tuple[CriterionSheet, CriterionSheet]:
    row = await sheets.own_sheet(db, teacher, sheet_id)
    if row.copied_from_id is None:
        raise sheets.not_found()
    return row, await sheets.shared_sheet(db, teacher, row.copied_from_id)


@router.get("/{sheet_id}/resync-preview")
async def preview_criterion_sheet_resync(
    sheet_id: uuid.UUID, db: DB, teacher: SharingTeacher
) -> CriterionSheetResyncPreview:
    """The source an update would take, with the fingerprint to send back with the resync."""
    row, source = await _copy_and_source(db, teacher, sheet_id)
    return CriterionSheetResyncPreview(
        source_name=source.name,
        source_content=RubricContent.model_validate(source.content),
        source_fingerprint=sheets.fingerprint(source.content),
        locally_modified=sheets.fingerprint(row.content) != row.synced_fingerprint,
    )


@router.post("/{sheet_id}/resync")
async def resync_criterion_sheet(
    sheet_id: uuid.UUID, body: CriterionSheetResync, db: DB, teacher: SharingTeacher
) -> CriterionSheetResponse:
    """Take the source's current content into an own copy (409 when the source changed since the preview, or the copy was changed unless forced)."""
    row, source = await _copy_and_source(db, teacher, sheet_id)
    sheets.resync(row, source, force=body.force, reviewed=body.source_fingerprint)
    await db.flush()
    return _out(row, False)
