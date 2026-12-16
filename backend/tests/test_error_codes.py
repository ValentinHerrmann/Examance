"""Every HTTP error the app raises carries a stable `ERR_*` code, because the frontend translates by it."""
from __future__ import annotations

import ast
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
# The 304 revalidation answer is not an error; app/errors.py is the one place that builds the exception.
ALLOWED = {("app/errors.py", "api_error"), ("app/routers/texlive_tree.py", "texlive_index")}


def _calls(name: str):
    """Yield (file, enclosing function, call) for plain `name(...)` and `module.name(...)` calls."""
    for path in sorted(APP.rglob("*.py")):
        rel = f"app/{path.relative_to(APP).as_posix()}"
        tree = ast.parse(path.read_text())
        parents = {c: p for p in ast.walk(tree) for c in ast.iter_child_nodes(p)}
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            f = node.func
            if getattr(f, "id", None) == name or (isinstance(f, ast.Attribute) and f.attr == name):
                owner = node
                while owner in parents and not isinstance(owner, ast.FunctionDef | ast.AsyncFunctionDef):
                    owner = parents[owner]
                yield rel, getattr(owner, "name", "<module>"), node


def test_http_exceptions_are_built_only_by_api_error() -> None:
    bare = [f"{rel}:{n.lineno}" for rel, fn, n in _calls("HTTPException") if (rel, fn) not in ALLOWED]
    assert not bare, f"use app.errors.api_error: {bare}"


def test_api_error_literal_codes_start_with_err() -> None:
    bad = []
    for rel, _fn, node in _calls("api_error"):
        code = node.args[2] if len(node.args) > 2 else next((k.value for k in node.keywords if k.arg == "code"), None)
        is_literal = isinstance(code, ast.Constant)
        if code is None or (is_literal and not str(code.value).startswith("ERR_")):
            bad.append(f"{rel}:{node.lineno}")
    assert not bad, f"api_error without an ERR_ code: {bad}"
