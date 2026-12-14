"""Merging two exam structures part by part (issue #251, docs/dev/exam_sharing.md): the one keeper for exam resync, exam proposals and their previews. Pure: no DB access."""
from __future__ import annotations

import copy
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from app.services.exam_copy import ExamStructure, GroupSpec, LinkSpec, VersionSpec

# The logo is offered and taken like a content field.
LOGO_FIELD = "logo"


def exercise_keys(structure: ExamStructure) -> set[str]:
    return {link.exercise_key for link in structure.links}


def rekey(structure: ExamStructure, key_of: Mapping[str, str]) -> ExamStructure:
    """A copy with exercise keys renamed by *key_of* (links and page breaks); unnamed keys stay."""
    out = ExamStructure(
        versions=copy.deepcopy(structure.versions),
        groups=copy.deepcopy(structure.groups),
        links=[
            LinkSpec(key_of.get(link.exercise_key, link.exercise_key), link.order_index, link.version_key, link.group_key, link.sub_index)
            for link in structure.links
        ],
    )
    for v in out.versions:
        if v.page_breaks:
            v.page_breaks = [key_of.get(k, k) for k in v.page_breaks]
    out.exercises = {key_of.get(k, k): ex for k, ex in structure.exercises.items()}
    return out


def _sorted_versions(structure: ExamStructure) -> list[VersionSpec]:
    return sorted(structure.versions, key=lambda v: (v.order_index, v.label))


def _first_key(structure: ExamStructure) -> str | None:
    versions = _sorted_versions(structure)
    return versions[0].key if versions else None


def _version_pairs(base: ExamStructure, other: ExamStructure) -> dict[str | None, str | None]:
    """Other's version key -> base's version key: by kind and label, else the base's first version."""
    vb = _sorted_versions(base)
    first = vb[0].key if vb else None
    by_label = {(v.kind, v.label): v.key for v in vb}
    pairs: dict[str | None, str | None] = {None: first}
    vo = _sorted_versions(other)
    for v in vo:
        pairs[v.key] = by_label.get((v.kind, v.label), first)
    if vo:
        # A link without a version sits in the first one.
        pairs[None] = by_label.get((vo[0].kind, vo[0].label), first)
    return pairs


def _group_pairs(base: ExamStructure, other: ExamStructure, versions: Mapping[str | None, str | None]) -> dict[str, str]:
    """Other's MC group key -> base's group in the paired version with the same title."""
    by_title: dict[tuple[str | None, str], str] = {(g.version_key, g.title): g.key for g in base.groups}
    out: dict[str, str] = {}
    for g in other.groups:
        found = by_title.get((versions.get(g.version_key), g.title))
        if found is not None:
            out[g.key] = found
    return out


def _in_version(links: Iterable[LinkSpec], version: str | None, first: str | None) -> list[LinkSpec]:
    return sorted(
        (link for link in links if (link.version_key or first) == version),
        key=lambda link: (link.order_index, link.sub_index or 0),
    )


def _position(ordered: list[LinkSpec], before: list[str], key: str) -> int:
    """Index right after the nearest of *key*'s predecessors in *before* that *ordered* holds; 0 when none."""
    here = {lk.exercise_key for lk in ordered}
    for prev in reversed(before[: before.index(key)]):
        if prev in here:
            return max(i for i, lk in enumerate(ordered) if lk.exercise_key == prev) + 1
    return 0


def _moved(link: LinkSpec, target: str | None, groups: dict[str, str]) -> LinkSpec:
    """*link* placed into version *target*, its MC group mapped onto the paired one (or dropped)."""
    group = groups.get(link.group_key) if link.group_key else None
    return LinkSpec(link.exercise_key, 0, target, group, link.sub_index if link.group_key in groups else None)


def _insert(base: ExamStructure, other: ExamStructure, keys: set[str]) -> None:
    """Insert *other*'s links of *keys* into *base*, each after its nearest preceding neighbour that *base* has."""
    if not keys:
        return
    versions = _version_pairs(base, other)
    groups = _group_pairs(base, other, versions)
    other_first_key = _first_key(other)
    base_first_key = _first_key(base)
    # Print order, never set order: string hashes differ per process, and preview and apply must place alike.
    rank = {v.key: i for i, v in enumerate(_sorted_versions(other))}
    used = dict.fromkeys(link.version_key or other_first_key for link in other.links)
    for vo in sorted(used, key=lambda k: (rank.get(k, len(rank)) if k is not None else len(rank), k or "")):
        target = versions.get(vo, base_first_key)
        ordered = _in_version(base.links, target, base_first_key)
        before = [lk.exercise_key for lk in _in_version(other.links, vo, other_first_key)]
        for link in _in_version(other.links, vo, other_first_key):
            if link.exercise_key in keys:
                ordered.insert(_position(ordered, before, link.exercise_key), _moved(link, target, groups))
        others = [lk for lk in base.links if (lk.version_key or base_first_key) != target]
        for i, lk in enumerate(ordered, start=1):
            lk.order_index = i
        base.links = others + ordered


