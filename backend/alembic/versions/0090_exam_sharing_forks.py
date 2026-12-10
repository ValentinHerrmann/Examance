"""Exam sharing and fork networks (issue #251): exam share state and provenance, network roots for every shared kind, share_new_exams, audit actions

Revision ID: 0090_exam_sharing_forks
Revises: 0089_sheet_result_shares
Create Date: 2026-12-10
"""
from __future__ import annotations

import uuid

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0090_exam_sharing_forks"
down_revision = "0089_sheet_result_shares"
branch_labels = None
depends_on = None

_ACTIONS = (
    "EXAM_SHARED",
    "EXAM_UNSHARED",
    "EXAM_COPIED",
    "EXAM_RESYNCED",
    "EXAM_UNLINKED",
    "EXAM_SHARE_DEFAULT_CHANGED",
)


def _roots(parents: dict[uuid.UUID, uuid.UUID | None]) -> dict[uuid.UUID, uuid.UUID]:
    """Per row with a parent, the furthest reachable ancestor; a cut chain ends at the missing id."""
    out: dict[uuid.UUID, uuid.UUID] = {}
    for row, parent in parents.items():
        if parent is None:
            continue
        seen = {row}
        node = parent
        while node in parents and parents[node] is not None and node not in seen:
            seen.add(node)
            node = parents[node]  # type: ignore[assignment]
        out[row] = node
    return out


def _backfill(table: str, parent_col: str, root_col: str) -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text(f"SELECT id, {parent_col} FROM {table}")).all()  # noqa: S608
    parents = {uuid.UUID(str(r[0])): uuid.UUID(str(r[1])) if r[1] else None for r in rows}
    for row, root in _roots(parents).items():
        bind.execute(
            sa.text(f"UPDATE {table} SET {root_col} = :root WHERE id = :id"),  # noqa: S608
            {"root": root, "id": row},
        )


def upgrade() -> None:
    op.add_column(
        "exams",
        sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("exams", sa.Column("shared_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("exams", sa.Column("share_asked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("exams", sa.Column("copied_from_exam_id", sa.Uuid(), nullable=True))
    op.add_column("exams", sa.Column("synced_fingerprint", sa.String(64), nullable=True))
    op.add_column("exams", sa.Column("network_root_id", sa.Uuid(), nullable=True))
    op.create_index(
        "ix_exams_shared",
        "exams",
        ["is_public"],
        postgresql_where=sa.text("is_public"),
        sqlite_where=sa.text("is_public"),
    )
    op.create_index("ix_exams_copied_from_exam_id", "exams", ["copied_from_exam_id"])
    op.add_column("exercise_groups", sa.Column("network_root_group_id", sa.Uuid(), nullable=True))
    op.add_column("criterion_sheets", sa.Column("network_root_id", sa.Uuid(), nullable=True))
    op.add_column("teachers", sa.Column("share_new_exams", sa.Boolean(), nullable=True))
    _backfill("exercise_groups", "source_group_id", "network_root_group_id")
    _backfill("criterion_sheets", "copied_from_id", "network_root_id")

    if op.get_bind().dialect.name != "postgresql":
        return
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block.
    with op.get_context().autocommit_block():
        for action in _ACTIONS:
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{action}'")


def downgrade() -> None:
    op.drop_column("teachers", "share_new_exams")
    op.drop_column("criterion_sheets", "network_root_id")
    op.drop_column("exercise_groups", "network_root_group_id")
    op.drop_index("ix_exams_copied_from_exam_id", table_name="exams")
    op.drop_index("ix_exams_shared", table_name="exams")
    for column in (
        "network_root_id",
        "synced_fingerprint",
        "copied_from_exam_id",
        "share_asked_at",
        "shared_at",
        "is_public",
    ):
        op.drop_column("exams", column)
    # Postgres cannot drop enum members; the added audit actions stay, inert.
