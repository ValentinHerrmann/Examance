"""Agent tokens for the local MCP bridge (issue #361): token table, two admin switches, the `agent` key envelope kind

Revision ID: 0079_agent_tokens
Revises: 0078_preview_drawn_pages
Create Date: 2026-11-29
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0079_agent_tokens"
down_revision = "0078_preview_drawn_pages"
branch_labels = None
depends_on = None

_SWITCH_TABLES = ("teachers", "allowed_email_domains")
_SWITCHES = ("allow_agent_access", "allow_agent_student_data")
_ACTIONS = ("AGENT_TOKEN_CREATED", "AGENT_TOKEN_REVOKED")


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    op.create_table(
        "agent_tokens",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("teacher_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("secret_hash", sa.String(length=64), nullable=False),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("has_key_envelope", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_bridge_version", sa.String(length=32), nullable=True),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_agent_tokens_teacher_id", "agent_tokens", ["teacher_id"])
    # Off by default, unlike the older switches: an admin decides per account or domain.
    for table in _SWITCH_TABLES:
        for column in _SWITCHES:
            if not _has_column(table, column):
                op.add_column(
                    table,
                    sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.false()),
                )
    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE key_envelope_kind ADD VALUE IF NOT EXISTS 'agent'")
        for action in _ACTIONS:
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{action}'")


def downgrade() -> None:
    # Enum values stay (Postgres cannot drop them); agent wraps go, or the old code would list them.
    op.execute("DELETE FROM key_envelopes WHERE kind = 'agent'")
    for table in reversed(_SWITCH_TABLES):
        for column in reversed(_SWITCHES):
            op.drop_column(table, column)
    op.drop_index("ix_agent_tokens_teacher_id", table_name="agent_tokens")
    op.drop_table("agent_tokens")
