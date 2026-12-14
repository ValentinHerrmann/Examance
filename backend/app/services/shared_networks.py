"""Fork networks of shared exercise groups and criterion sheets (issue #251): which shared items a viewer's shared view lists and where. Exams build theirs in routers/exam_sharing.py. Reads only."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.criterion_sheet import CriterionSheet
from app.models.exercise import Exercise
from app.models.teacher import Teacher
from app.schemas.fork_network import NetworkInfo
from app.services import criterion_sheets as sheets
from app.services import exercise_sharing as ex_sharing
from app.services import fork_network

SHEET_NETWORK = fork_network.Columns(
    id=CriterionSheet.id,
    teacher_id=CriterionSheet.teacher_id,
    parent=CriterionSheet.copied_from_id,
    root=CriterionSheet.network_root_id,
)


@dataclass
class _Item:
    id: uuid.UUID
    shared_at: datetime | None
    changed: bool = False


@dataclass
class SharedView:
    """The listed items with their network info; items in *hidden* (unchanged forks) stay out."""

    info: dict[uuid.UUID, NetworkInfo] = field(default_factory=dict)
    hidden: set[uuid.UUID] = field(default_factory=set)


def _view(
    items: list[_Item],
    nodes: dict[uuid.UUID, fork_network.Node],
    viewer: Teacher,
    emails: dict[uuid.UUID, str],
) -> SharedView:
    networks = fork_network.group_networks(
        items,
        nodes,
        viewer.id,
        id_of=lambda i: i.id,
        shared_at=lambda i: i.shared_at,
        own_changes=lambda i: i.changed,
    )
    placed = fork_network.placements(networks, lambda i: i.id)
    view = SharedView(hidden={i.id for i in items} - placed.keys())
    for item_id, place in placed.items():
        parent = nodes[item_id].parent_id if item_id in nodes else None
        view.info[item_id] = NetworkInfo(
            root_id=place.root_id,
            role=place.role,
            head_state=place.head_state,
            unchanged_forks=place.unchanged_forks,
            forked_from_email=emails.get(parent) if parent else None,
        )
    return view


async def exercise_group_view(viewer: Teacher, db: AsyncSession) -> SharedView:
    """Networks of the exercise groups shared with *viewer*; a fork group counts as changed when a row differs from its sync point or was added to it."""
    found = (
        await db.execute(
            select(Exercise.exercise_group_id, Teacher.email, func.min(Exercise.shared_at))
            .join(Teacher, Teacher.id == Exercise.teacher_id)
            .where(ex_sharing.shared_with_clause(viewer), Exercise.exercise_group_id.is_not(None))
            .group_by(Exercise.exercise_group_id, Teacher.email)
        )
    ).tuples().all()
    if not found:
        return SharedView()
    items = {gid: _Item(gid, at) for gid, _, at in found if gid is not None}
    emails = {gid: email for gid, email, _ in found if gid is not None}
    nodes = await fork_network.load_nodes(db, ex_sharing.GROUP_NETWORK, items)
    forks = [gid for gid in items if gid in nodes and nodes[gid].parent_id is not None]
    if forks:
        rows = list(
            await db.scalars(
                select(Exercise).where(
                    Exercise.exercise_group_id.in_(forks), ex_sharing.shared_with_clause(viewer)
                )
            )
        )
        digests = await ex_sharing.resource_digests([r.id for r in rows], db)
        for row in rows:
            fp = ex_sharing.content_fingerprint(row, digests.get(row.id, []))
            if row.copied_from_exercise_id is None or fp != row.synced_fingerprint:
                items[row.exercise_group_id].changed = True  # type: ignore[index]
    return _view(list(items.values()), nodes, viewer, emails)


async def criterion_sheet_view(viewer: Teacher, db: AsyncSession) -> SharedView:
    """Networks of the criterion sheets shared with *viewer*; sheets never name their owners."""
    rows = list(await db.scalars(select(CriterionSheet).where(sheets.shared_with_clause(viewer))))
    if not rows:
        return SharedView()
    items = [
        _Item(
            r.id,
            # Sheets keep no share date; creation is the stable stand-in (the last edit would reorder forks).
            r.created_at,
            r.copied_from_id is not None and sheets.fingerprint(r.content) != r.synced_fingerprint,
        )
        for r in rows
    ]
    nodes = await fork_network.load_nodes(db, SHEET_NETWORK, [r.id for r in rows])
    return _view(items, nodes, viewer, {})
