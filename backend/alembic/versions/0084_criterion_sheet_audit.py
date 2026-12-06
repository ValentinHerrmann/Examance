"""Audit actions for criterion sheet sharing (issue #387); missing from 0083, so Postgres refused the writes

Revision ID: 0084_criterion_sheet_audit
Revises: 0083_criterion_sheets
Create Date: 2026-12-06
"""
from __future__ import annotations

from alembic import op

# revision identifiers, used by Alembic.
revision = "0084_criterion_sheet_audit"
down_revision = "0083_criterion_sheets"
branch_labels = None
depends_on = None

_ACTIONS = ("CRITERION_SHEET_SHARED", "CRITERION_SHEET_UNSHARED", "CRITERION_SHEET_COPIED")


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        for action in _ACTIONS:
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{action}'")


def downgrade() -> None:
    # Postgres cannot drop an enum value; the unused values are harmless.
    pass
