"""SonarCloud rules no linter here covers, for `sonar-check.sh`: Python S3776 and S3358, shell S7679. Stdin: one file per line; stdout: `path:first-last: rule message`, the lines whose change makes the finding new."""
import ast
import os
import re
import subprocess  # noqa: S404
import sys
from collections.abc import Iterator
from pathlib import Path

MAX_COMPLEXITY = 15
Finding = tuple[int, int, str]

_FUNCTION = re.compile(r"^\s*(?:function\s+[\w:-]+\s*(?:\(\s*\))?|[\w:-]+\s*\(\s*\))\s*\{(?P<rest>.*)$")
_POSITIONAL = re.compile(r"(?<!\\)\$(?:[1-9]|\{[1-9]\})")
# Kept in a variable already, or only printed: SonarCloud accepts both.
_ASSIGNMENT = re.compile(r"^(?:(?:local|readonly|declare|export|typeset)\s|\w+\+?=)")
_PRINT = re.compile(r"^(?:echo|printf)\s[^>]*")
# Escapes and double-quoted strings are matched first, so an apostrophe in them opens nothing.
_TOKEN = re.compile(r"""\\.|"(?:\\.|[^"\\])*"|'[^']*'|(?<!\S)#[^\n]*""", re.DOTALL)
_SEPARATOR = re.compile(r"&&|\|\||[;|]|^\s*[\w*-]+\)|\b(?:if|then|else|elif|while|do)\b")


def nested_conditionals(tree: ast.AST) -> Iterator[Finding]:
    for outer in ast.walk(tree):
        if isinstance(outer, ast.IfExp):
            for inner in (outer.test, outer.body, outer.orelse):
                if isinstance(inner, ast.IfExp):
                    yield inner.lineno, inner.end_lineno or inner.lineno, "S3358 Extract this nested conditional expression."


def complex_functions(tree: ast.AST, before: frozenset[str] = frozenset()) -> Iterator[Finding]:
    """The whole function counts: SonarCloud reports it as new when any line of it changed, unless it was too complex *before*."""
    from cognitive_complexity.api import get_cognitive_complexity

    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            score = get_cognitive_complexity(node)
            if score > MAX_COMPLEXITY and node.name not in before:
                yield node.lineno, node.end_lineno or node.lineno, f"S3776 {node.name}: cognitive complexity {score}, allowed {MAX_COMPLEXITY}."


def _complex_before(path: str) -> frozenset[str]:
    """The names of the functions that were too complex at `SONAR_BASE` (set by `sonar-check.sh`)."""
    base = os.environ.get("SONAR_BASE")
    if not base:
        return frozenset()
    shown = subprocess.run(["git", "show", f"{base}:{path}"], capture_output=True, text=True, check=False)  # noqa: S603, S607
    if shown.returncode != 0:
        return frozenset()  # a new file
    return frozenset(message.split()[1].rstrip(":") for _, _, message in complex_functions(ast.parse(shown.stdout)))


def _uses_positional(code: str) -> bool:
    commands = (_PRINT.sub("", part.strip()) for part in _SEPARATOR.split(code))
    return any(_POSITIONAL.search(command) and not _ASSIGNMENT.match(command) for command in commands)


def _without_literals(text: str) -> str:
    """The script without comments and single-quoted strings (other languages' code), line numbers kept."""
    return _TOKEN.sub(lambda m: "\n" * m[0].count("\n") if m[0][0] in "'#" else m[0], text)


def positional_parameters(text: str) -> Iterator[Finding]:
    """By line, not by a real shell parser: a function runs to its closing brace in the column its first line starts in."""
    end = ""
    for number, line in enumerate(_without_literals(text).splitlines(), 1):
        code = line
        start = _FUNCTION.match(line) if not end else None
        if start:
            code = start["rest"]
            if not code.rstrip().endswith("}"):
                end = line[: len(line) - len(line.lstrip())] + "}"
        elif not end:
            continue
        elif line.startswith(end):
            end = ""
            continue
        if _uses_positional(code):
            yield number, number, "S7679 Assign this positional parameter to a local variable."


def findings(path: str, text: str) -> list[Finding]:
    if path.endswith(".sh"):
        found = list(positional_parameters(text))
    else:
        tree = ast.parse(text)
        found = [*nested_conditionals(tree), *complex_functions(tree, _complex_before(path))]
    lines = text.splitlines()
    return [f for f in found if "NOSONAR" not in lines[f[0] - 1]]


def main() -> None:
    root = Path.cwd()
    for name in sys.stdin.read().splitlines():
        path = (root / name).resolve()
        if not path.is_relative_to(root):
            continue
        for first, last, message in findings(name, path.read_text(encoding="utf-8")):
            print(f"{name}:{first}-{last}: {message}")


if __name__ == "__main__":
    main()
