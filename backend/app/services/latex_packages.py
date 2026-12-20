"""LaTeX packages by account and exercise level (issue #108); rules in docs/dev/latex_packages.md, mirrors frontend/src/lib/latex/packages.ts (same rule tables in latex_package_rules.json)."""
from __future__ import annotations

import json
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, cast

PackageKind = Literal["package", "tikzlibrary", "pgfplotslibrary"]
LayerSource = Literal["account", "exercise", "auto"]
PACKAGE_KINDS: tuple[PackageKind, ...] = ("package", "tikzlibrary", "pgfplotslibrary")

_RULES = json.loads(
    (Path(__file__).parent / "latex_package_rules.json").read_text(encoding="utf-8")
)

MAX_ENTRIES: int = _RULES["maxEntries"]
MAX_OPTIONS_LENGTH: int = _RULES["maxOptionsLength"]
NAME_PATTERN = re.compile(_RULES["namePattern"])
# Options typed in the settings stay declarative: no commands, comments, parameters or brackets.
_FORBIDDEN_OPTION_CHARS = re.compile(r"[\\%#\[\]\n\r]")

# Packages that cannot work with the template, by reason code (the UI explains each).
FORBIDDEN_PACKAGES: dict[str, str] = _RULES["forbidden"]
# Template packages whose options would move the page layout or break the OMR links.
LOCKED_PACKAGES: dict[str, str] = _RULES["locked"]
# Packages replaced by an option of a template package.
PACKAGE_ALIASES: dict[str, tuple[str, str]] = {
    name: (target, option) for name, (target, option) in _RULES["aliases"].items()
}
# Packages that have to load after hyperref.
AFTER_HYPERREF: frozenset[str] = frozenset(_RULES["afterHyperref"])


@dataclass(frozen=True)
class LazyPackage:
    """A subject package the template no longer loads by itself: added when the document uses a trigger."""

    name: str
    options: str
    triggers: tuple[str, ...]


# In load order (tikz-uml before custom-pgf-umlcd); the names may carry a path (sty/tikz-uml).
LAZY_PACKAGES: tuple[LazyPackage, ...] = tuple(
    LazyPackage(item["name"], item["options"], tuple(item["triggers"])) for item in _RULES["lazy"]
)


@dataclass(frozen=True)
class PackageEntry:
    kind: PackageKind
    name: str
    options: str = ""


@dataclass(frozen=True)
class SourceRef:
    source: LayerSource
    label: str = ""


@dataclass(frozen=True)
class PackageLayer:
    source: LayerSource
    entries: Sequence[PackageEntry]
    label: str = ""


@dataclass(frozen=True)
class PackageNote:
    # conflict: two exercises disagree on an option; override: a later level changed one; ignored: unsupported (detail = reason); aliased: replaced by a template option (detail = target); added: a package loaded for others (detail empty: pgfplots for its libraries; used: a subject package the document uses; all: the account loads every subject package).
    code: str
    kind: PackageKind
    name: str
    detail: str = ""
    sources: tuple[SourceRef, ...] = ()


@dataclass
class ResolvedPackage:
    kind: PackageKind
    name: str
    options: list[str] = field(default_factory=list)
    sources: list[SourceRef] = field(default_factory=list)


@dataclass
class ResolvedPackages:
    packages: list[ResolvedPackage]
    notes: list[PackageNote]


def _braces_balanced(text: str) -> bool:
    depth = 0
    for char in text:
        depth += {"{": 1, "}": -1}.get(char, 0)
        if depth < 0:
            return False
    return depth == 0


def entry_error(kind: str, name: str, options: str) -> str | None:
    """Why an entry typed in the settings cannot be stored, as a code the UI translates."""
    if kind not in PACKAGE_KINDS:
        return "kind"
    if not NAME_PATTERN.fullmatch(name):
        return "name"
    if options and (
        kind != "package"
        or len(options) > MAX_OPTIONS_LENGTH
        or _FORBIDDEN_OPTION_CHARS.search(options)
        or not _braces_balanced(options)
    ):
        return "options"
    if kind == "package" and name in FORBIDDEN_PACKAGES:
        return "forbidden"
    if kind == "package" and name in LOCKED_PACKAGES:
        return "locked"
    return None


def entries_error(entries: Sequence[PackageEntry]) -> str | None:
    """Like ``entry_error`` for a whole level, which also may not name a package twice."""
    if len(entries) > MAX_ENTRIES:
        return "tooMany"
    seen: set[tuple[str, str]] = set()
    for entry in entries:
        error = entry_error(entry.kind, entry.name, entry.options)
        if error:
            return error
        if (entry.kind, entry.name) in seen:
            return "duplicate"
        seen.add((entry.kind, entry.name))
    return None


def stored_entries(value: object) -> list[PackageEntry]:
    """Entries of a JSON column, skipping malformed ones (or a package unsupported since)."""
    entries: list[PackageEntry] = []
    for item in value if isinstance(value, list) else []:
        if not isinstance(item, dict):
            continue
        kind, name, options = item.get("kind", "package"), item.get("name"), item.get("options", "")
        if not isinstance(kind, str) or not isinstance(name, str) or not isinstance(options, str):
            continue
        if entry_error(kind, name, options) is None:
            entries.append(
                PackageEntry(cast(PackageKind, kind), name, options)
            )
    return entries


