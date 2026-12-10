"""Participation notes — /api/v1/participation (issue #389, docs/dev/participation.md): sealed results, so writes carry the `server_results` gate; reads and deletes never do."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select

from app.dependencies import DB, TeachingTeacher, get_teaching_teacher
from app.models.participation import ParticipationNote
from app.schemas.gradebook import ParticipationNoteIn, ParticipationNoteResponse
from app.services import audit as audit_svc
from app.services import sealed_rows
from app.services.capabilities import require_module, require_server_results_writable

router = APIRouter(
    prefix="/participation",
    tags=["participation"],
    dependencies=[Depends(get_teaching_teacher)],
)

_Permanent = Annotated[bool, Query(description="Must be true: notes are erased, never trashed.")]
_CourseFilter = Annotated[uuid.UUID | None, Query(description="Only this course's notes.")]
_StudentFilter = Annotated[uuid.UUID | None, Query(description="Only this student's notes.")]
_NOTE_MISSING = ("Participation note", "ERR_PARTICIPATION_NOTE_NOT_FOUND")
# The client erases a note only within 100 minutes of recording it; five minutes of slack absorb clock drift.
FRESH_WINDOW = timedelta(minutes=105)


def _out(row: ParticipationNote) -> ParticipationNoteResponse:
    return ParticipationNoteResponse(
        **sealed_rows.sealed_fields(row),
        course_id=row.course_id,
        student_id=row.student_id,
        created_at=row.created_at,
    )


@router.get("/notes")
async def list_participation_notes(
    db: DB,
    teacher: TeachingTeacher,
    course_id: _CourseFilter = None,
    student_id: _StudentFilter = None,
) -> list[ParticipationNoteResponse]:
    """The teacher's participation notes, optionally of one course and/or one student."""
    query = select(ParticipationNote).where(ParticipationNote.teacher_id == teacher.id)
    if course_id is not None:
        query = query.where(ParticipationNote.course_id == course_id)
    if student_id is not None:
        query = query.where(ParticipationNote.student_id == student_id)
    return [_out(r) for r in await db.scalars(query)]


@router.put(
    "/notes/{note_id}",
    dependencies=[
        Depends(require_server_results_writable),
        Depends(require_module("participation")),
    ],
)
async def put_participation_note(
    note_id: uuid.UUID, body: ParticipationNoteIn, db: DB, teacher: TeachingTeacher
) -> ParticipationNoteResponse:
    """Upsert by id; course and student must be the teacher's and never change on an existing row; a stale `expected_updated_at` answers 412 `ERR_SEALED_ROW_STALE`."""
    await sealed_rows.own_course(db, teacher, body.course_id)
    await sealed_rows.own_student(db, teacher, body.student_id)
    row = await sealed_rows.upsert_sealed(
        db,
        ParticipationNote,
        note_id,
        teacher,
        body,
        {"course_id": body.course_id, "student_id": body.student_id},
        _NOTE_MISSING,
        expected_updated_at=body.expected_updated_at,
        stale_clash=True,
    )
    return _out(row)


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_participation_note(
    note_id: uuid.UUID,
    request: Request,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    """Erase a fresh note for good; without `permanent=true` 422 `ERR_PERMANENT_REQUIRED` (deletes are tombstone writes), and a note received longer ago than `FRESH_WINDOW` 422 `ERR_NOTE_NOT_FRESH`, so the legal log never depends on the client's clock."""
    if not permanent:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Participation notes are erased permanently only.",
            headers={"code": "ERR_PERMANENT_REQUIRED"},
        )
    row = await db.scalar(
        select(ParticipationNote).where(
            ParticipationNote.id == note_id, ParticipationNote.teacher_id == teacher.id
        )
    )
    if row is None:
        raise sealed_rows.not_found(*_NOTE_MISSING)
    created = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=UTC)
    if datetime.now(UTC) - created > FRESH_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Only a note recorded in the last 100 minutes can be erased; delete it as a struck-through entry instead.",
            headers={"code": "ERR_NOTE_NOT_FRESH"},
        )
    await audit_svc.log(db, request, teacher, "DELETE", row.id)
    await db.delete(row)
