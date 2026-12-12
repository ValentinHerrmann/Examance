"""Fork networks (issue #251, docs/dev/exam_sharing.md): which shared exams, exercise groups and criterion sheets belong together, and how the shared view groups them. Pure reads: parent chains and roots are computed in memory, never written to another account's row."""
from __future__ import annotations

import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

# Deepest parent chain followed; deeper chains are cut there (fails closed: a smaller network).
MAX_DEPTH = 64


@dataclass(frozen=True)
class Node:
    """One item's place in its network: owner, direct parent and the root stored at fork time."""

    id: uuid.UUID
    teacher_id: uuid.UUID | None
    parent_id: uuid.UUID | None
    stored_root: uuid.UUID | None


@dataclass(frozen=True)
class Columns:
    """The id, owner, parent and stored-root columns of one shareable kind."""

    id: InstrumentedAttribute[Any]
    teacher_id: InstrumentedAttribute[Any]
    parent: InstrumentedAttribute[Any]
    root: InstrumentedAttribute[Any]


async def load_nodes(
    db: AsyncSession, cols: Columns, start: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Node]:
    """*start* and every ancestor that still exists, one query per level; only ids and pointers are read."""
    nodes: dict[uuid.UUID, Node] = {}
    wanted = set(start)
    for _ in range(MAX_DEPTH):
        wanted -= nodes.keys()
        if not wanted:
            break
        rows = (
            await db.execute(
                select(cols.id, cols.teacher_id, cols.parent, cols.root).where(
                    cols.id.in_(wanted)
                )
            )
        ).all()
        for row_id, teacher_id, parent, root in rows:
            nodes[row_id] = Node(row_id, teacher_id, parent, root)
        wanted = {n.parent_id for n in nodes.values() if n.parent_id is not None}
    return nodes


def effective_root(item_id: uuid.UUID, nodes: dict[uuid.UUID, Node]) -> uuid.UUID:
    """Follow existing parents; where the chain is cut (a deleted or unknown parent) the stored root, else the missing parent's id, keeps the network together."""
    current = nodes.get(item_id)
    if current is None:
        return item_id
    seen = {item_id}
    for _ in range(MAX_DEPTH):
        parent = current.parent_id
        if parent is None:
            return current.id
        nxt = nodes.get(parent)
        if nxt is None:
            return current.stored_root or parent
        if nxt.id in seen:
            return current.id
        seen.add(nxt.id)
        current = nxt
    return current.id


def fork_root(parent_id: uuid.UUID, nodes: dict[uuid.UUID, Node]) -> uuid.UUID:
    """The root a new fork of *parent_id* stores: the parent's effective root."""
    return effective_root(parent_id, nodes)


HeadState = Literal["shared", "own", "unavailable"]


@dataclass
class Network[T]:
    """One entry of a shared view: its head (the original, when shared with the viewer), the forks with own changes, and how many unchanged forks were folded away."""

    root_id: uuid.UUID
    head_state: HeadState
    head: T | None = None
    forks: list[T] = field(default_factory=list)
    unchanged_forks: int = 0
    # Offered only when the original is gone (not the viewer's own) and no fork has own changes: the earliest-shared unchanged fork.
    last_shared: T | None = None


def _share_order(at: datetime | None, item_id: uuid.UUID) -> tuple[bool, float, str]:
    return (at is None, at.timestamp() if at else 0.0, str(item_id))


def group_networks[T](
    items: Sequence[T],
    nodes: dict[uuid.UUID, Node],
    viewer_id: uuid.UUID,
    *,
    id_of: Callable[[T], uuid.UUID],
    shared_at: Callable[[T], datetime | None],
    own_changes: Callable[[T], bool],
) -> list[Network[T]]:
    """Group the *items* shared with the viewer by network, in first-seen order of *items*."""
    by_root: dict[uuid.UUID, list[T]] = {}
    for item in items:
        by_root.setdefault(effective_root(id_of(item), nodes), []).append(item)
    out: list[Network[T]] = []
    for root, members in by_root.items():
        head = next((m for m in members if id_of(m) == root), None)
        root_node = nodes.get(root)
        state: HeadState = "unavailable"
        if head is not None:
            state = "shared"
        elif root_node is not None and root_node.teacher_id == viewer_id:
            state = "own"
        net: Network[T] = Network(root_id=root, head_state=state, head=head)
        rest = [m for m in members if m is not head]
        net.forks = [m for m in rest if own_changes(m)]
        unchanged = [m for m in rest if not own_changes(m)]
        net.unchanged_forks = len(unchanged)
        if state == "unavailable" and not net.forks and unchanged:
            net.last_shared = min(unchanged, key=lambda m: _share_order(shared_at(m), id_of(m)))
            net.unchanged_forks -= 1
        out.append(net)
    return out


@dataclass(frozen=True)
class Placement:
    """Where one visible item sits in the shared view; the API's `NetworkInfo` without the e-mail."""

    root_id: uuid.UUID
    role: Literal["head", "fork", "last_shared"]
    head_state: HeadState
    unchanged_forks: int


def placements[T](
    networks: Iterable[Network[T]], id_of: Callable[[T], uuid.UUID]
) -> dict[uuid.UUID, Placement]:
    """The items a shared view lists; an unchanged fork has none and stays out."""
    out: dict[uuid.UUID, Placement] = {}
    for net in networks:
        def place(item: T, role: Literal["head", "fork", "last_shared"], n: Network[T] = net) -> None:
            out[id_of(item)] = Placement(n.root_id, role, n.head_state, n.unchanged_forks)

        if net.head is not None:
            place(net.head, "head")
        for fork in net.forks:
            place(fork, "fork")
        if net.last_shared is not None:
            place(net.last_shared, "last_shared")
    return out
