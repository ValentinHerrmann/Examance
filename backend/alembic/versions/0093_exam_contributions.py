"""Exam proposals (issue #251): exam_contributions, exam parts on exercise_contributions, audit actions

Revision ID: 0093_exam_contributions
Revises: 0092_exam_sharing_forks
Create Date: 2026-12-11
"""
from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision = "0093_exam_contributions"
down_revision = "0092_exam_sharing_forks"
branch_labels = None
depends_on = None

_ACTIONS = (
    "EXAM_CONTRIBUTION_SUBMITTED",
    "EXAM_CONTRIBUTION_ACCEPTED",
    "EXAM_CONTRIBUTION_REJECTED",
    "EXAM_CONTRIBUTION_WITHDRAWN",
)


def _status() -> sa.types.TypeEngine[str]:
    if op.get_bind().dialect.name == "postgresql":
        return postgresql.ENUM(name="contribution_status", create_type=False)
    return sa.Enum("pending", "accepted", "rejected", "withdrawn", name="contribution_status")


def upgrade() -> None:
    op.create_table(
        "exam_contributions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("contributor_id", sa.Uuid(), nullable=False),
        sa.Column("source_exam_id", sa.Uuid(), nullable=False),
        sa.Column("from_exam_id", sa.Uuid(), nullable=True),
        sa.Column("base_fingerprint", sa.String(length=64), nullable=True),
        sa.Column("message", sa.String(length=1000), nullable=True),
        sa.Column("header", sa.JSON(), nullable=True),
        sa.Column("structure", sa.JSON(), nullable=True),
        sa.Column("logo_mode", sa.String(length=10), nullable=True),
        sa.Column("logo_mime_type", sa.String(length=100), nullable=True),
        sa.Column("logo_byte_size", sa.Integer(), nullable=True),
        sa.Column("logo_content", sa.LargeBinary(), nullable=True),
        sa.Column("status", _status(), nullable=False, server_default="pending"),
        sa.Column("decision_note", sa.String(length=1000), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("result_exam_id", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(["owner_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["contributor_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_exam_id"], ["exams.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("owner_id", "contributor_id", "source_exam_id", "status"):
        op.create_index(f"ix_exam_contributions_{column}", "exam_contributions", [column])

    with op.batch_alter_table("exercise_contributions") as batch:
        batch.alter_column("source_group_id", existing_type=sa.Uuid(), nullable=True)
        batch.add_column(sa.Column("exam_contribution_id", sa.Uuid(), nullable=True))
        batch.add_column(sa.Column("name", sa.String(length=255), nullable=True))
        batch.create_foreign_key(
            "fk_exercise_contributions_exam_contribution_id",
            "exam_contributions",
            ["exam_contribution_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index(
            "ix_exercise_contributions_exam_contribution_id", ["exam_contribution_id"]
        )

    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE contribution_kind ADD VALUE IF NOT EXISTS 'group'")
        for action in _ACTIONS:
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{action}'")


def downgrade() -> None:
    # Exercise parts of exam proposals go with them; a standalone proposal always had a group.
    op.execute("DELETE FROM exercise_contributions WHERE exam_contribution_id IS NOT NULL")
    op.execute("DELETE FROM exercise_contributions WHERE source_group_id IS NULL")
    with op.batch_alter_table("exercise_contributions") as batch:
        batch.drop_index("ix_exercise_contributions_exam_contribution_id")
        batch.drop_constraint("fk_exercise_contributions_exam_contribution_id", type_="foreignkey")
        batch.drop_column("name")
        batch.drop_column("exam_contribution_id")
        batch.alter_column("source_group_id", existing_type=sa.Uuid(), nullable=False)
    for column in ("status", "source_exam_id", "contributor_id", "owner_id"):
        op.drop_index(f"ix_exam_contributions_{column}", table_name="exam_contributions")
    op.drop_table("exam_contributions")
    # Postgres cannot drop enum members; 'group' and the audit actions stay, inert.
