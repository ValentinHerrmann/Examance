"""The row lock that puts changes to one account's sessions and factors in order."""
from __future__ import annotations

import uuid

from fastapi import status
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.teacher import Teacher
from app.services.jwt import session_mark


def account_lock(teacher_id: uuid.UUID) -> Select[uuid.UUID]:
    """Row lock on the account that leaves inserts referencing it free (FOR NO KEY UPDATE)."""
    return select(Teacher.id).where(Teacher.id == teacher_id).with_for_update(key_share=True)


async def lock_account(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Held until the commit. Always taken before the account's session and factor rows, so two requests cannot wait for each other."""
    await db.execute(account_lock(teacher_id))


async def lock_current(db: AsyncSession, teacher: Teacher) -> None:
    """`lock_account` for a request that acts for *teacher* as loaded at its start: 401 when the account's access was ended since, so nothing checked before that takes effect after it."""
    await lock_account(db, teacher.id)
    current = await db.scalar(select(Teacher.sessions_valid_from).where(Teacher.id == teacher.id))
    if session_mark(current) != session_mark(teacher.sessions_valid_from):
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "This sign-in has ended. Start again.",
            "ERR_STEP_EXPIRED",
        )
