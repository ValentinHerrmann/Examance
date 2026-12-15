"""Regression: migration downgrades work on real rows, since the shared preview rewinds them."""
from __future__ import annotations

import importlib.util
import json
import zlib
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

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
    strip = _load(migration)._without_tables
    rows = {"courses": [{"id": "c"}], **{t: [{"id": "x"}] for t in tables}}
    label = {"title": "10a", "counts": {"courses": 1, **dict.fromkeys(tables, 1)}}
    stripped = strip(_payload(rows), label, tables)
    assert stripped is not None
    payload, new_label = stripped
    assert json.loads(zlib.decompress(payload))["rows"] == {"courses": [{"id": "c"}]}
    assert new_label == {"title": "10a", "counts": {"courses": 1}}


def test_without_tables_leaves_unrelated_entries_alone() -> None:
    strip = _load("0085_participation_notes")._without_tables
    assert strip(_payload({"courses": [{"id": "c"}]}), {}, ("participation_notes",)) is None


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


def test_0038_loads_without_app_imports() -> None:
    module = _load("0038_scan_blob_storage")
    assert not hasattr(module, "settings")
    assert not hasattr(module, "move_scans")
