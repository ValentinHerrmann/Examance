"""TeX `%` comments, as TeX reads them; the frontend keeper is `mapComments` (frontend/src/lib/latex/mcOptions.ts)."""
from __future__ import annotations

_LINE_END = frozenset("\n\r\u2028\u2029")


def mask_comments(tex: str) -> str:
    """Blanks `%` comments (a `%` after an even backslash run, so `\\\\%` starts one and `\\%` does not), keeping offsets."""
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


def comment_start(line: str) -> int:
    """Where one line's comment starts, or -1."""
    masked = mask_comments(line)
    return next((i for i, (a, b) in enumerate(zip(line, masked, strict=True)) if a != b), -1)
