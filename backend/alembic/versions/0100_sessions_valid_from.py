"""Accounts store since when their sessions count, and the hash of a blocked password

Starts from the password date, so existing sessions stay valid.

Downgrade drops both columns and the audit rows with the new action, which the version before
it cannot read. The enum value stays, because PostgreSQL cannot remove one.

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
    # First on purpose: the block commits the run so far, so a break after it re-runs this migration from its start.
    if op.get_bind().dialect.name == "postgresql":
        with op.get_context().autocommit_block():
            op.execute("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'PASSWORD_BLOCKED'")
    op.add_column(
        "teachers", sa.Column("sessions_valid_from", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "teachers", sa.Column("blocked_password_hash", sa.String(255), nullable=True)
    )
    op.execute("UPDATE teachers SET sessions_valid_from = password_changed_at")


def downgrade() -> None:
    op.execute("DELETE FROM audit_logs WHERE action = 'PASSWORD_BLOCKED'")
    op.drop_column("teachers", "blocked_password_hash")
    op.drop_column("teachers", "sessions_valid_from")
