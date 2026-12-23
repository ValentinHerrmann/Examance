"""Password reset token and delivery services."""
from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import Request
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.password_reset_token import PasswordResetToken
from app.models.teacher import Teacher
from app.services import account_mail
from app.services.account_lock import lock_account
from app.services.account_mail import Mail
from app.services.auth_session import end_all_access
from app.services.crypto import hash_password_async, verify_password_async
from app.services.key_envelope import invalidate_password_wrap
from app.services.tokens import aware, rowcount, sha256_hex


async def drop_unused_reset_links(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Delete the account's open reset links: a newer link or a new password replaces them."""
    await db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.teacher_id == teacher_id,
            PasswordResetToken.used_at.is_(None),
        )
    )


def password_blocked(teacher: Teacher) -> bool:
    """True for an account whose password was taken away (`services/factor_reset.py`), unlike an invited one that never had any."""
    return teacher.blocked_password_hash is not None


async def is_blocked_password(teacher: Teacher, password: str) -> bool:
    """True when *password* is the one an admin blocked: it may not be chosen again as the new one."""
    blocked = teacher.blocked_password_hash
    return blocked is not None and await verify_password_async(password, blocked)


def _link_kind(teacher: Teacher) -> Literal["reset", "invite", "blocked"]:
    if teacher.password_hash is not None:
        return "reset"
    return "blocked" if password_blocked(teacher) else "invite"


async def create_reset_token(db: AsyncSession, teacher: Teacher) -> tuple[str, Mail]:
    """Generate a single-use reset token, persist its hash, invalidate prior unused tokens. Returns the raw token and the unsent mail carrying it. The wording follows `_link_kind`."""
    raw_token = secrets.token_urlsafe(32)
    token_hash = sha256_hex(raw_token)
    expires_at = datetime.now(UTC) + timedelta(hours=settings.PASSWORD_RESET_TOKEN_TTL_HOURS)

    await drop_unused_reset_links(db, teacher.id)

    reset_token_record = PasswordResetToken(
        teacher_id=teacher.id,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(reset_token_record)
    await db.flush()

    link = account_mail.frontend_link(f"/reset-password?token={raw_token}")
    return raw_token, account_mail.set_password_mail(teacher.email, link, _link_kind(teacher))


async def create_and_send_reset_token(
    db: AsyncSession, teacher: Teacher
) -> tuple[str, bool]:
    """`create_reset_token`, then send the mail now; returns (raw_token, email_sent). For callers that report delivery (admin endpoints). Public endpoints send from a background task instead, so response time does not reveal whether an account exists."""
    raw_token, mail = await create_reset_token(db, teacher)
    return raw_token, bool(await account_mail.send(mail))


async def verify_reset_token(
    db: AsyncSession, raw_token: str
) -> tuple[PasswordResetToken | None, Teacher | None]:
    """Verify raw token matches an unused, unexpired reset token record."""
    token_hash = sha256_hex(raw_token)
    stmt = (
        select(PasswordResetToken, Teacher)
        .join(Teacher, PasswordResetToken.teacher_id == Teacher.id)
        .where(PasswordResetToken.token_hash == token_hash)
    )
    result = await db.execute(stmt)
    row = result.first()
    if not row:
        return None, None

    token_record, teacher = row
    now = datetime.now(UTC)
    if token_record.used_at is not None or aware(token_record.expires_at) <= now:
        return None, None

    # A pending account holds no token of any kind, a reset included. Covers /auth/reset/start and /auth/reset-password alike.
    if teacher.approved_at is None:
        return None, None

    return token_record, teacher


async def apply_new_password(
    db: AsyncSession, teacher: Teacher, new_password: str, request: Request | None = None
) -> None:
    """Every server-side password write: new hash, stale password wrap, open reset links dropped, every session and agent token ended."""
    password_hash = await hash_password_async(new_password)
    await lock_account(db, teacher.id)
    teacher.password_hash = password_hash
    teacher.blocked_password_hash = None
    teacher.password_changed_at = datetime.now(UTC)
    # The server never sees the data key, so it cannot re-wrap it for the new password: a stale wrap makes the client offer the recovery code, not a vault of blank fields. The recovery and passkey wraps still hold the same key.
    await invalidate_password_wrap(db, teacher.id)
    await drop_unused_reset_links(db, teacher.id)
    await end_all_access(db, teacher, request)


async def complete_password_reset(
    db: AsyncSession,
    raw_token: str,
    new_password: str,
    *,
    teacher_id: uuid.UUID,
    request: Request | None = None,
) -> Teacher:
    """Validate and spend the token, then `apply_new_password`. The token must belong to `teacher_id`, the account whose factors the reset session proved."""
    token_record, teacher = await verify_reset_token(db, raw_token)
    if not token_record or not teacher or teacher.id != teacher_id:
        raise ValueError("Invalid or expired password reset token.")

    await lock_account(db, teacher.id)
    # Spent in one conditional UPDATE, so a link sets exactly one password.
    spent = await db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.id == token_record.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=datetime.now(UTC))
    )
    if rowcount(spent) != 1:
        raise ValueError("Invalid or expired password reset token.")
    await apply_new_password(db, teacher, new_password, request)

    return teacher
