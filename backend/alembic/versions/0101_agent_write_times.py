"""Scores, grades and annotation layers store when an agent token last wrote them

Existing rows stay null (no agent write recorded). Downgrade drops the columns.

Revision ID: 0101_agent_write_times
Revises: 0100_sessions_valid_from
Create Date: 2026-12-23
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0101_agent_write_times"
down_revision = "0100_sessions_valid_from"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("exercise_scores", "agent_token_at"),
    ("grade_entries", "agent_token_at"),
    ("scan_submissions", "annotation_agent_at"),
)


def upgrade() -> None:
    for table, column in _COLUMNS:
        op.add_column(table, sa.Column(column, sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for table, column in reversed(_COLUMNS):
        op.drop_column(table, column)
