"""Indexes for fork lookups and retention sweeps; the maintenance window is a checked singleton (#482)

Revision ID: 0095_query_indexes
Revises: 0094_result_share_language
Create Date: 2026-12-14
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0095_query_indexes"
down_revision = "0094_result_share_language"
branch_labels = None
depends_on = None

_INDEXES = (
    ("exercises", "copied_from_exercise_id"),
    ("criterion_sheets", "copied_from_id"),
    ("audit_logs", "created_at"),
    ("refresh_tokens", "expires_at"),
    ("password_reset_tokens", "expires_at"),
    ("registration_requests", "expires_at"),
    ("exercise_contributions", "created_at"),
    ("exercise_contributions", "decided_at"),
)


def upgrade() -> None:
    for table, column in _INDEXES:
        op.create_index(f"ix_{table}_{column}", table, [column])
    op.create_index(
        "ix_criterion_sheets_shared",
        "criterion_sheets",
        ["is_public"],
        postgresql_where=sa.text("is_public"),
        sqlite_where=sa.text("is_public"),
    )
    # The unique constraint uq_grading_review_submission already indexes submission_id.
    op.drop_index("ix_grading_reviews_submission_id", table_name="grading_reviews")
    # The app only ever reads and writes id 1; any other row is unreachable.
    op.execute("DELETE FROM maintenance_window WHERE id <> 1")
    with op.batch_alter_table("maintenance_window") as batch:
        batch.create_check_constraint("ck_maintenance_window_singleton", "id = 1")


def downgrade() -> None:
    with op.batch_alter_table("maintenance_window") as batch:
        batch.drop_constraint("ck_maintenance_window_singleton", type_="check")
    op.create_index("ix_grading_reviews_submission_id", "grading_reviews", ["submission_id"])
    op.drop_index("ix_criterion_sheets_shared", table_name="criterion_sheets")
    for table, column in reversed(_INDEXES):
        op.drop_index(f"ix_{table}_{column}", table_name=table)
