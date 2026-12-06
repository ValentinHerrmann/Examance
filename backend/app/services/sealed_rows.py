"""Shared handling of client-sealed rows keyed by client ids (courses, roster and gradebook routers): decode, upsert, ownership lookups."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any, Protocol

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.gradebook import GradeEntry, GradeItem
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


async def upsert_sealed[R: (RosterStudent, CourseEnrolment, GradeItem, GradeEntry)](
    db: AsyncSession,
    model: type[R],
    row_id: uuid.UUID,
    teacher: Teacher,
    body: SealedIn,
    keys: dict[str, uuid.UUID],
    missing: tuple[str, str],
    clash: tuple[str, str] | None = None,
) -> R:
    """Upsert a sealed row by its client-minted id; a row of another account, or with other *keys*, answers 404 and never changes owner or keys."""
    ct, iv, key_id = decode_sealed(body)
    row = await db.get(model, row_id)
    if row is not None and (
        row.teacher_id != teacher.id or any(getattr(row, k) != v for k, v in keys.items())
    ):
        raise not_found(*missing)
    if row is None:
        row = model(id=row_id, teacher_id=teacher.id, **keys)
        db.add(row)
    row.payload_ciphertext, row.payload_iv, row.key_id = ct, iv, key_id
    row.updated_at = now()
    # Only a clash the client can resolve answers 409: the offline queue drops a write answered 409.
    if clash is None:
        await db.flush()
    else:
        await flush_or_conflict(db, *clash)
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
