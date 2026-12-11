"""Fork networks (issue #251): roots are computed from parent pointers in memory; a cut chain falls back to the stored root."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from app.services.fork_network import Node, effective_root, group_networks, placements

VIEWER = uuid.uuid4()
OTHER = uuid.uuid4()


def _ids(n: int) -> list[uuid.UUID]:
    return [uuid.uuid4() for _ in range(n)]


def test_root_follows_parents_and_falls_back_to_the_stored_root() -> None:
    a, b, c = _ids(3)
    nodes = {a: Node(a, OTHER, None, None), b: Node(b, OTHER, a, a), c: Node(c, OTHER, b, a)}
    assert effective_root(c, nodes) == a
    # B deleted: C keeps the network through its stored root.
    del nodes[b]
    assert effective_root(c, nodes) == a
    # B unlinked (parent and root cleared): C follows B into its own network.
    nodes[b] = Node(b, OTHER, None, None)
    assert effective_root(c, nodes) == b


def test_a_cycle_never_loops() -> None:
    a, b = _ids(2)
    nodes = {a: Node(a, OTHER, b, None), b: Node(b, OTHER, a, None)}
    assert effective_root(a, nodes) in (a, b)


def test_unchanged_forks_are_counted_and_the_head_is_a_placeholder_when_gone() -> None:
    a, b, c = _ids(3)
    nodes = {a: Node(a, OTHER, None, None), b: Node(b, OTHER, a, a), c: Node(c, OTHER, a, a)}
    when = {b: datetime(2026, 1, 2, tzinfo=UTC), c: datetime(2026, 1, 1, tzinfo=UTC)}
    changed = {b: False, c: False}
    (net,) = group_networks(
        [b, c], nodes, VIEWER, id_of=lambda i: i, shared_at=when.get, own_changes=changed.__getitem__
    )
    assert net.head is None
    assert net.head_state == "unavailable"
    assert net.last_shared == c
    assert net.unchanged_forks == 1
    placed = placements([net], lambda i: i)
    assert set(placed) == {c}
    assert placed[c].role == "last_shared"

    changed[b] = True
    (net,) = group_networks(
        [a, b, c], nodes, VIEWER, id_of=lambda i: i, shared_at=when.get, own_changes=changed.__getitem__
    )
    assert net.head == a
    assert net.forks == [b]
    assert net.unchanged_forks == 1
    assert net.last_shared is None


def test_the_viewers_own_original_heads_its_network() -> None:
    a, b = _ids(2)
    nodes = {a: Node(a, VIEWER, None, None), b: Node(b, OTHER, a, a)}
    (net,) = group_networks(
        [b], nodes, VIEWER, id_of=lambda i: i, shared_at=lambda _: None, own_changes=lambda _: True
    )
    assert net.head_state == "own"
    assert net.forks == [b]


def test_an_unchanged_fork_of_the_viewers_own_original_stays_out() -> None:
    # Regression: the owner saw their own unchanged fork as "last shared version" of an original they hold.
    a, b = _ids(2)
    nodes = {a: Node(a, VIEWER, None, None), b: Node(b, OTHER, a, a)}
    (net,) = group_networks(
        [b], nodes, VIEWER, id_of=lambda i: i, shared_at=lambda _: None, own_changes=lambda _: False
    )
    assert net.last_shared is None
    assert net.unchanged_forks == 1
    assert placements([net], lambda i: i) == {}
