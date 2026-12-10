"""Team sign-up links (issue #434): link, claim, code and submission tables, the `allow_student_signup` switch, two audit actions

Revision ID: 0090_team_signups
Revises: 0089_sheet_result_shares
Create Date: 2026-12-10
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0090_team_signups"
down_revision = "0089_sheet_result_shares"
branch_labels = None
depends_on = None

_SWITCH_TABLES = ("teachers", "allowed_email_domains")
_SWITCH = "allow_student_signup"
_ACTIONS = ("TEAM_SIGNUP_OPENED", "TEAM_SIGNUP_CLOSED")


def _child(name: str, *columns: sa.Column, pk: list[str]) -> None:
    op.create_table(
        name,
        sa.Column("link_id", sa.Uuid(), nullable=False),
        *columns,
        sa.ForeignKeyConstraint(["link_id"], ["team_signup_links.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint(*pk),
    )


def upgrade() -> None:
    op.create_table(
        "team_signup_links",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("course_id", sa.Uuid(), nullable=False),
        sa.Column("scope_key", sa.String(length=64), nullable=False),
        sa.Column("lookup_hash", sa.String(length=64), nullable=False),
        sa.Column("wrapped_key", sa.LargeBinary(), nullable=False),
        sa.Column("header_iv", sa.LargeBinary(length=12), nullable=False),
        sa.Column("header_ct", sa.LargeBinary(), nullable=False),
        sa.Column("min_size", sa.Integer(), nullable=False),
        sa.Column("max_size", sa.Integer(), nullable=False),
        sa.Column("codes_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("lookup_hash"),
        sa.UniqueConstraint("course_id", "scope_key", name="uq_team_signup_links_use"),
    )
    op.create_index("ix_team_signup_links_teacher_id", "team_signup_links", ["teacher_id"])
    op.create_index("ix_team_signup_links_course_id", "team_signup_links", ["course_id"])
    op.create_index("ix_team_signup_links_expires_at", "team_signup_links", ["expires_at"])
    _child(
        "team_signup_claims",
        sa.Column("handle", sa.String(length=64), nullable=False),
        pk=["link_id", "handle"],
    )
    _child(
        "team_signup_codes",
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        pk=["link_id", "code_hash"],
    )
    op.create_table(
        "team_signup_submissions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("link_id", sa.Uuid(), nullable=False),
        sa.Column("iv", sa.LargeBinary(length=12), nullable=False),
        sa.Column("ciphertext", sa.LargeBinary(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(["link_id"], ["team_signup_links.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_team_signup_submissions_link_id", "team_signup_submissions", ["link_id"]
    )
    for table in _SWITCH_TABLES:
        op.add_column(
            table, sa.Column(_SWITCH, sa.Boolean(), nullable=False, server_default=sa.true())
        )
    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        for action in _ACTIONS:
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{action}'")


def downgrade() -> None:
    # Enum values stay (Postgres cannot drop them).
    for table in reversed(_SWITCH_TABLES):
        op.drop_column(table, _SWITCH)
    op.drop_index("ix_team_signup_submissions_link_id", table_name="team_signup_submissions")
    op.drop_table("team_signup_submissions")
    op.drop_table("team_signup_codes")
    op.drop_table("team_signup_claims")
    op.drop_index("ix_team_signup_links_expires_at", table_name="team_signup_links")
    op.drop_index("ix_team_signup_links_course_id", table_name="team_signup_links")
    op.drop_index("ix_team_signup_links_teacher_id", table_name="team_signup_links")
    op.drop_table("team_signup_links")