def _drop(structure: ExamStructure, keys: set[str]) -> None:
    """Remove the links of *keys*, their page breaks, and MC groups left empty by it."""
    if not keys:
        return
    had = {link.group_key for link in structure.links if link.group_key}
    structure.links = [link for link in structure.links if link.exercise_key not in keys]
    has = {link.group_key for link in structure.links if link.group_key}
    emptied = had - has
    structure.groups = [g for g in structure.groups if g.key not in emptied]
    for v in structure.versions:
        if v.page_breaks:
            v.page_breaks = [k for k in v.page_breaks if k not in keys and k not in emptied] or None


def _clone(structure: ExamStructure) -> ExamStructure:
    """Versions, groups and links copied; the linked exercise rows stay shared, never deep-copied."""
    return ExamStructure(
        versions=copy.deepcopy(structure.versions),
        groups=copy.deepcopy(structure.groups),
        links=copy.deepcopy(structure.links),
        exercises=dict(structure.exercises),
    )


def merge_structure(
    ours: ExamStructure,
    theirs: ExamStructure,
    *,
    take_structure: bool,
    add: Iterable[str],
    remove: Iterable[str],
) -> ExamStructure:
    """Both structures in one exercise key space. The result starts from *theirs* (order, versions, MC blocks, page breaks) when *take_structure*, else from *ours*. Of the exercises only *theirs* links, those in *add* are taken; of those only *ours* links, those in *remove* go and all others stay. A key is placed after its nearest preceding neighbour."""
    add_keys, remove_keys = set(add), set(remove)
    mine, other = exercise_keys(ours), exercise_keys(theirs)
    additions, removals = other - mine, mine - other
    if take_structure:
        out = _clone(theirs)
        _drop(out, additions - add_keys)
        _insert(out, ours, removals - remove_keys)
    else:
        out = _clone(ours)
        _drop(out, removals & remove_keys)
        _insert(out, theirs, additions & add_keys)
    out.exercises = {**theirs.exercises, **ours.exercises}
    return out


def merge_fields(ours: Mapping[str, Any], theirs: Mapping[str, Any], fields: Iterable[str]) -> dict[str, Any]:
    """*ours* with the picked *fields* taken from *theirs* (fields *theirs* lacks stay)."""
    out = dict(ours)
    for name in fields:
        if name in theirs:
            out[name] = copy.deepcopy(theirs[name])
    return out


@dataclass
class Shape:
    """A structure without ids, to compare two structures in one exercise key space."""

    versions: list[list[Any]]
    groups: list[list[Any]]
    links: list[list[Any]]


def shape(structure: ExamStructure) -> Shape:
    """Order, versions, MC blocks and page breaks with version and group keys replaced by position."""
    versions = _sorted_versions(structure)
    vpos = {v.key: i for i, v in enumerate(versions)}
    first = versions[0].key if versions else None
    groups: list[GroupSpec] = sorted(structure.groups, key=lambda g: (vpos.get(g.version_key, -1), g.order_index, g.title))
    gpos = {g.key: f"g{i}" for i, g in enumerate(groups)}
    links = []
    for v in versions:
        for i, link in enumerate(_in_version(structure.links, v.key, first)):
            links.append([vpos[v.key], i, link.exercise_key, gpos.get(link.group_key or ""), link.sub_index])
    return Shape(
        versions=[[v.kind, v.label, v.datum, [gpos.get(k, k) for k in v.page_breaks or []]] for v in versions],
        groups=[[vpos.get(g.version_key), g.title, g.scoring_text] for g in groups],
        links=links,
    )


def structure_differs(ours: ExamStructure, theirs: ExamStructure) -> bool:
    """Whether order, versions, MC blocks or page breaks differ, over the exercises both link (additions and removals are parts of their own)."""
    common = exercise_keys(ours) & exercise_keys(theirs)
    a, b = _clone(ours), _clone(theirs)
    _drop(a, exercise_keys(a) - common)
    _drop(b, exercise_keys(b) - common)
    return shape(a) != shape(b)


def without(structure: ExamStructure, keys: Iterable[str]) -> ExamStructure:
    """A copy without the links of *keys*, their page breaks and the MC groups that leaves empty."""
    out = _clone(structure)
    _drop(out, set(keys))
    return out
