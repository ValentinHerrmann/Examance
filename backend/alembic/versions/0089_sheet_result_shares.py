"""Result shares and delivery statuses for criterion-sheet uses of a course (#427)

Revision ID: 0089_sheet_result_shares
Revises: 0088_room_layouts
Create Date: 2026-12-09
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0089_sheet_result_shares"
down_revision = "0088_room_layouts"
branch_labels = None
depends_on = None

_TABLES = (
    ("result_shares", "uq_result_shares_sheet_student", ["course_id", "scope_key", "student_key"]),
    (
        "result_deliveries",
        "uq_result_deliveries_sheet_student",
        ["course_id", "scope_key", "student_key", "channel"],
    ),
)


def upgrade() -> None:
    for table, unique, columns in _TABLES:
        op.add_column(table, sa.Column("course_id", sa.Uuid(), nullable=True))
        op.add_column(table, sa.Column("scope_key", sa.String(length=64), nullable=True))
        op.create_foreign_key(
            f"fk_{table}_course_id", table, "courses", ["course_id"], ["id"], ondelete="CASCADE"
        )
        op.create_index(f"ix_{table}_course_id", table, ["course_id"])
        op.create_unique_constraint(unique, table, columns)
        op.alter_column(table, "exam_id", nullable=True)
        op.create_check_constraint(
            f"ck_{table}_owner", table, "(exam_id IS NULL) <> (course_id IS NULL)"
        )


def downgrade() -> None:
    # Sheet shares have no exam; they cannot survive the old schema.
    for table, unique, _ in reversed(_TABLES):
        op.execute(f"DELETE FROM {table} WHERE exam_id IS NULL")  # noqa: S608 - fixed table names
        op.drop_constraint(f"ck_{table}_owner", table, type_="check")
        op.alter_column(table, "exam_id", nullable=False)
        op.drop_constraint(unique, table, type_="unique")
        op.drop_index(f"ix_{table}_course_id", table_name=table)
        op.drop_constraint(f"fk_{table}_course_id", table, type_="foreignkey")
        op.drop_column(table, "scope_key")
        op.drop_column(table, "course_id")