def split_options(options: str) -> list[str]:
    """Top-level comma-separated items, trimmed, ``key = value`` written as ``key=value``."""
    items: list[str] = []
    depth = 0
    current = ""
    for char in options:
        depth += {"{": 1, "}": -1}.get(char, 0)
        if char == "," and depth == 0:
            items.append(current)
            current = ""
        else:
            current += char
    items.append(current)
    result = []
    for item in items:
        key, sep, value = item.partition("=")
        normalized = f"{key.strip()}={value.strip()}" if sep else key.strip()
        if normalized:
            result.append(normalized)
    return result


# --- Package commands in exercise bodies --------------------------------------------------------

_PACKAGE_COMMAND = re.compile(
    r"\\(usepackage|usetikzlibrary|usepgfplotslibrary)\s*"
    r"(?:\[([^\[\]{}]*(?:\{[^{}]*\}[^\[\]{}]*)*)\]\s*)?\{([^{}]*)\}"
)
_VERBATIM_BEGIN = re.compile(r"\\begin\s*\{(verbatim\*?|Verbatim|lstlisting|minted|comment)\}")
_INLINE_VERBATIM = re.compile(
    r"\\(?:verb\*?|lstinline(?:\[[^\]]*\])?)(?:\{[^}]*\}|([^\sa-zA-Z{]).*?\1)"
)
_COMMAND_KIND: dict[str, PackageKind] = {
    "usepackage": "package",
    "usetikzlibrary": "tikzlibrary",
    "usepgfplotslibrary": "pgfplotslibrary",
}


def _split_names(argument: str) -> list[str]:
    return [item.strip() for item in argument.split(",") if item.strip()]


def _collect(entries: list[PackageEntry], code: str) -> None:
    for match in _PACKAGE_COMMAND.finditer(code):
        command, raw_options, raw_argument = match.groups()
        kind = _COMMAND_KIND[command]
        options = (raw_options or "").strip() if kind == "package" else ""
        for name in _split_names(raw_argument):
            entry = PackageEntry(kind, name, options)
            if entry not in entries:
                entries.append(entry)


def _comment_start(line: str) -> int:
    """Where one line's comment starts, or -1: a `%` after an even backslash run, so `\\\\%` starts one and `\\%` does not (#470)."""
    backslashes = 0
    for i, ch in enumerate(line):
        if ch == "%" and backslashes % 2 == 0:
            return i
        backslashes = backslashes + 1 if ch == "\\" else 0
    return -1


def _scan_line(entries: list[PackageEntry], code: str) -> str | None:
    """Collect one line's commands outside comments and verbatim; returns an open verbatim end."""
    # Whichever comes first, a comment or a verbatim environment, ends the scannable part.
    while True:
        comment = _comment_start(code)
        begin = _VERBATIM_BEGIN.search(code)
        if not begin or (comment >= 0 and comment < begin.start()):
            _collect(entries, code[:comment] if comment >= 0 else code)
            return None
        _collect(entries, code[: begin.start()])
        end = f"\\end{{{begin.group(1)}}}"
        end_at = code.find(end, begin.end())
        if end_at < 0:
            return end
        code = code[end_at + len(end):]


def exercise_entries(latex: str) -> list[PackageEntry]:
    """Package commands in exercise LaTeX, skipping comments and verbatim; one line per command."""
    entries: list[PackageEntry] = []
    verbatim_end: str | None = None
    for line in re.split(r"\r?\n", latex):
        code = _INLINE_VERBATIM.sub("", line)
        if verbatim_end:
            end_at = code.find(verbatim_end)
            if end_at < 0:
                continue
            code = code[end_at + len(verbatim_end):]
        verbatim_end = _scan_line(entries, code)
    return entries


def document_body(doc: str) -> str:
    start = doc.find("\\begin{document}")
    return doc[start:] if start >= 0 else ""


# --- Merging the levels -------------------------------------------------------------------------


def _unsupported(kind: PackageKind, name: str) -> str:
    if not NAME_PATTERN.fullmatch(name):
        return "name"
    if kind == "package":
        return FORBIDDEN_PACKAGES.get(name) or ("locked" if name in LOCKED_PACKAGES else "")
    return ""


@dataclass
class _Merged:
    kind: PackageKind
    name: str
    options: dict[str, tuple[str, SourceRef]] = field(default_factory=dict)
    sources: list[SourceRef] = field(default_factory=list)


def _dealias(entry: PackageEntry, ref: SourceRef, notes: list[PackageNote]) -> tuple[str, str]:
    """The entry's name and options after aliases (enumerate is enumitem's shortlabels option)."""
    alias = PACKAGE_ALIASES.get(entry.name) if entry.kind == "package" else None
    if alias is None:
        return entry.name, entry.options
    target, option = alias
    notes.append(PackageNote("aliased", entry.kind, entry.name, target, (ref,)))
    return target, ",".join(part for part in (option, entry.options) if part)


