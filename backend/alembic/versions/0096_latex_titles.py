"""Opt-in LaTeX for printed titles and header fields of an exam and an exercise title (#470)

Revision ID: 0096_latex_titles
Revises: 0095_query_indexes
Create Date: 2026-12-15
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0096_latex_titles"
down_revision = "0095_query_indexes"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("exams", "latex_titles"),
    ("exercises", "latex_title"),
    ("exercise_contributions", "latex_title"),
)


def upgrade() -> None:
    for table, column in _COLUMNS:
        op.add_column(
            table,
            sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.false()),
        )


def downgrade() -> None:
    for table, column in reversed(_COLUMNS):
        op.drop_column(table, column)
