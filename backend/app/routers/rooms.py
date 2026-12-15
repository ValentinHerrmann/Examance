"""Room layouts of the seating plans — /api/v1/rooms. Plaintext per account; seats stay in the sealed course record."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import DB, CurrentTeacher, get_teaching_teacher
from app.models.teacher import Teacher
from app.schemas.rooms import MAX_ROOMS, Room, Rooms

router = APIRouter(tags=["rooms"], dependencies=[Depends(get_teaching_teacher)])


def _stored(teacher: Teacher) -> list[Room]:
    try:
        return Rooms.model_validate({"rooms": teacher.room_layouts or []}).rooms
    except ValidationError:
        # A list stored by another version that no longer validates reads as empty.
        return []


async def _locked(db: AsyncSession, teacher: Teacher) -> Teacher:
    """The teacher row under a lock, so two tabs editing different rooms never drop each other's change."""
    query = select(Teacher).where(Teacher.id == teacher.id).with_for_update()
    return (await db.execute(query.execution_options(populate_existing=True))).scalar_one()


@router.get("/rooms")
async def list_rooms(teacher: CurrentTeacher) -> Rooms:
    """The account's rooms."""
    return Rooms(rooms=_stored(teacher))


@router.put("/rooms/{room_id}")
async def save_room(room_id: str, body: Room, teacher: CurrentTeacher, db: DB) -> Room:
    """Create or replace one room."""
    if body.id != room_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The room id does not match the path.",
            headers={"code": "ERR_ROOM_ID_MISMATCH"},
        )
    row = await _locked(db, teacher)
    rooms = _stored(row)
    index = next((i for i, r in enumerate(rooms) if r.id == room_id), None)
    if index is None:
        if len(rooms) >= MAX_ROOMS:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This account holds the maximum number of rooms. Delete one first.",
                headers={"code": "ERR_ROOM_LIMIT"},
            )
        rooms.append(body)
    else:
        rooms[index] = body
    row.room_layouts = [r.model_dump() for r in rooms]
    await db.flush()
    return body


@router.delete("/rooms/{room_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_room(room_id: str, teacher: CurrentTeacher, db: DB) -> None:
    """Delete one room; seating plans keep their copy of its tables. Deleting a missing room succeeds."""
    row = await _locked(db, teacher)
    rooms = [r for r in _stored(row) if r.id != room_id]
    row.room_layouts = [r.model_dump() for r in rooms] or None
    await db.flush()
