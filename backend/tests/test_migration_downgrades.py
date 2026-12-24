"""Regression: migrations can be rewound on real rows (the shared preview does) and re-run after an interruption."""
from __future__ import annotations

import importlib.util
import json
import sqlite3
import zlib
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import pytest

from app.migration_helpers import strip_trash, without_tables

_VERSIONS = Path(__file__).parent.parent / "alembic" / "versions"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, _VERSIONS / f"{name}.py")
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _payload(rows: dict[str, list[dict[str, Any]]]) -> bytes:
    return zlib.compress(json.dumps({"rows": rows, "fills": [], "meta": {}}).encode())


@pytest.mark.parametrize(
    ("migration", "tables"),
    [("0082_gradebook", ("grade_items", "grade_entries")), ("0085_participation_notes", ("participation_notes",))],
)
def test_without_tables_strips_rows_and_counts(migration: str, tables: tuple[str, ...]) -> None:
    assert _load(migration).strip_trash is strip_trash
    strip = without_tables
    rows = {"courses": [{"id": "c"}], **{t: [{"id": "x"}] for t in tables}}
    label = {"title": "10a", "counts": {"courses": 1, **dict.fromkeys(tables, 1)}}
    stripped = strip(_payload(rows), label, tables)
    assert stripped is not None
    payload, new_label = stripped
    assert json.loads(zlib.decompress(payload))["rows"] == {"courses": [{"id": "c"}]}
    assert new_label == {"title": "10a", "counts": {"courses": 1}}


def test_without_tables_leaves_unrelated_entries_alone() -> None:
    assert without_tables(_payload({"courses": [{"id": "c"}]}), {}, ("participation_notes",)) is None


class _FakeOp:
    """Records every `op` call; `get_bind().execute(...).first()` answers *row*."""

    def __init__(self, row: object = None) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self._row = row

    def get_bind(self) -> _FakeOp:
        return self

    def first(self) -> object:
        return self._row

    def __getattr__(self, name: str) -> Any:
        def record(*args: Any, **_kwargs: Any) -> _FakeOp:
            self.calls.append((name, tuple(str(a) for a in args)))
            return self

        return record


def _downgrade(migration: str, row: object = None) -> list[tuple[str, tuple[Any, ...]]]:
    module = _load(migration)
    fake = _FakeOp(row)
    module.op = fake  # type: ignore[attr-defined]
    module.downgrade()
    return fake.calls


@pytest.mark.parametrize(
    ("migration", "column"),
    [
        ("0003_live_link_exercise_library", "exam_id"),
        ("0012_password_reset_and_remove_invites", "password_hash"),
    ],
)
def test_downgrade_keeps_column_nullable_while_null_rows_exist(migration: str, column: str) -> None:
    def tightens(row: object) -> bool:
        calls = _downgrade(migration, row=row)
        return any(name == "alter_column" and column in args for name, args in calls)

    assert not tightens((1,))
    assert tightens(None)


def test_0012_downgrade_restores_invite_tokens() -> None:
    assert ("create_table", ("invite_tokens",)) in [
        (name, args[:1]) for name, args in _downgrade("0012_password_reset_and_remove_invites")
    ]


def test_0079_downgrade_deletes_other_versions_mc_groups_before_dropping_the_link() -> None:
    calls = _downgrade("0079_exam_versions")
    delete = next(
        i for i, (name, args) in enumerate(calls)
        if name == "execute" and "DELETE FROM exam_mc_groups" in args[0]
    )
    drop = calls.index(("drop_column", ("exam_mc_groups", "version_id")))
    assert delete < drop


def test_0079_downgrade_keeps_the_first_version_even_without_a_label_a() -> None:
    db = sqlite3.connect(":memory:")
    db.executescript(
        """
        CREATE TABLE exams (id TEXT PRIMARY KEY, page_breaks TEXT);
        CREATE TABLE exam_versions (id TEXT PRIMARY KEY, exam_id TEXT, label TEXT, order_index INT, page_breaks TEXT);
        CREATE TABLE exam_exercises (exam_id TEXT, version_id TEXT, exercise_id TEXT);
        CREATE TABLE exam_mc_groups (id TEXT PRIMARY KEY, exam_id TEXT, version_id TEXT);
        INSERT INTO exams VALUES ('ab', NULL), ('b_only', NULL);
        INSERT INTO exam_versions VALUES
          ('ab-B', 'ab', 'B', 1, '["b"]'), ('ab-A', 'ab', 'A', 0, '["a"]'), ('b-B', 'b_only', 'B', 0, '["x"]');
        INSERT INTO exam_exercises VALUES
          ('ab', 'ab-A', 'e1'), ('ab', 'ab-B', 'e1'), ('ab', 'ab-B', 'e2'), ('b_only', 'b-B', 'e3');
        INSERT INTO exam_mc_groups VALUES ('g-a', 'ab', 'ab-A'), ('g-b', 'ab', 'ab-B'), ('g-x', 'b_only', 'b-B');
        """
    )
    for statement in _load("0079_exam_versions")._KEEP_FIRST_VERSION:
        db.execute(statement)

    links = db.execute("SELECT exam_id, exercise_id FROM exam_exercises ORDER BY exam_id, exercise_id").fetchall()
    assert links == [("ab", "e1"), ("b_only", "e3")]
    assert [g for (g,) in db.execute("SELECT id FROM exam_mc_groups ORDER BY id")] == ["g-a", "g-x"]
    assert dict(db.execute("SELECT id, page_breaks FROM exams").fetchall()) == {"ab": '["a"]', "b_only": '["x"]'}


def test_0038_loads_without_app_imports() -> None:
    module = _load("0038_scan_blob_storage")
    assert not hasattr(module, "settings")
    assert not hasattr(module, "move_scans")


def test_0099_knows_the_bundled_default_logo() -> None:
    """0099 must not read the logo from disk (#481); its pinned hash has to stay that file's."""
    import hashlib

    module = _load("0099_default_logo_rows")
    logo = (Path(__file__).parent.parent / "latex-assets" / "img" / "logo_mtg.pdf").read_bytes()
    assert hashlib.sha256(logo).hexdigest() == module.DEFAULT_LOGO_SHA256
    assert len(logo) == module.DEFAULT_LOGO_SIZE
    assert module.default_logo_copies([("copy", logo), ("own", b"%PDF other"), ("none", None)]) == ["copy"]


class _PostgresOp(_FakeOp):
    """A `_FakeOp` on PostgreSQL whose `autocommit_block()` is a context manager, recorded as `commit`."""

    dialect = SimpleNamespace(name="postgresql")

    def __enter__(self) -> _PostgresOp:
        self.calls.append(("commit", ()))
        return self

    def __exit__(self, *_exc: object) -> None:
        """Nothing to undo."""


@pytest.mark.parametrize(
    "migration",
    sorted(
        path.stem
        for path in _VERSIONS.glob("[0-9]*.py")
        # Up to 0093 every database already ran them.
        if path.stem[:4] > "0093" and "autocommit_block" in path.read_text(encoding="utf-8")
    ),
)
def test_autocommit_block_comes_before_any_change(migration: str) -> None:
    """The block commits what the migration did before it, without its revision: a re-run would then repeat it and fail."""
    module = _load(migration)
    fake = _PostgresOp()
    module.op = fake  # type: ignore[attr-defined]
    module.upgrade()
    names = [name for name, _args in fake.calls]
    assert set(names[: names.index("commit")]) <= {"get_bind", "get_context", "autocommit_block"}
    assert all("IF NOT EXISTS" in args[0] for name, args in fake.calls if name == "execute" and "ADD VALUE" in args[0])
