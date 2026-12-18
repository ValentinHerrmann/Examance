"""Opt-in LaTeX for printed titles and header fields of an exam and an exercise title (#470)

Only the shared preview stack ran an earlier version of this migration (it switched on exams whose titles then broke the compile); it was edited in place before any release.

Revision ID: 0096_latex_titles
Revises: 0095_query_indexes
Create Date: 2026-12-15
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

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
# The characters the frontend's escapeLatex rewrites (lib/latex/scoreParser.ts); a title without any prints the same either way.
_ESCAPED = re.compile(r"[\\&%$#_{}~^]")


def uses_latex(values: Iterable[str | None]) -> bool:
    """Whether any header text holds LaTeX syntax (a backslash, `$`, `~` or `^`)."""
    return any(mark in value for value in values if value for mark in _LATEX_MARKS)


def prints_same_as_latex(values: Iterable[str | None]) -> bool:
    """Whether every text, always escaped before #470, prints the same as LaTeX (no character escapeLatex rewrites)."""
    return not any(_ESCAPED.search(value) for value in values if value)


def _notes_texts(notes: Any) -> list[str | None]:
    if not isinstance(notes, dict):
        return []
    return [notes.get("title"), notes.get("description")]


# Archive imports apply the same rule to exams without the flag (frontend lib/archive/latexTitles.ts).
def _picked_exams(bind: sa.engine.Connection) -> set[Any]:
    exams = sa.table(
        "exams", sa.column("id"), sa.column("copied_from_exam_id"), sa.column("extra_notes", sa.JSON),
        *(sa.column(f) for f in _HEADER_FIELDS),
    )
    versions = sa.table("exam_versions", sa.column("exam_id"), sa.column("datum"))
    links = sa.table("exam_exercises", sa.column("exam_id"), sa.column("exercise_id"))
    exercises = sa.table("exercises", sa.column("id"), sa.column("name"))
    groups = sa.table("exam_mc_groups", sa.column("exam_id"), sa.column("title"))
    rows = bind.execute(
        sa.select(exams.c.id, exams.c.copied_from_exam_id, exams.c.extra_notes, *(exams.c[f] for f in _HEADER_FIELDS))
    ).all()
    picked = {row[0] for row in rows if uses_latex(row[3:])}
    for exam_id, datum in bind.execute(sa.select(versions.c.exam_id, versions.c.datum).where(versions.c.datum.is_not(None))).all():
        if uses_latex([datum]):
            picked.add(exam_id)
    # The switch also turns exercise titles, MC group titles and the writing space's texts into LaTeX: only when that changes nothing.
    kept_off = {row[0] for row in rows if not prints_same_as_latex(_notes_texts(row[2]))}
    # The exam fingerprint covers the switch: forks and their sources stay off, so no stored synced_fingerprint goes stale.
    kept_off |= {row[0] for row in rows if row[1] is not None} | {row[1] for row in rows if row[1] is not None}
    titles = sa.select(links.c.exam_id, exercises.c.name).join(exercises, exercises.c.id == links.c.exercise_id)
    kept_off |= {exam_id for exam_id, name in bind.execute(titles).all() if not prints_same_as_latex([name])}
    kept_off |= {exam_id for exam_id, title in bind.execute(sa.select(groups.c.exam_id, groups.c.title)).all() if not prints_same_as_latex([title])}
    return picked - kept_off


def upgrade() -> None:
    for table, column in _COLUMNS:
        op.add_column(
            table,
            sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.false()),
        )
    bind = op.get_bind()
    exams = sa.table("exams", sa.column("id"), sa.column("latex_titles"))
    for exam_id in _picked_exams(bind):
        bind.execute(exams.update().where(exams.c.id == exam_id).values(latex_titles=True))


def downgrade() -> None:
    for table, column in reversed(_COLUMNS):
        op.drop_column(table, column)
