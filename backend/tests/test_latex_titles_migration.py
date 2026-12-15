"""Migration 0096 (#470): exams whose header fields already used LaTeX keep printing it as LaTeX."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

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
