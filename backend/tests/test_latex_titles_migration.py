"""Migration 0096 (#470): exams whose header fields already used LaTeX keep printing it as LaTeX, unless that changes how their titles print."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

_PATH = Path(__file__).parent.parent / "alembic" / "versions" / "0096_latex_titles.py"
_SPEC = importlib.util.spec_from_file_location("latex_titles_migration", _PATH)
assert _SPEC is not None
assert _SPEC.loader is not None
_MIGRATION = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MIGRATION)


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        (["Informatik", "Müller", None], False),
        (["Physik & Chemie", "10_a", "#1", "50 %"], False),
        ([r"\textbf{Informatik}"], True),
        (["$x^2$"], True),
        (["Dr.~Müller"], True),
        (["10^a"], True),
        ([None, ""], False),
    ],
)
def test_uses_latex(values: list[str | None], expected: bool) -> None:
    assert _MIGRATION.uses_latex(values) is expected


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        (["Aufgabe 1", "Grundlagen", None, ""], True),
        (["New_Exercise"], False),
        (["Tabellen & Diagramme"], False),
        (["50 %"], False),
        (["#1"], False),
        ([r"\textbf{x}"], False),
    ],
)
def test_prints_same_as_latex(values: list[str | None], expected: bool) -> None:
    assert _MIGRATION.prints_same_as_latex(values) is expected


def _schema(conn: sa.Connection) -> None:
    meta = sa.MetaData()
    sa.Table(
        "exams", meta, sa.Column("id", sa.String, primary_key=True), sa.Column("copied_from_exam_id", sa.String),
        sa.Column("extra_notes", sa.JSON),
        *(sa.Column(f, sa.String) for f in _MIGRATION._HEADER_FIELDS),
    )
    sa.Table("exercises", meta, sa.Column("id", sa.String, primary_key=True), sa.Column("name", sa.String))
    sa.Table("exercise_contributions", meta, sa.Column("id", sa.String, primary_key=True))
    sa.Table("exam_versions", meta, sa.Column("exam_id", sa.String), sa.Column("datum", sa.String))
    sa.Table("exam_exercises", meta, sa.Column("exam_id", sa.String), sa.Column("exercise_id", sa.String))
    sa.Table("exam_mc_groups", meta, sa.Column("exam_id", sa.String), sa.Column("title", sa.String))
    meta.create_all(conn)


def _upgrade(conn: sa.Connection, monkeypatch: pytest.MonkeyPatch) -> dict[str, bool]:
    monkeypatch.setattr(_MIGRATION, "op", Operations(MigrationContext.configure(conn)))
    _MIGRATION.upgrade()
    return {row[0]: bool(row[1]) for row in conn.execute(sa.text("SELECT id, latex_titles FROM exams"))}


def test_upgrade_switches_on_only_exams_whose_titles_print_the_same(monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression: the switch also made exercise, MC group and writing-space titles raw LaTeX, so `New_Exercise` broke the compile."""
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        _schema(conn)
        header = {"fach": r"\textbf{Informatik}"}
        conn.execute(sa.text("INSERT INTO exams (id, fach) VALUES ('plain', 'Informatik')"))
        for exam_id in ("safe", "exercise", "group", "notes"):
            conn.execute(sa.text("INSERT INTO exams (id, fach) VALUES (:id, :fach)"), {"id": exam_id, **header})
        conn.execute(sa.text("INSERT INTO exams (id) VALUES ('dated')"))
        conn.execute(sa.text("INSERT INTO exam_versions (exam_id, datum) VALUES ('dated', '1.~Mai')"))
        conn.execute(sa.text("INSERT INTO exercises (id, name) VALUES ('e1', 'Aufgabe 1'), ('e2', 'New_Exercise')"))
        conn.execute(sa.text(
            "INSERT INTO exam_exercises (exam_id, exercise_id) VALUES ('safe', 'e1'), ('exercise', 'e1'), ('exercise', 'e2')"
        ))
        conn.execute(sa.text(
            "INSERT INTO exam_mc_groups (exam_id, title) VALUES ('safe', 'Grundlagen'), ('group', 'Tabellen & Diagramme')"
        ))
        conn.execute(
            sa.text("UPDATE exams SET extra_notes = :notes WHERE id = 'notes'"),
            {"notes": json.dumps({"title": "Platz für 50 % mehr", "description": ""})},
        )
        flags = _upgrade(conn, monkeypatch)
    assert flags == {"plain": False, "safe": True, "exercise": False, "group": False, "notes": False, "dated": True}


def test_upgrade_leaves_fork_networks_off(monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression: the exam fingerprint covers the switch, so switching on a fork or its source showed updates and local changes nobody made."""
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        _schema(conn)
        insert = sa.text("INSERT INTO exams (id, copied_from_exam_id, fach) VALUES (:id, :parent, :fach)")
        for exam_id, parent in (("source", None), ("fork", "source"), ("alone", None)):
            conn.execute(insert, {"id": exam_id, "parent": parent, "fach": r"\textbf{Informatik}"})
        flags = _upgrade(conn, monkeypatch)
    assert flags == {"source": False, "fork": False, "alone": True}
