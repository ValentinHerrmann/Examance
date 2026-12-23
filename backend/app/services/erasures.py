"""Erased people and writes that waited on a device: a write made before the erasure is not applied after it (docs/dev/trash.md, "Changes that arrive after an erasure")."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.audit_log import AuditLog
from app.models.teacher import Teacher
from app.services import audit
from app.services.account_lock import lock_account
from app.services.capabilities import RESULTS_WRITE_HEADER
from app.services.tokens import sha256_hex

# How long the offline queue kept the write, in milliseconds: a duration, so the device's clock may be wrong. Absent on a write sent at once.
WAITING_HEADER = "X-Waiting-Ms"
_LONGEST_WAIT = timedelta(days=3650)
# A queued erasure reaches the server a little later than its wait says; the slack keeps what the teacher entered right after it.
_ON_THE_WAY = timedelta(minutes=1)


def exam_student(exam_id: uuid.UUID, pseudonym_hmac: str) -> str:
    # With the exam: version-1 pseudonyms are the same in every exam.
    return f"erased:{exam_id}:{pseudonym_hmac}"


def roster_student(student_id: uuid.UUID) -> str:
    return f"erased:{student_id}"


def any_roster_student(teacher: Teacher) -> str:
    """Stands for every roster student of the account: seats and teams are sealed, so the server cannot tell whom they name."""
    return f"erased:roster:{teacher.id}"


def _waited(request: Request) -> timedelta | None:
    value = request.headers.get(WAITING_HEADER, "")
    if not (value.isascii() and value.isdigit()):
        return None
    # Compared by length first, so a very long number is never converted.
    return _LONGEST_WAIT if len(value) > 12 else min(timedelta(milliseconds=int(value)), _LONGEST_WAIT)


async def begin(db: AsyncSession, teacher: Teacher) -> None:
    """Take the lock the checks below take: a waiting write finishes before the erasure reads the rows, or sees the erasure. After the trash locks, before the live rows are read."""
    await lock_account(db, teacher.id)


async def record(db: AsyncSession, request: Request, teacher: Teacher, *people: str) -> None:
    """Note a GDPR erasure (only one announced as such, never housekeeping deletes) as audit entries, dated when the teacher asked for it."""
    if request.headers.get(RESULTS_WRITE_HEADER) != "erasure":
        return
    waited = _waited(request)
    asked_at = datetime.now(UTC) - (timedelta() if waited is None else waited + _ON_THE_WAY)
    for person in people:
        entry = await audit.log(db, request, teacher, "DELETE", person)
        entry.created_at = asked_at


async def _erased_since(db: AsyncSession, request: Request, teacher: Teacher, person: str) -> bool:
    waited = _waited(request)
    if waited is None:
        return False
    await lock_account(db, teacher.id)
    row = await db.scalar(
        select(AuditLog.id)
        .where(
            AuditLog.teacher_id == teacher.id,
            AuditLog.action == "DELETE",
            AuditLog.target_hash == sha256_hex(person),
            AuditLog.created_at > datetime.now(UTC) - waited,
        )
        .limit(1)
    )
    return row is not None


async def require_not_erased(db: AsyncSession, request: Request, teacher: Teacher, person: str) -> None:
    """410 for a waiting write that would create *person* although they were erased after it was made."""
    if await _erased_since(db, request, teacher, person):
        raise api_error(
            status.HTTP_410_GONE,
            "This person was deleted for good after the change was made.",
            "ERR_PERSON_ERASED",
        )


async def require_seen(db: AsyncSession, request: Request, teacher: Teacher) -> None:
    """409 for waiting seats or teams made before a roster student was erased: the web app keeps them and asks the teacher."""
    if await _erased_since(db, request, teacher, any_roster_student(teacher)):
        raise api_error(
            status.HTTP_409_CONFLICT,
            "A student was deleted for good after this change to seats or teams was made.",
            "ERR_ERASED_SINCE",
        )
