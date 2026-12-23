"""Delivery status of result mails and Artemis messages (issue #221, docs/dev/result_sharing.md). The only code that reads or writes `result_deliveries`."""
from __future__ import annotations

import secrets
import uuid
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.course import Course
from app.models.result_delivery import ResultDelivery
from app.schemas.result_share import ResultDeliveryOut
from app.services.exam_queries import find_own_course, find_own_exam
from app.services.share_owner import ShareOwner
from app.services.tokens import aware

# How long the share dialog waits for bounces after an e-mail run; later bounces are forwarded to the teacher.
BOUNCE_WATCH_SECONDS = 30
_DETAIL_MAX = 200
# `detail` of an e-mail that was not handed out: refused by the mail server, waiting for the next daily quota, or without a live link.
DETAIL_SMTP = "SMTP"
DETAIL_QUOTA = "QUOTA"
DETAIL_LINK = "LINK"


def new_token() -> str:
    return secrets.token_hex(16)


def to_out(row: ResultDelivery) -> ResultDeliveryOut:
    return ResultDeliveryOut(
        student_key=row.student_key,
        channel=row.channel,  # type: ignore[arg-type]
        status=row.status,  # type: ignore[arg-type]
        detail=row.detail,
        updated_at=row.updated_at,
        watch_until=row.watch_until,
    )


async def require_own(db: AsyncSession, teacher_id: uuid.UUID, owner: ShareOwner) -> None:
    """404 unless the owner's exam or course is the teacher's (for endpoints that get it in the body)."""
    if owner.exam_id is not None:
        if await find_own_exam(db, teacher_id, owner.exam_id) is None:
            raise api_error(status.HTTP_404_NOT_FOUND, "Exam not found.", "ERR_EXAM_NOT_FOUND")
    elif owner.course_id is None or await find_own_course(db, teacher_id, owner.course_id) is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Course not found.", "ERR_COURSE_NOT_FOUND")


async def record(
    db: AsyncSession,
    teacher_id: uuid.UUID,
    owner: ShareOwner,
    student_key: str,
    channel: str,
    outcome: str,
    *,
    detail: str | None = None,
    mail_token: str | None = None,
) -> None:
    """Upsert one student's status; a resend replaces the earlier row and restarts the bounce window."""
    now = datetime.now(UTC)
    row = await db.scalar(
        select(ResultDelivery).where(
            *owner.where(ResultDelivery),
            ResultDelivery.student_key == student_key,
            ResultDelivery.channel == channel,
        )
    )
    if row is None:
        row = ResultDelivery(
            teacher_id=teacher_id, **owner.columns(), student_key=student_key, channel=channel
        )
        db.add(row)
    row.teacher_id = teacher_id
    row.status = outcome
    row.detail = detail[:_DETAIL_MAX] if detail else None
    row.mail_token = mail_token
    row.watch_until = now + timedelta(seconds=BOUNCE_WATCH_SECONDS)
    row.created_at = now
    row.updated_at = now
    await db.flush()


async def announce(
    db: AsyncSession, teacher_id: uuid.UUID, owner: ShareOwner, student_keys: Iterable[str]
) -> None:
    """Mark the e-mail to each student as waiting before a run sends any, so a run that stops anywhere leaves who is still missing. A bounced student stays bounced: the reason is needed to correct the address. The earlier mail's token is kept, so its late bounce still finds the student."""
    keys = set(student_keys)
    rows = await db.scalars(
        select(ResultDelivery).where(
            *owner.where(ResultDelivery),
            ResultDelivery.student_key.in_(keys),
            ResultDelivery.channel == "email",
        )
    )
    known = {row.student_key: row for row in rows}
    for student_key in keys:
        row = known.get(student_key)
        if row is None or row.status != "bounced":
            token = row.mail_token if row else None
            await record(db, teacher_id, owner, student_key, "email", "waiting", mail_token=token)


async def known_students(
    db: AsyncSession, owner: ShareOwner, student_keys: Iterable[str]
) -> set[str]:
    """Those of *student_keys* that have a status already."""
    rows = await db.scalars(
        select(ResultDelivery.student_key).where(
            *owner.where(ResultDelivery), ResultDelivery.student_key.in_(set(student_keys))
        )
    )
    return set(rows)


