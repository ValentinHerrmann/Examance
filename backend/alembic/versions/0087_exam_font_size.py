"""Base font size per exam (issue #402)

Revision ID: 0087_exam_font_size
Revises: 0086_submission_tilted_pages
Create Date: 2026-12-07
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0087_exam_font_size"
down_revision = "0086_submission_tilted_pages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("font_size", sa.Integer(), nullable=False, server_default="10"))


def downgrade() -> None:
    op.drop_column("exams", "font_size")
