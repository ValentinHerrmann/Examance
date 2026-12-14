"""Notice mails without extra state (registrations, layout reports, proposals): the quiet-period throttle and the admin recipients."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.models.teacher import Teacher

# A quiet period between notices: a burst of new rows produces one mail.
QUIET_MINUTES = 15


async def announced_recently(
    db: AsyncSession, created_at: InstrumentedAttribute[datetime], *others: ColumnElement[bool]
) -> bool:
    """Whether another row matching *others* arrived during the quiet period; its notice already covers the new one."""
    since = datetime.now(UTC) - timedelta(minutes=QUIET_MINUTES)
    recent = await db.scalar(
        select(func.count()).select_from(created_at.class_).where(*others, created_at >= since)
    )
    return bool(recent)


async def admin_addresses(db: AsyncSession) -> list[str]:
    """E-mail addresses of every approved admin."""
    return list(
        await db.scalars(
            select(Teacher.email).where(Teacher.role == "admin", Teacher.approved_at.isnot(None))
        )
    )
