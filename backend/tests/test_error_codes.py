"""Every HTTP error the app raises carries a stable `ERR_*` code, because the frontend translates by it."""
from __future__ import annotations

import ast
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
# Subclasses that set their own code header, and the 304 revalidation answer (not an error).
OWN_CODE = {"app/services/blob_store.py", "app/services/exercise_sharing.py", "app/routers/texlive_tree.py"}


def _calls(name: str):
    for path in sorted(APP.rglob("*.py")):
        rel = f"app/{path.relative_to(APP).as_posix()}"
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.Call) and getattr(node.func, "id", None) == name:
                yield rel, node


def test_http_exceptions_are_built_only_by_api_error() -> None:
    bare = [f"{rel}:{n.lineno}" for rel, n in _calls("HTTPException") if rel not in OWN_CODE | {"app/errors.py"}]
    assert not bare, f"use app.errors.api_error: {bare}"


def test_api_error_literal_codes_start_with_err() -> None:
    bad = []
    for rel, node in _calls("api_error"):
        code = node.args[2] if len(node.args) > 2 else next((k.value for k in node.keywords if k.arg == "code"), None)
        is_literal = isinstance(code, ast.Constant)
        if code is None or (is_literal and not str(code.value).startswith("ERR_")):
            bad.append(f"{rel}:{node.lineno}")
    assert not bad, f"api_error without an ERR_ code: {bad}"
