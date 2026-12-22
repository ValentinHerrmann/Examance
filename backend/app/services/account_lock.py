"""The row lock that puts changes to one account's sessions and factors in order."""
from __future__ import annotations

import uuid

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.teacher import Teacher


def account_lock(teacher_id: uuid.UUID) -> Select[uuid.UUID]:
    """Row lock on the account that leaves inserts referencing it free (FOR NO KEY UPDATE)."""
    return select(Teacher.id).where(Teacher.id == teacher_id).with_for_update(key_share=True)


async def lock_account(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Held until the commit. Always taken before the account's session and factor rows, so two requests cannot wait for each other."""
    await db.execute(account_lock(teacher_id))
