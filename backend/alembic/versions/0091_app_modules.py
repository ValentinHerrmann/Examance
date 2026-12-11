"""App modules a teacher switches off or an admin blocks (#219)

Revision ID: 0091_app_modules
Revises: 0090_team_signups
Create Date: 2026-12-10
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0091_app_modules"
down_revision = "0090_team_signups"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("teachers", sa.Column("blocked_modules", sa.JSON(), nullable=True))
    op.add_column("teachers", sa.Column("module_choices", sa.JSON(), nullable=True))
    op.add_column(
        "teachers", sa.Column("modules_snoozed_until", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("allowed_email_domains", sa.Column("blocked_modules", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("allowed_email_domains", "blocked_modules")
    op.drop_column("teachers", "modules_snoozed_until")
    op.drop_column("teachers", "module_choices")
    op.drop_column("teachers", "blocked_modules")