async def quota_reached(db: AsyncSession, owner: ShareOwner) -> None:
    """Name the daily quota as the reason for every e-mail of *owner* that is still waiting."""
    await db.execute(
        update(ResultDelivery)
        .where(*owner.where(ResultDelivery), ResultDelivery.status == "waiting")
        .values(detail=DETAIL_QUOTA)
    )


async def record_unsent(
    db: AsyncSession,
    teacher_id: uuid.UUID,
    owner: ShareOwner,
    student_keys: Iterable[str],
    detail: str,
) -> None:
    """Mark the e-mail to each student as failed for *detail*, so the teacher can pick exactly them for the next send."""
    for student_key in student_keys:
        await record(db, teacher_id, owner, student_key, "email", "failed", detail=detail)


async def list_for(db: AsyncSession, owner: ShareOwner) -> Sequence[ResultDelivery]:
    return (
        await db.scalars(
            select(ResultDelivery)
            .where(*owner.where(ResultDelivery))
            .order_by(ResultDelivery.updated_at)
        )
    ).all()


async def close_window(db: AsyncSession, owner: ShareOwner, teacher_id: uuid.UUID) -> None:
    """The teacher left the dialog: bounces from now on are forwarded to them by mail."""
    now = datetime.now(UTC)
    await db.execute(
        update(ResultDelivery)
        .where(
            *owner.where(ResultDelivery),
            ResultDelivery.teacher_id == teacher_id,
            ResultDelivery.watch_until > now,
        )
        .values(watch_until=now)
    )


async def by_token(db: AsyncSession, token: str) -> ResultDelivery | None:
    return await db.scalar(select(ResultDelivery).where(ResultDelivery.mail_token == token))


def window_open(row: ResultDelivery) -> bool:
    """Whether the teacher's dialog still waits for this row; SQLite returns naive datetimes, which are UTC."""
    return aware(row.watch_until) > datetime.now(UTC)


def apply_bounce(row: ResultDelivery, action: str, smtp_status: str | None) -> None:
    """Mark *row* bounced or delayed; a later "delayed" never hides a bounce, and one about an earlier mail never ends the waiting for the next."""
    if action == "delayed" and row.status in ("bounced", "waiting"):
        return
    row.status = "bounced" if action == "failed" else "delayed"
    row.detail = smtp_status
    row.updated_at = datetime.now(UTC)


async def drop_student(db: AsyncSession, owner: ShareOwner, student_key: str) -> None:
    """A deleted student's status goes with their link."""
    await db.execute(
        delete(ResultDelivery).where(*owner.where(ResultDelivery), ResultDelivery.student_key == student_key)
    )


async def drop_roster_student(db: AsyncSession, teacher_id: uuid.UUID, student_key: str) -> None:
    """The same for a persistent student, in every course of the teacher."""
    courses = select(Course.id).where(Course.teacher_id == teacher_id)
    await db.execute(
        delete(ResultDelivery).where(
            ResultDelivery.course_id.in_(courses), ResultDelivery.student_key == student_key
        )
    )


async def drop_exams(db: AsyncSession, exam_ids: Sequence[uuid.UUID]) -> None:
    """Statuses are not captured into the trash: a restored exam starts without them."""
    if exam_ids:
        await db.execute(delete(ResultDelivery).where(ResultDelivery.exam_id.in_(exam_ids)))


async def drop_courses(db: AsyncSession, course_ids: Sequence[uuid.UUID]) -> None:
    """Sheet statuses go with the course, like exam statuses with the exam (issue #427)."""
    if course_ids:
        await db.execute(delete(ResultDelivery).where(ResultDelivery.course_id.in_(course_ids)))


async def purge_older_than(db: AsyncSession, cutoff: datetime, *, dry_run: bool = False) -> int:
    """Retention: delete statuses last updated before *cutoff*; returns how many."""
    stale = (
        await db.scalars(select(ResultDelivery.id).where(ResultDelivery.updated_at < cutoff))
    ).all()
    if stale and not dry_run:
        await db.execute(delete(ResultDelivery).where(ResultDelivery.id.in_(stale)))
    return len(stale)
