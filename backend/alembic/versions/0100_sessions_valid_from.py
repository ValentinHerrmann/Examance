"""Accounts remember since when their sessions count; audit action for a blocked password

A password change was the only event with a date the server compared sessions with. The new
column takes over that comparison for every event that ends access, so it starts with the
password dates: sessions ended by an earlier password change stay ended.

Downgrade drops the column; the version before it compares with password_changed_at again. The
enum value stays, because PostgreSQL cannot remove one.

Revision ID: 0100_sessions_valid_from
Revises: 0099_default_logo_rows
Create Date: 2026-12-22
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0100_sessions_valid_from"
down_revision = "0099_default_logo_rows"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "teachers", sa.Column("sessions_valid_from", sa.DateTime(timezone=True), nullable=True)
    )
    op.execute("UPDATE teachers SET sessions_valid_from = password_changed_at")

    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'PASSWORD_BLOCKED'")


def downgrade() -> None:
    op.drop_column("teachers", "sessions_valid_from")
