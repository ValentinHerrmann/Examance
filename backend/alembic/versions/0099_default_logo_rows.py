"""Drop account logo rows that hold the bundled default logo (#481)

0026 copied the default logo file into every account as a custom logo and 0027 removed those
copies again, but both read the file from disk and skipped the step when it was missing, so a
database migrated without the file kept the copies. This removes them by the file's SHA-256,
the same on every server. The default logo is the only version that file ever had in git.

Downgrade is a no-op and loses nothing: since 0027 an account without a row prints the default
logo, which is exactly what the removed rows held.

Revision ID: 0099_default_logo_rows
Revises: 0098_exam_proposal_target_gone
Create Date: 2026-12-21
"""
from __future__ import annotations

import hashlib

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0099_default_logo_rows"
down_revision = "0098_exam_proposal_target_gone"
branch_labels = None
depends_on = None

# SHA-256 and size of backend/latex-assets/img/logo_mtg.pdf; tests/test_migration_downgrades.py checks it against the file.
DEFAULT_LOGO_SHA256 = "c98789f0a2e0d15ca8d0fc324486ceaaa52744d6f13942151f9f6e8f0a9b2433"
DEFAULT_LOGO_SIZE = 5936


def default_logo_copies(rows: list[tuple[object, bytes | None]]) -> list[object]:
    """The ids of *rows* (id, content) whose content is the default logo (pure, tested)."""
    return [
        row_id
        for row_id, content in rows
        if content is not None and hashlib.sha256(content).hexdigest() == DEFAULT_LOGO_SHA256
    ]


def upgrade() -> None:
    conn = op.get_bind()
    logos = sa.table(
        "teacher_logos",
        sa.column("teacher_id", sa.Uuid()),
        sa.column("mode", sa.String()),
        sa.column("byte_size", sa.Integer()),
        sa.column("content", sa.LargeBinary()),
    )
    # Only rows of the right size are read, so no other account's logo is loaded.
    rows = conn.execute(
        sa.select(logos.c.teacher_id, logos.c.content).where(
            logos.c.mode == "custom", logos.c.byte_size == DEFAULT_LOGO_SIZE
        )
    ).tuples().all()
    copies = default_logo_copies(list(rows))
    if copies:
        conn.execute(logos.delete().where(logos.c.teacher_id.in_(copies)))


def downgrade() -> None:
    pass
