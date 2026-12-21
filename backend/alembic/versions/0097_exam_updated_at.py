"""An exam's last change, for compare-and-set on PATCH /exams/{id} (#465)

Revision ID: 0097_exam_updated_at
Revises: 0096_latex_titles
Create Date: 2026-12-21
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0097_exam_updated_at"
down_revision = "0096_latex_titles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "exams",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("exams", "updated_at")
