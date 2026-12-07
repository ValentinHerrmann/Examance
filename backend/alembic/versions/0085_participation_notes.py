"""Participation notes (issue #389): participation_notes

Revision ID: 0085_participation_notes
Revises: 0084_criterion_sheet_audit
Create Date: 2026-12-06
"""
from __future__ import annotations

import json
import zlib
from typing import Any

import sqlalchemy as sa

from alembic import op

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


def _without_tables(
    payload: bytes, label: dict[str, Any], tables: tuple[str, ...]
) -> tuple[bytes, dict[str, Any]] | None:
    """A trash payload and label without *tables*' rows, or None when it holds none of them (pure, tested)."""
    doc = json.loads(zlib.decompress(payload))
    rows = doc.get("rows", {})
    if not any(name in rows for name in tables):
        return None
    for name in tables:
        rows.pop(name, None)
    counts = {k: v for k, v in (label.get("counts") or {}).items() if k not in tables}
    return zlib.compress(json.dumps(doc, separators=(",", ":")).encode()), {**label, "counts": counts}


def _strip_trash(tables: tuple[str, ...]) -> None:
    """Drop *tables*' rows from the course and student trash entries that carry them, so no entry outlives its table."""
    conn = op.get_bind()
    trash = sa.table(
        "trash_items",
        sa.column("id", sa.Uuid()),
        sa.column("kind", sa.String()),
        sa.column("label", sa.JSON()),
        sa.column("payload", sa.LargeBinary()),
    )
    found = conn.execute(
        sa.select(trash.c.id, trash.c.label, trash.c.payload).where(
            trash.c.kind.in_(("course", "roster_student"))
        )
    ).all()
    for row_id, label, payload in found:
        stripped = _without_tables(payload, label or {}, tables)
        if stripped is not None:
            conn.execute(
                trash.update()
                .where(trash.c.id == row_id)
                .values(payload=stripped[0], label=stripped[1])
            )


def downgrade() -> None:
    # Notes have no trash kind but ride in course and student entries; they must not outlive their table.
    _strip_trash(("participation_notes",))
    for column in ("student_id", "course_id", "teacher_id"):
        op.drop_index(f"ix_participation_notes_{column}", table_name="participation_notes")
    op.drop_table("participation_notes")
