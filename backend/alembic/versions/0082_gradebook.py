"""Gradebook (issue #375): grade_items, grade_entries

Revision ID: 0082_gradebook
Revises: 0081_courses
Create Date: 2026-12-05
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op
from app.migration_helpers import strip_trash

# revision identifiers, used by Alembic.
revision = "0082_gradebook"
down_revision = "0081_courses"
branch_labels = None
depends_on = None


def _sealed() -> list[sa.Column[bytes]]:
    return [
        sa.Column("payload_ciphertext", sa.LargeBinary(), nullable=False),
        sa.Column("payload_iv", sa.LargeBinary(length=12), nullable=False),
        sa.Column("key_id", sa.LargeBinary(length=16), nullable=False),
    ]


def _updated() -> sa.Column[sa.DateTime]:
    return sa.Column(
        "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
    )


def upgrade() -> None:
    op.create_table(
        "grade_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("course_id", sa.Uuid(), nullable=False),
        *_sealed(),
        _updated(),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("teacher_id", "course_id"):
        op.create_index(f"ix_grade_items_{column}", "grade_items", [column])
    op.create_table(
        "grade_entries",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        *_sealed(),
        _updated(),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["item_id"], ["grade_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["student_id"], ["roster_students.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("item_id", "student_id", name="uq_grade_entries_pair"),
    )
    for column in ("teacher_id", "item_id", "student_id"):
        op.create_index(f"ix_grade_entries_{column}", "grade_entries", [column])


def downgrade() -> None:
    # Trash entries of the gradebook would outlive its tables: erase them, and the grades inside course and student entries.
    trash = sa.table("trash_items", sa.column("kind", sa.String()))
    op.execute(trash.delete().where(trash.c.kind.in_(("grade_item", "grade_entry"))))
    strip_trash(("grade_items", "grade_entries"))
    for column in ("student_id", "item_id", "teacher_id"):
        op.drop_index(f"ix_grade_entries_{column}", table_name="grade_entries")
    op.drop_table("grade_entries")
    for column in ("course_id", "teacher_id"):
        op.drop_index(f"ix_grade_items_{column}", table_name="grade_items")
    op.drop_table("grade_items")
