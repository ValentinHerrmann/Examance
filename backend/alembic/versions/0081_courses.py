"""Courses and persistent students (issue #374): courses, roster_students, course_enrolments, exams.course_id, teachers.roster_reminder_months

Revision ID: 0081_courses
Revises: 0080_agent_tokens
Create Date: 2026-12-02
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0081_courses"
down_revision = "0080_agent_tokens"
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
        "courses",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=100), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("details_ciphertext", sa.LargeBinary(), nullable=True),
        sa.Column("details_iv", sa.LargeBinary(length=12), nullable=True),
        sa.Column("details_key_id", sa.LargeBinary(length=16), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        _updated(),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_courses_teacher_id", "courses", ["teacher_id"])
    op.create_table(
        "roster_students",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        *_sealed(),
        _updated(),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_roster_students_teacher_id", "roster_students", ["teacher_id"])
    op.create_table(
        "course_enrolments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("course_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        *_sealed(),
        _updated(),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["student_id"], ["roster_students.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("course_id", "student_id", name="uq_course_enrolments_pair"),
    )
    for column in ("teacher_id", "course_id", "student_id"):
        op.create_index(f"ix_course_enrolments_{column}", "course_enrolments", [column])
    with op.batch_alter_table("exams") as batch:
        batch.add_column(sa.Column("course_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key(
            "fk_exams_course_id", "courses", ["course_id"], ["id"], ondelete="SET NULL"
        )
        batch.create_index("ix_exams_course_id", ["course_id"])
    op.add_column("teachers", sa.Column("roster_reminder_months", sa.Integer(), nullable=True))


def downgrade() -> None:
    # Trash entries of courses and their students would outlive their tables.
    trash = sa.table("trash_items", sa.column("kind", sa.String()))
    op.execute(trash.delete().where(trash.c.kind.in_(("course", "roster_student", "enrolment"))))
    op.drop_column("teachers", "roster_reminder_months")
    with op.batch_alter_table("exams") as batch:
        batch.drop_index("ix_exams_course_id")
        batch.drop_constraint("fk_exams_course_id", type_="foreignkey")
        batch.drop_column("course_id")
    for column in ("student_id", "course_id", "teacher_id"):
        op.drop_index(f"ix_course_enrolments_{column}", table_name="course_enrolments")
    op.drop_table("course_enrolments")
    op.drop_index("ix_roster_students_teacher_id", table_name="roster_students")
    op.drop_table("roster_students")
    op.drop_index("ix_courses_teacher_id", table_name="courses")
    op.drop_table("courses")
