"""Opt-in LaTeX for printed titles and header fields of an exam and an exercise title (#470)

Revision ID: 0096_latex_titles
Revises: 0095_query_indexes
Create Date: 2026-12-15
"""
from __future__ import annotations

from collections.abc import Iterable

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision = "0096_latex_titles"
down_revision = "0095_query_indexes"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("exams", "latex_titles"),
    ("exercises", "latex_title"),
    ("exercise_contributions", "latex_title"),
)


# Header fields that printed raw before #470; an exam using LaTeX syntax in one keeps printing it as LaTeX.
_HEADER_FIELDS = ("fach", "lehrernachname", "testart", "grade", "klasse", "course", "datum", "nr")
_LATEX_MARKS = ("\\", "$", "~", "^")


def uses_latex(values: Iterable[str | None]) -> bool:
    """Whether any header text holds LaTeX syntax (a backslash, `$`, `~` or `^`)."""
    return any(mark in value for value in values if value for mark in _LATEX_MARKS)


def upgrade() -> None:
    for table, column in _COLUMNS:
        op.add_column(
            table,
            sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.false()),
        )
    bind = op.get_bind()
    exams = sa.table("exams", sa.column("id"), sa.column("latex_titles"), *(sa.column(f) for f in _HEADER_FIELDS))
    versions = sa.table("exam_versions", sa.column("exam_id"), sa.column("datum"))
    rows = bind.execute(sa.select(exams.c.id, *(exams.c[f] for f in _HEADER_FIELDS))).all()
    picked = {row[0] for row in rows if uses_latex(row[1:])}
    for exam_id, datum in bind.execute(sa.select(versions.c.exam_id, versions.c.datum).where(versions.c.datum.is_not(None))).all():
        if uses_latex([datum]):
            picked.add(exam_id)
    for exam_id in picked:
        bind.execute(exams.update().where(exams.c.id == exam_id).values(latex_titles=True))


def downgrade() -> None:
    for table, column in reversed(_COLUMNS):
        op.drop_column(table, column)
