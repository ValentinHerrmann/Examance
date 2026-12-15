"""Points of an exercise, read from its LaTeX; mirrors `parseExerciseStructure` in frontend/src/lib/latex/exerciseStructure.ts (shared fixture: tests/fixtures/exercise_scores.json)."""
from __future__ import annotations

import re

_DECIMAL = re.compile(r"[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)", re.ASCII)
_LINE_END = frozenset("\n\r\u2028\u2029")
_PART_BEGIN = re.compile(r"\\begin\{Teilaufgabe\}")
_PART_END = r"\end{Teilaufgabe}"
_AUFGABE_OPEN = "\\begin{Aufgabe}["
_FULL = re.compile(r"\\BE\b", re.ASCII)
_HALF = re.compile(r"\\hBE\b", re.ASCII)
_QUARTER = re.compile(r"\\qBE\b", re.ASCII)
_MC = re.compile(r"\\Lmulti\b", re.ASCII)
_FIXED = re.compile(r"\\FestePunkte\s*\{")


def _parse_decimal(raw: str | None) -> float | None:
    text = (raw or "").strip()
    return float(text.replace(",", ".")) if _DECIMAL.fullmatch(text) else None


def _mask_comments(tex: str) -> str:
    """Blanks `%` comments (unless escaped by an odd backslash run), keeping offsets."""
    out: list[str] = []
    backslashes = 0
    i = 0
    while i < len(tex):
        ch = tex[i]
        if ch == "%" and backslashes % 2 == 0:
            end = i
            while end < len(tex) and tex[end] not in _LINE_END:
                end += 1
            out.append(" " * (end - i))
            i = end
            backslashes = 0
            continue
        backslashes = backslashes + 1 if ch == "\\" else 0
        out.append(ch)
        i += 1
    return "".join(out)


def _match_brace(text: str, open_at: int) -> int:
    """Index just past the brace group opening at `open_at`, or -1 when unbalanced."""
    depth = 0
    i = open_at
    while i < len(text):
        ch = text[i]
        if ch == "\\":
            i += 2
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return -1


def _last_fixed_arg(text: str) -> str | None:
    last: str | None = None
    pos = 0
    while m := _FIXED.search(text, pos):
        close = _match_brace(text, m.end() - 1)
        if close == -1:
            break
        last = text[m.end() : close - 1].strip()
        pos = close
    return last


def _unit_score(text: str) -> float:
    full = len(_FULL.findall(text)) + len(_MC.findall(text))
    return full + len(_HALF.findall(text)) * 0.5 + len(_QUARTER.findall(text)) * 0.25


def _fixed(option: str | None, text: str) -> float | None:
    value = _parse_decimal(option)
    if value is None:
        value = _parse_decimal(_last_fixed_arg(text))
    return None if value is None else max(0.0, value)


def _part_scores(masked: str) -> tuple[list[float], str]:
    """Each Teilaufgabe's score (its fixed score wins) and the text outside all parts."""
    scores: list[float] = []
    top = masked
    pos = 0
    while m := _PART_BEGIN.search(masked, pos):
        cur = m.end()
        option: str | None = None
        if masked[cur : cur + 1] == "[" and (close := masked.find("]", cur)) != -1:
            option = masked[cur + 1 : close]
            cur = close + 1
        if masked[cur : cur + 1] == "{" and (close := _match_brace(masked, cur)) != -1:
            cur = close
        inner_start = cur + 1 if masked[cur : cur + 1] == "\n" else cur
        end_idx = masked.find(_PART_END, inner_start)
        inner_end = len(masked) if end_idx == -1 else end_idx
        end = len(masked) if end_idx == -1 else end_idx + len(_PART_END)
        inner = masked[inner_start:inner_end]
        fixed = _fixed(option, inner)
        scores.append(_unit_score(inner) if fixed is None else fixed)
        begin = m.start()
        top = top[:begin] + " " * (end - begin) + top[end:]
        pos = end
    return scores, top


def _aufgabe_option(text: str) -> str | None:
    """The `[...]` option of the first `\\begin{Aufgabe}`; a plain scan, as a regex search here is quadratic."""
    start = text.find(_AUFGABE_OPEN)
    if start < 0:
        return None
    start += len(_AUFGABE_OPEN)
    end = text.find("]", start)
    return text[start:end] if end >= 0 else None


def parse_exercise_score(latex_content: str) -> float:
    """Max points: a fixed score (`\\begin{Aufgabe}[N]`, `\\FestePunkte{N}`) wins, else units plus each part's score."""
    if not latex_content:
        return 0.0
    masked = _mask_comments(latex_content)
    part_scores, top = _part_scores(masked)
    fixed = _fixed(_aufgabe_option(masked), top)
    if fixed is not None:
        return fixed
    return _unit_score(top) + sum(part_scores)
