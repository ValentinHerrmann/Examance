"""Tilted-page count per scan submission: scan_submissions.tilted_pages

Revision ID: 0086_submission_tilted_pages
Revises: 0085_participation_notes
Create Date: 2026-12-07
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0086_submission_tilted_pages"
down_revision = "0085_participation_notes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("scan_submissions", sa.Column("tilted_pages", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("scan_submissions", "tilted_pages")
