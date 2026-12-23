"""Gradebook — /api/v1/gradebook (issue #375, docs/dev/gradebook.md). Grades are sealed results: writes carry the `server_results` gate, reads and deletes never do."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select

from app.dependencies import (
    DB,
    TeachingTeacher,
    agent_scope_refused,
    agent_write_time,
    get_teaching_teacher,
)
from app.models.course import RosterStudent
from app.models.gradebook import GradeEntry, GradeItem
from app.models.teacher import Teacher
from app.schemas.gradebook import (
    GradeEntryIn,
    GradeEntryResponse,
    GradeItemIn,
    GradeItemResponse,
)
from app.services import audit as audit_svc
from app.services import erasures, sealed_rows, trash, trash_snapshots
from app.services.capabilities import require_module, require_server_results_writable

# Grade rows serve the gradebook, criterion sheets and participation periods (sealed type): writable while any is allowed.
_grade_rows_module = require_module("gradebook", "criterion_sheets", "participation")

router = APIRouter(
    prefix="/gradebook", tags=["gradebook"], dependencies=[Depends(get_teaching_teacher)]
)

_Permanent = Annotated[bool, Query(description="GDPR Art. 17 erasure: skip the trash.")]
_CourseFilter = Annotated[uuid.UUID | None, Query(description="Only this course's rows.")]
_ITEM_MISSING = ("Grade item", "ERR_GRADE_ITEM_NOT_FOUND")
_ENTRY_MISSING = ("Grade", "ERR_GRADE_ENTRY_NOT_FOUND")


def _item_out(row: GradeItem) -> GradeItemResponse:
    return GradeItemResponse(**sealed_rows.sealed_fields(row), course_id=row.course_id)


def _entry_out(row: GradeEntry) -> GradeEntryResponse:
    return GradeEntryResponse(
        **sealed_rows.sealed_fields(row), item_id=row.item_id, student_id=row.student_id,
        agent_token_at=row.agent_token_at,
    )


async def _own_item(db: DB, teacher: Teacher, item_id: uuid.UUID) -> GradeItem:
    row = await db.scalar(
        select(GradeItem).where(GradeItem.id == item_id, GradeItem.teacher_id == teacher.id)
    )
    if row is None:
        raise sealed_rows.not_found(*_ITEM_MISSING)
    return row


# --- items -------------------------------------------------------------------------------------


@router.get("/items")
async def list_grade_items(
    db: DB, teacher: TeachingTeacher, course_id: _CourseFilter = None
) -> list[GradeItemResponse]:
    """The teacher's grade items, of one course or all."""
    query = select(GradeItem).where(GradeItem.teacher_id == teacher.id)
    if course_id is not None:
        query = query.where(GradeItem.course_id == course_id)
    return [_item_out(r) for r in await db.scalars(query)]


@router.put(
    "/items/{item_id}",
    dependencies=[Depends(require_server_results_writable), Depends(_grade_rows_module)],
)
async def put_grade_item(
    item_id: uuid.UUID, body: GradeItemIn, request: Request, db: DB, teacher: TeachingTeacher
) -> GradeItemResponse:
    """Upsert by the client-minted id; the course must be the teacher's and never changes on an existing row; a stale `expected_updated_at` answers 412."""
    await erasures.require_seen(db, request, teacher)
    await sealed_rows.own_course(db, teacher, body.course_id)
    row = await sealed_rows.upsert_sealed(
        db,
        GradeItem,
        item_id,
        teacher,
        body,
        {"course_id": body.course_id},
        _ITEM_MISSING,
        # Two first writes of one new item (a grade and its settings) race to insert: 409, never 500.
        ("The grade item was just created.", "ERR_GRADE_ITEM_EXISTS"),
        expected_updated_at=body.expected_updated_at,
    )
    return _item_out(row)


async def _refuse_agent_delete(db: DB, item_id: uuid.UUID, permanent: bool) -> None:
    """Agents never delete grades: 409 when the item holds one, 403 for a permanent delete."""
    if permanent:
        raise agent_scope_refused("Agents delete only to the trash.")
    graded = await db.scalar(select(GradeEntry.id).where(GradeEntry.item_id == item_id).limit(1))
    if graded is not None:
        raise sealed_rows.conflict(
            "The grade item holds grades; delete it in Examance.", "ERR_GRADE_ITEM_HAS_GRADES"
        )


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_grade_item(
    item_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    """Delete a grade item with every grade on it; an agent token only to the trash and only while no grade is on it (#440)."""
    row = await _own_item(db, teacher, item_id)
    if getattr(request.state, "agent_token", None) is not None:
        await _refuse_agent_delete(db, row.id, permanent)
    snap = await trash_snapshots.snapshot_grade_item(db, row.id)
    if permanent:
        await trash.purge_copies(db, teacher, ("grade_item", "grade_entry"), item_id=row.id)
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        label = await sealed_rows.course_label(db, row.course_id)
        await trash_scope.capture(
            db, "grade_item", snap, label={**label, "item_id": str(row.id)}
        )
    await snap.delete(db)


# --- entries -----------------------------------------------------------------------------------


@router.get("/entries")
async def list_grade_entries(
    db: DB, teacher: TeachingTeacher, course_id: _CourseFilter = None
) -> list[GradeEntryResponse]:
    """The teacher's grades, of one course's items or all."""
    query = select(GradeEntry).where(GradeEntry.teacher_id == teacher.id)
    if course_id is not None:
        query = query.join(GradeItem, GradeItem.id == GradeEntry.item_id).where(
            GradeItem.course_id == course_id
        )
    return [_entry_out(r) for r in await db.scalars(query)]


@router.put(
    "/entries/{entry_id}",
    dependencies=[Depends(require_server_results_writable), Depends(_grade_rows_module)],
)
async def put_grade_entry(
    entry_id: uuid.UUID, body: GradeEntryIn, request: Request, db: DB, teacher: TeachingTeacher
) -> GradeEntryResponse:
    """Upsert by id; item and student must both be the teacher's and never change on an existing row; a stale `expected_updated_at` answers 412."""
    await _own_item(db, teacher, body.item_id)
    await sealed_rows.own_student(db, teacher, body.student_id)
    row = await sealed_rows.upsert_sealed(
        db,
        GradeEntry,
        entry_id,
        teacher,
        body,
        {"item_id": body.item_id, "student_id": body.student_id},
        _ENTRY_MISSING,
        ("The student already has a grade on this item.", "ERR_GRADE_ENTRY_EXISTS"),
        expected_updated_at=body.expected_updated_at,
    )
    row.agent_token_at = agent_write_time(request)
    return _entry_out(row)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_grade_entry(
    entry_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    row = await db.scalar(
        select(GradeEntry).where(GradeEntry.id == entry_id, GradeEntry.teacher_id == teacher.id)
    )
    if row is None:
        raise sealed_rows.not_found(*_ENTRY_MISSING)
    snap = await trash_snapshots.snapshot_grade_entry(db, row.id)
    if permanent:
        await trash.purge_copies(db, teacher, ("grade_entry",), item_id=row.item_id, student_id=row.student_id)
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        item = await db.get(GradeItem, row.item_id)
        student = await db.get(RosterStudent, row.student_id)
        label = await sealed_rows.course_label(db, item.course_id) if item is not None else {}
        label["item_id"] = str(row.item_id)
        label.update(sealed_rows.student_label(student))
        await trash_scope.capture(db, "grade_entry", snap, label=label)
    await snap.delete(db)
