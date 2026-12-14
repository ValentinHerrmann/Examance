"""Language of the message a result link went out with, for the objection reply mail (#484)

Revision ID: 0094_result_share_language
Revises: 0093_exam_contributions
Create Date: 2026-12-14
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0094_result_share_language"
down_revision = "0093_exam_contributions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("result_shares", sa.Column("language", sa.String(length=2), nullable=True))


def downgrade() -> None:
    op.drop_column("result_shares", "language")
