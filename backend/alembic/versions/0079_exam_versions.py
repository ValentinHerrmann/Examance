"""Exam versions: A/B groups and retakes inside one exam (issues #339, #348)

Revision ID: 0079_exam_versions
Revises: 0078_preview_drawn_pages
Create Date: 2026-11-29
"""
from __future__ import annotations

import uuid

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0079_exam_versions"
down_revision = "0078_preview_drawn_pages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "exam_versions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("exam_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("label", sa.String(length=4), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("datum", sa.String(length=100), nullable=True),
        sa.Column("page_breaks", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["exam_id"], ["exams.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("exam_id", "label", name="uq_exam_versions_label"),
        sa.CheckConstraint("kind IN ('group', 'retake')", name="ck_exam_versions_kind"),
    )
    op.create_index("ix_exam_versions_exam_id", "exam_versions", ["exam_id"])

    # Every exam gets version A, which takes over the exam's page breaks.
    conn = op.get_bind()
    exams = conn.execute(sa.text("SELECT id, page_breaks FROM exams")).all()
    versions = sa.table(
        "exam_versions",
        sa.column("id", sa.Uuid()),
        sa.column("exam_id", sa.Uuid()),
        sa.column("kind", sa.String()),
        sa.column("label", sa.String()),
        sa.column("order_index", sa.Integer()),
        sa.column("page_breaks", sa.JSON()),
    )
    if exams:
        op.bulk_insert(
            versions,
            [
                {
                    "id": uuid.uuid4(),
                    "exam_id": exam_id,
                    "kind": "group",
                    "label": "A",
                    "order_index": 0,
                    "page_breaks": page_breaks,
                }
                for exam_id, page_breaks in exams
            ],
        )
    op.drop_column("exams", "page_breaks")

    op.add_column("exam_exercises", sa.Column("version_id", sa.Uuid(), nullable=True))
    op.execute(
        "UPDATE exam_exercises SET version_id = (SELECT v.id FROM exam_versions v"
        " WHERE v.exam_id = exam_exercises.exam_id AND v.label = 'A')"
    )
    op.alter_column("exam_exercises", "version_id", nullable=False)
    op.create_foreign_key(
        "fk_exam_exercises_version_id", "exam_exercises", "exam_versions",
        ["version_id"], ["id"], ondelete="CASCADE",
    )
    op.drop_constraint("exam_exercises_pkey", "exam_exercises", type_="primary")
    op.create_primary_key("exam_exercises_pkey", "exam_exercises", ["version_id", "exercise_id"])
    # The old key led with exam_id; per-exam reads now need their own index.
    op.create_index("ix_exam_exercises_exam_id", "exam_exercises", ["exam_id"])

    op.add_column("exam_mc_groups", sa.Column("version_id", sa.Uuid(), nullable=True))
    op.execute(
        "UPDATE exam_mc_groups SET version_id = (SELECT v.id FROM exam_versions v"
        " WHERE v.exam_id = exam_mc_groups.exam_id AND v.label = 'A')"
    )
    op.alter_column("exam_mc_groups", "version_id", nullable=False)
    op.create_foreign_key(
        "fk_exam_mc_groups_version_id", "exam_mc_groups", "exam_versions",
        ["version_id"], ["id"], ondelete="CASCADE",
    )
    op.create_index("ix_exam_mc_groups_version_id", "exam_mc_groups", ["version_id"])

    op.add_column("scan_submissions", sa.Column("version_id", sa.Uuid(), nullable=True))
    op.execute(
        "UPDATE scan_submissions SET version_id = (SELECT v.id FROM exam_versions v"
        " WHERE v.exam_id = scan_submissions.exam_id AND v.label = 'A')"
    )
    op.create_foreign_key(
        "fk_scan_submissions_version_id", "scan_submissions", "exam_versions",
        ["version_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_scan_submissions_version_id", "scan_submissions", ["version_id"])


def downgrade() -> None:
    op.drop_index("ix_scan_submissions_version_id", table_name="scan_submissions")
    op.drop_constraint("fk_scan_submissions_version_id", "scan_submissions", type_="foreignkey")
    op.drop_column("scan_submissions", "version_id")
    # Only version A survives; scans of other versions keep their exam but lose the version link.
    op.execute(
        "DELETE FROM exam_mc_groups"
        " WHERE version_id IN (SELECT id FROM exam_versions WHERE label <> 'A')"
    )
    op.drop_index("ix_exam_mc_groups_version_id", table_name="exam_mc_groups")
    op.drop_constraint("fk_exam_mc_groups_version_id", "exam_mc_groups", type_="foreignkey")
    op.drop_column("exam_mc_groups", "version_id")
    # Only version A survives a downgrade: other versions' links would collide on the old key.
    op.execute(
        "DELETE FROM exam_exercises e USING exam_versions v WHERE v.id = e.version_id AND v.label <> 'A'"
    )
    op.drop_index("ix_exam_exercises_exam_id", table_name="exam_exercises")
    op.drop_constraint("exam_exercises_pkey", "exam_exercises", type_="primary")
    op.create_primary_key("exam_exercises_pkey", "exam_exercises", ["exam_id", "exercise_id"])
    op.drop_constraint("fk_exam_exercises_version_id", "exam_exercises", type_="foreignkey")
    op.drop_column("exam_exercises", "version_id")
    op.add_column("exams", sa.Column("page_breaks", sa.JSON(), nullable=True))
    op.execute(
        "UPDATE exams SET page_breaks = v.page_breaks FROM exam_versions v WHERE v.exam_id = exams.id AND v.label = 'A'"
    )
    op.drop_index("ix_exam_versions_exam_id", table_name="exam_versions")
    op.drop_table("exam_versions")
