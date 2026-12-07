"""Criterion sheets (issue #387): criterion_sheets

Revision ID: 0083_criterion_sheets
Revises: 0082_gradebook
Create Date: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0083_criterion_sheets"
down_revision = "0082_gradebook"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "criterion_sheets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("is_public", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("copied_from_id", sa.Uuid(), nullable=True),
        sa.Column("synced_fingerprint", sa.String(length=64), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_criterion_sheets_teacher_id", "criterion_sheets", ["teacher_id"])


def downgrade() -> None:
    # A trashed sheet would outlive its table.
    trash = sa.table("trash_items", sa.column("kind", sa.String()))
    op.execute(trash.delete().where(trash.c.kind == "criterion_sheet"))
    op.drop_index("ix_criterion_sheets_teacher_id", table_name="criterion_sheets")
    op.drop_table("criterion_sheets")
