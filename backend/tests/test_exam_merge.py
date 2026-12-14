"""Merging exam structures part by part (issue #251, docs/dev/exam_sharing.md): the one rule set for exam updates, exam proposals and their previews."""
from __future__ import annotations

from app.services.exam_copy import ExamStructure, GroupSpec, LinkSpec, VersionSpec
from app.services.exam_merge import merge_fields, merge_structure, structure_differs, without


def _exam(keys: list[str], *, version: str = "v", group: tuple[str, list[str]] | None = None, breaks: list[str] | None = None) -> ExamStructure:
    """One version A linking *keys* in order; *group* puts the named keys into one MC block."""
    groups = [GroupSpec(group[0], version, "MC", "", 1)] if group else []
    members = set(group[1]) if group else set()
    links = [
        LinkSpec(k, i, version, group[0] if group and k in members else None, i if k in members else None)
        for i, k in enumerate(keys, start=1)
    ]
    return ExamStructure(versions=[VersionSpec(version, "group", "A", 0, None, breaks)], groups=groups, links=links)


def _order(structure: ExamStructure) -> list[str]:
    return [link.exercise_key for link in sorted(structure.links, key=lambda link: link.order_index)]


def test_a_taken_addition_lands_after_its_neighbour() -> None:
    ours = _exam(["a", "b", "c"])
    theirs = _exam(["a", "b", "x", "c"], version="w")
    merged = merge_structure(ours, theirs, take_structure=False, add={"x"}, remove=())
    assert _order(merged) == ["a", "b", "x", "c"]
    # The result keeps our versions: the addition moves into our matching version.
    assert {link.version_key for link in merged.links} == {"v"}


def test_an_untaken_addition_is_left_out_when_their_order_is_taken() -> None:
    ours = _exam(["a", "b"])
    theirs = _exam(["b", "x", "a"])
    merged = merge_structure(ours, theirs, take_structure=True, add=(), remove=())
    assert _order(merged) == ["b", "a"]


def test_an_untaken_removal_comes_back_after_its_neighbour() -> None:
    ours = _exam(["a", "b", "c"])
    theirs = _exam(["c", "a"])
    merged = merge_structure(ours, theirs, take_structure=True, add=(), remove=())
    assert _order(merged) == ["c", "a", "b"]
    taken = merge_structure(ours, theirs, take_structure=True, add=(), remove={"b"})
    assert _order(taken) == ["c", "a"]


def test_without_their_order_only_taken_removals_go() -> None:
    ours = _exam(["a", "b", "c"])
    theirs = _exam(["c", "a"])
    assert _order(merge_structure(ours, theirs, take_structure=False, add=(), remove={"b"})) == ["a", "c"]
    # A key ours has and theirs never knew (added on our side later) stays unless named.
    assert _order(merge_structure(ours, theirs, take_structure=False, add=(), remove=())) == ["a", "b", "c"]


def test_dropping_prunes_page_breaks_and_emptied_mc_blocks() -> None:
    ours = _exam(["a", "b"], group=("g", ["b"]), breaks=["b", "g"])
    pruned = without(ours, {"b"})
    assert pruned.groups == []
    assert pruned.versions[0].page_breaks is None
    assert _order(pruned) == ["a"]


def test_an_inserted_exercise_joins_the_matching_mc_block() -> None:
    ours = _exam(["a", "m1"], group=("g", ["m1"]))
    theirs = _exam(["a", "m1", "m2"], version="w", group=("h", ["m1", "m2"]))
    theirs.groups[0].version_key = "w"
    merged = merge_structure(ours, theirs, take_structure=False, add={"m2"}, remove=())
    (m2,) = [link for link in merged.links if link.exercise_key == "m2"]
    assert m2.group_key == "g"


def test_structure_differs_ignores_additions_and_removals() -> None:
    assert structure_differs(_exam(["a", "b"]), _exam(["a", "x", "b"])) is False
    assert structure_differs(_exam(["a", "b"]), _exam(["b", "a"])) is True


def test_merge_fields_takes_only_picked_fields() -> None:
    ours = {"title": "Mine", "klasse": "7a", "topic": "Brüche"}
    theirs = {"title": "Theirs", "klasse": "7b", "topic": "Dezimalzahlen"}
    assert merge_fields(ours, theirs, ["topic", "logo"]) == {"title": "Mine", "klasse": "7a", "topic": "Dezimalzahlen"}


def test_insertions_follow_their_print_order_not_hash_order() -> None:
    # Regression: versions were walked in set order, so a preview and the apply after a restart could differ.
    ours = _exam(["a"])
    theirs = ExamStructure(
        versions=[VersionSpec("w", "group", "A", 0), VersionSpec("u", "group", "B", 1)],
        links=[LinkSpec("a", 1, "w"), LinkSpec("x", 2, "w"), LinkSpec("a", 1, "u"), LinkSpec("y", 2, "u")],
    )
    merged = merge_structure(ours, theirs, take_structure=False, add={"x", "y"}, remove=())
    # Both of their versions land in our only one; A is walked first, so B's addition ends up right after "a".
    assert _order(merged) == ["a", "y", "x"]
