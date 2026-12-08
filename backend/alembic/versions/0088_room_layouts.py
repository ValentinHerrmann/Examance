"""Room layouts per account for seating plans (participation)

Revision ID: 0088_room_layouts
Revises: 0087_exam_font_size
Create Date: 2026-12-08
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0088_room_layouts"
down_revision = "0087_exam_font_size"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("teachers", sa.Column("room_layouts", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("teachers", "room_layouts")
