"""Shared handling of client-sealed rows keyed by client ids (courses, roster and gradebook routers): decode, upsert, ownership lookups."""
from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any, Protocol

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.gradebook import GradeEntry, GradeItem
from app.models.participation import ParticipationNote
from app.models.teacher import Teacher
from app.schemas.binary import GCM_IV_BYTES, decode_b64, encode_b64
from app.schemas.courses import SealedIn
from app.services.exam_queries import find_own_course

KEY_ID_BYTES = 16


class SealedRow(Protocol):
    id: Any
    teacher_id: Any
    updated_at: Any
    payload_ciphertext: bytes
    payload_iv: bytes
    key_id: bytes


def now() -> datetime:
    return datetime.now(UTC)


def decode_sealed(body: SealedIn) -> tuple[bytes, bytes, bytes]:
    return (
        decode_b64(body.payload_ciphertext_b64, "payload_ciphertext_b64"),
        decode_b64(body.payload_iv_b64, "payload_iv_b64", expected_len=GCM_IV_BYTES),
        decode_b64(body.key_id_b64, "key_id_b64", expected_len=KEY_ID_BYTES),
    )


def sealed_fields(row: SealedRow) -> dict[str, Any]:
    """The id, timestamp and sealed payload every sealed row answers with."""
    return {
        "id": row.id,
        "updated_at": row.updated_at,
        "payload_ciphertext_b64": encode_b64(row.payload_ciphertext),
        "payload_iv_b64": encode_b64(row.payload_iv),
        "key_id_b64": encode_b64(row.key_id),
    }


def not_found(what: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found.", headers={"code": code}
    )


def conflict(detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT, detail=detail, headers={"code": code}
    )


async def flush_or_conflict(db: AsyncSession, detail: str, code: str) -> None:
    """Flush; a unique or primary-key clash (a concurrent first write included) answers 409."""
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise conflict(detail, code) from None


async def insert_or_winner[R](
    db: AsyncSession, row: R, winner: Callable[[], Awaitable[R | None]]
) -> tuple[R, bool]:
    """Insert *row* in a savepoint: `(row, True)`; on a unique clash (a concurrent first write) `(winner(), False)` for the caller to update, re-raising when there is none."""
    try:
        async with db.begin_nested():
            db.add(row)
    except IntegrityError:
        found = await winner()
        if found is None:
            raise
        return found, False
    return row, True


async def flush_or_stale(db: AsyncSession) -> None:
    """Flush; a concurrent first write of the same id answers 412, so the client re-reads and the offline queue keeps the write."""
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise stale("The row was written meanwhile.", "ERR_SEALED_ROW_STALE") from None


async def own_course(db: AsyncSession, teacher: Teacher, course_id: uuid.UUID) -> Course:
    course = await find_own_course(db, teacher.id, course_id)
    if course is None:
        raise not_found("Course", "ERR_COURSE_NOT_FOUND")
    return course


async def own_student(db: AsyncSession, teacher: Teacher, student_id: uuid.UUID) -> RosterStudent:
    student = await db.scalar(
        select(RosterStudent).where(
            RosterStudent.id == student_id, RosterStudent.teacher_id == teacher.id
        )
    )
    if student is None:
        raise not_found("Student", "ERR_ROSTER_STUDENT_NOT_FOUND")
    return student


def stale(detail: str | dict[str, Any], code: str) -> HTTPException:
    # 412, never 409: the offline queue counts a 409 as applied and would drop the write.
    return HTTPException(
        status_code=status.HTTP_412_PRECONDITION_FAILED, detail=detail, headers={"code": code}
    )


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def require_unchanged(stored: datetime | None, expected: datetime) -> None:
    """412 `ERR_SEALED_ROW_STALE` when the row is gone or its `updated_at` is not the one the writer read."""
    if stored is None or _utc(stored) != _utc(expected):
        raise stale("The row changed since it was read.", "ERR_SEALED_ROW_STALE")


async def course_label(db: AsyncSession, course_id: uuid.UUID) -> dict[str, Any]:
    """The course id and title, so the browser can show the course in the trash."""
    course = await db.get(Course, course_id)
    label: dict[str, Any] = {"course_id": str(course_id)}
    if course is not None:
        label["course_title"] = course.title
    return label


async def upsert_sealed[R: (RosterStudent, CourseEnrolment, GradeItem, GradeEntry, ParticipationNote)](
    db: AsyncSession,
    model: type[R],
    row_id: uuid.UUID,
    teacher: Teacher,
    body: SealedIn,
    keys: dict[str, uuid.UUID],
    missing: tuple[str, str],
    clash: tuple[str, str] | None = None,
    expected_updated_at: datetime | None = None,
    stale_clash: bool = False,
) -> R:
    """Upsert a sealed row by its client-minted id; a row of another account, or with other *keys*, answers 404 and never changes owner or keys; a row that is gone or whose `updated_at` is not *expected_updated_at* answers 412 `ERR_SEALED_ROW_STALE`."""
    ct, iv, key_id = decode_sealed(body)
    row = await db.get(model, row_id)
    if row is not None and (
        row.teacher_id != teacher.id or any(getattr(row, k) != v for k, v in keys.items())
    ):
        raise not_found(*missing)
    # A row gone since it was read (erased on another device) is stale too, so an edit never resurrects it.
    if expected_updated_at is not None:
        require_unchanged(row.updated_at if row is not None else None, expected_updated_at)
    if row is None:
        row = model(id=row_id, teacher_id=teacher.id, **keys)
        db.add(row)
    row.payload_ciphertext, row.payload_iv, row.key_id = ct, iv, key_id
    row.updated_at = now()
    # Only a clash the client can resolve answers 409: the offline queue drops a write answered 409; *stale_clash* answers 412 instead.
    if clash is not None:
        await flush_or_conflict(db, *clash)
    elif stale_clash:
        await flush_or_stale(db)
    else:
        await db.flush()
    return row


def student_label(row: RosterStudent | None) -> dict[str, Any]:
    """The sealed student, so the browser can show the name in the trash."""
    if row is None:
        return {}
    return {
        "student_id": str(row.id),
        "payload_ciphertext_b64": encode_b64(row.payload_ciphertext),
        "payload_iv_b64": encode_b64(row.payload_iv),
    }
