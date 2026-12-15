"""Regression (#482): fork lookups and retention sweeps have indexes; the maintenance window stays a singleton."""
from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import Base
from app.models.maintenance_window import MaintenanceWindow


@pytest.mark.parametrize(
    ("table", "column"),
    [
        ("exercises", "copied_from_exercise_id"),
        ("criterion_sheets", "copied_from_id"),
        ("audit_logs", "created_at"),
        ("refresh_tokens", "expires_at"),
        ("password_reset_tokens", "expires_at"),
        ("registration_requests", "expires_at"),
        ("exercise_contributions", "created_at"),
        ("exercise_contributions", "decided_at"),
    ],
)
def test_column_is_indexed(table: str, column: str) -> None:
    indexes = Base.metadata.tables[table].indexes
    assert any([c.name for c in index.columns] == [column] for index in indexes)


def test_shared_criterion_sheets_have_a_partial_index() -> None:
    names = {index.name for index in Base.metadata.tables["criterion_sheets"].indexes}
    assert "ix_criterion_sheets_shared" in names


async def test_maintenance_window_rejects_a_second_row(db: AsyncSession) -> None:
    now = datetime.now(UTC)
    db.add(
        MaintenanceWindow(
            id=2,
            revision=1,
            kind="manual",
            downtime_class="short",
            first_warning_at=now,
            second_warning_at=now,
            starts_at=now,
        )
    )
    with pytest.raises(IntegrityError):
        await db.flush()