def _merge_options(
    current: _Merged, notes: list[PackageNote], options: str, ref: SourceRef
) -> None:
    for item in split_options(options):
        option_key = item.partition("=")[0]
        previous = current.options.get(option_key)
        if previous is not None and previous[0] != item:
            both_exercises = previous[1].source == "exercise" and ref.source == "exercise"
            code = "conflict" if both_exercises else "override"
            notes.append(
                PackageNote(code, current.kind, current.name, option_key, (previous[1], ref))
            )
        current.options[option_key] = (item, ref)


def _apply(
    merged: dict[tuple[str, str], _Merged],
    notes: list[PackageNote],
    entry: PackageEntry,
    ref: SourceRef,
) -> None:
    kind = entry.kind
    name, options = _dealias(entry, ref, notes)
    reason = _unsupported(kind, name)
    if reason:
        notes.append(PackageNote("ignored", kind, name, reason, (ref,)))
        return
    current = merged.setdefault((kind, name), _Merged(kind, name))
    if ref not in current.sources:
        current.sources.append(ref)
    _merge_options(current, notes, options, ref)


def lazy_wanted(document: str, all_subject: bool) -> list[tuple[LazyPackage, str]]:
    """The lazy packages to load, each with why (``all`` or ``used``), in load order."""
    wanted: list[tuple[LazyPackage, str]] = []
    for lazy in LAZY_PACKAGES:
        if all_subject:
            wanted.append((lazy, "all"))
        elif any(trigger in document for trigger in lazy.triggers):
            wanted.append((lazy, "used"))
    return wanted


def _add_lazy(
    merged: dict[tuple[str, str], _Merged], notes: list[PackageNote], lazy: LazyPackage, why: str
) -> None:
    """Add one lazy package with its fixed options; options already given for it win."""
    auto = SourceRef("auto")
    current = merged.get(("package", lazy.name))
    if current is None:
        current = merged[("package", lazy.name)] = _Merged("package", lazy.name, sources=[auto])
        notes.append(PackageNote("added", "package", lazy.name, why, (auto,)))
    for item in split_options(lazy.options):
        current.options.setdefault(item.partition("=")[0], (item, auto))


def resolve_packages(
    layers: Iterable[PackageLayer], document: str = "", all_subject: bool = False
) -> ResolvedPackages:
    """Merge the levels in order (account, exercises): later ones override option values. *document* is scanned for the triggers of the lazy subject packages, *all_subject* loads them all."""
    merged: dict[tuple[str, str], _Merged] = {}
    notes: list[PackageNote] = []
    for layer in layers:
        ref = SourceRef(layer.source, layer.label)
        for entry in layer.entries:
            _apply(merged, notes, entry, ref)
    needs_pgfplots = any(m.kind == "pgfplotslibrary" for m in merged.values())
    if needs_pgfplots and ("package", "pgfplots") not in merged:
        auto = SourceRef("auto")
        merged[("package", "pgfplots")] = _Merged("package", "pgfplots", sources=[auto])
        notes.append(PackageNote("added", "package", "pgfplots", "", (auto,)))
    for lazy, why in lazy_wanted(document, all_subject):
        _add_lazy(merged, notes, lazy, why)
    packages = [
        ResolvedPackage(m.kind, m.name, [item for item, _ in m.options.values()], m.sources)
        for m in merged.values()
    ]
    return ResolvedPackages(packages, notes)


_LIBRARY_COMMANDS = (("tikzlibrary", "usetikzlibrary"), ("pgfplotslibrary", "usepgfplotslibrary"))


def package_preamble(resolved: ResolvedPackages) -> str:
    """The lines before ``\\documentclass``: options first, so no later load can clash."""
    packages = [p for p in resolved.packages if p.kind == "package"]
    options = [
        f"\\PassOptionsToPackage{{{','.join(p.options)}}}{{{p.name}}}"
        for p in packages
        if p.options
    ]
    before = [f"  \\RequirePackage{{{p.name}}}%" for p in packages if p.name not in AFTER_HYPERREF]
    after = [f"  \\RequirePackage{{{p.name}}}%" for p in packages if p.name in AFTER_HYPERREF]
    for kind, command in _LIBRARY_COMMANDS:
        names = [p.name for p in resolved.packages if p.kind == kind]
        if names:
            before.append(f"  \\{command}{{{','.join(names)}}}%")
    if not (options or before or after):
        return ""
    lines = ["% LaTeX packages from the Examance settings and the exercises", *options]
    if before:
        lines += ["\\def\\ExamancePackages{%", *before, "}"]
    if after:
        lines += ["\\def\\ExamancePackagesAfterHyperref{%", *after, "}"]
    return "\n".join(lines) + "\n"


def with_packages(doc: str, layers: Sequence[PackageLayer], all_subject: bool = False) -> str:
    """Write the merged packages of *layers* (plus the subject packages *doc* uses, or all) in front of the ``\\documentclass`` of *doc*."""
    block = package_preamble(resolve_packages(layers, doc, all_subject))
    if not block:
        return doc
    start = doc.find("\\documentclass")
    start = start if start >= 0 else 0
    return doc[:start] + block + doc[start:]
