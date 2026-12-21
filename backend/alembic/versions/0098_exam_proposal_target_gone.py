"""Proposals outlive the exam they were sent to (#475): exam_contributions.source_exam_id ON DELETE SET NULL

An exam erased for good closes its pending proposals as rejected first (services/exam_contributions.py
`close_for_erased_exams`); the rows keep their history for the contributor instead of vanishing.

Downgrade deletes the proposals whose exam is gone (what the CASCADE did before) and restores
NOT NULL and the original constraint.

Revision ID: 0098_exam_proposal_target_gone
Revises: 0097_exam_updated_at
Create Date: 2026-12-21
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0098_exam_proposal_target_gone"
down_revision = "0097_exam_updated_at"
branch_labels = None
depends_on = None

_TABLE = "exam_contributions"
_FK = "fk_exam_contributions_source_exam_id"
# The name Postgres gave the unnamed constraint of 0093.
_FK_0093 = "exam_contributions_source_exam_id_fkey"


def _source_fk() -> str | None:
    for fk in sa.inspect(op.get_bind()).get_foreign_keys(_TABLE):
        if fk["constrained_columns"] == ["source_exam_id"]:
            return fk["name"]
    return None


def _swap_fk(name: str, *, ondelete: str, nullable: bool) -> None:
    current = _source_fk()
    with op.batch_alter_table(_TABLE) as batch:
        if current:
            batch.drop_constraint(current, type_="foreignkey")
        batch.alter_column("source_exam_id", existing_type=sa.Uuid(), nullable=nullable)
        batch.create_foreign_key(name, "exams", ["source_exam_id"], ["id"], ondelete=ondelete)


def upgrade() -> None:
    _swap_fk(_FK, ondelete="SET NULL", nullable=True)


def downgrade() -> None:
    # Their parts and files go with them (ON DELETE CASCADE), as the old CASCADE from the exam did.
    op.execute(sa.text("DELETE FROM exam_contributions WHERE source_exam_id IS NULL"))
    _swap_fk(_FK_0093, ondelete="CASCADE", nullable=False)
