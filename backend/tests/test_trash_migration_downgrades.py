"""Regression: the downgrades of 0082 and 0085 strip the dropped tables' rows from kept trash entries."""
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
