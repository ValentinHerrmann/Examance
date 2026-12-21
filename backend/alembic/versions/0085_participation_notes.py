"""Participation notes (issue #389): participation_notes

Revision ID: 0085_participation_notes
Revises: 0084_criterion_sheet_audit
Create Date: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op
from app.migration_helpers import strip_trash

# revision identifiers, used by Alembic.
revision = "0085_participation_notes"
down_revision = "0084_criterion_sheet_audit"
branch_labels = None
depends_on = None


def _stamp(name: str) -> sa.Column[sa.DateTime]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "participation_notes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("course_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("payload_ciphertext", sa.LargeBinary(), nullable=False),
        sa.Column("payload_iv", sa.LargeBinary(length=12), nullable=False),
        sa.Column("key_id", sa.LargeBinary(length=16), nullable=False),
        _stamp("created_at"),
        _stamp("updated_at"),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["student_id"], ["roster_students.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("teacher_id", "course_id", "student_id"):
        op.create_index(f"ix_participation_notes_{column}", "participation_notes", [column])


def downgrade() -> None:
    # Notes have no trash kind but ride in course and student entries; they must not outlive their table.
    strip_trash(("participation_notes",))
    for column in ("student_id", "course_id", "teacher_id"):
        op.drop_index(f"ix_participation_notes_{column}", table_name="participation_notes")
    op.drop_table("participation_notes")
