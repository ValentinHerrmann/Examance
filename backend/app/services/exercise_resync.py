"""Sync status and resync of an exercise group fork with its source group (docs/dev/exercise_sharing.md)."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.models.teacher import Teacher

# A group's place among the forks of one original (issue #251): parent and stored root, no FKs.
from app.services.exercise_sharing import (
    ResourceDigest,
    content_fingerprint,
    content_of,
    copy_resources,
    edited_content,
    new_variant_row,
    next_version,
    resource_digests,
    shared_with_clause,
)

SyncState = Literal["up_to_date", "update_available", "source_unavailable"]


@dataclass
class VariantPlan:
    source: Exercise | None
    own: Exercise | None
    source_fingerprint: str | None = None
    # "local": a variant the recipient added to the copy; it can be proposed to the original.
    kind: Literal["changed", "new", "unchanged", "removed", "local"] = "unchanged"
    locally_modified: bool = False


@dataclass
class GroupPlan:
    group: ExerciseGroup
    state: SyncState
    variants: list[VariantPlan] = field(default_factory=list)

    @property
    def locally_modified(self) -> bool:
        return any(v.locally_modified for v in self.variants)

    def count(self, kind: str) -> int:
        return sum(1 for v in self.variants if v.kind == kind)

    @property
    def applicable(self) -> list[VariantPlan]:
        return [v for v in self.variants if v.kind in ("changed", "new")]


_Lineage = dict[uuid.UUID, tuple[uuid.UUID | None, str | None]]
_Digests = dict[uuid.UUID, list[ResourceDigest]]


async def _load_plan_inputs(
    viewer: Teacher, db: AsyncSession, groups: list[ExerciseGroup]
) -> tuple[list[Exercise], list[Exercise], _Lineage, _Digests]:
    """The viewer's current rows, the readable source rows, the copies' lineage and the resource digests."""
    own_rows = list(
        (
            await db.execute(
                select(Exercise).where(
                    Exercise.teacher_id == viewer.id,
                    Exercise.exercise_group_id.in_([g.id for g in groups]),
                    Exercise.is_current.is_(True),
                )
            )
        ).scalars()
    )
    source_rows = list(
        (
            await db.execute(
                select(Exercise).where(
                    Exercise.exercise_group_id.in_(
                        [g.source_group_id for g in groups if g.source_group_id]
                    ),
                    shared_with_clause(viewer),
                )
            )
        ).scalars()
    )
    # Where each copy came from, to match a variant whose source has a newer version since.
    lineage_ids = [r.copied_from_exercise_id for r in own_rows if r.copied_from_exercise_id]
    lineage = {
        row.id: (row.exercise_group_id, row.variant_key)
        for row in (
            await db.execute(
                select(Exercise.id, Exercise.exercise_group_id, Exercise.variant_key).where(
                    Exercise.id.in_(lineage_ids)
                )
            )
        ).all()
    }
    digests = await resource_digests([r.id for r in own_rows + source_rows], db)
    return own_rows, source_rows, lineage, digests


def _fp(row: Exercise, digests: _Digests) -> str:
    return content_fingerprint(row, digests.get(row.id, []))


def _plan_source_variant(
    src: Exercise,
    mine: list[Exercise],
    added: list[Exercise],
    matched: set[uuid.UUID],
    lineage: _Lineage,
    digests: _Digests,
) -> VariantPlan:
    """How the viewer's copy relates to one source variant; records the matched copy row in *matched*."""
    own = _match(src, mine, matched, lineage)
    fp = _fp(src, digests)
    if own is None:
        # A variant the recipient added with the same content (an accepted proposal) is it.
        own = next((r for r in added if _fp(r, digests) == fp), None)
        if own is not None:
            added.remove(own)
    variant = VariantPlan(source=src, own=own, source_fingerprint=fp)
    if own is None:
        variant.kind = "new"
    else:
        matched.add(own.id)
        current = _fp(own, digests)
        if current == fp:
            _mark_synced(own, src, fp)
        variant.locally_modified = current != own.synced_fingerprint
        variant.kind = "unchanged" if fp == own.synced_fingerprint else "changed"
    return variant


def _plan_one_group(
    group: ExerciseGroup,
    own_rows: list[Exercise],
    source_rows: list[Exercise],
    lineage: _Lineage,
    digests: _Digests,
) -> GroupPlan:
    mine = [r for r in own_rows if r.exercise_group_id == group.id and r.copied_from_exercise_id]
    added = [
        r for r in own_rows if r.exercise_group_id == group.id and not r.copied_from_exercise_id
    ]
    theirs = [r for r in source_rows if r.exercise_group_id == group.source_group_id]
    plan = GroupPlan(group=group, state="source_unavailable" if not theirs else "up_to_date")
    matched: set[uuid.UUID] = set()
    for src in theirs:
        plan.variants.append(_plan_source_variant(src, mine, added, matched, lineage, digests))
    for own in added:
        plan.variants.append(VariantPlan(source=None, own=own, kind="local"))
    for own in mine:
        if own.id not in matched:
            plan.variants.append(
                VariantPlan(
                    source=None,
                    own=own,
                    kind="removed",
                    locally_modified=_fp(own, digests) != own.synced_fingerprint,
                )
            )
    if theirs and plan.applicable:
        plan.state = "update_available"
    return plan


async def plan_groups(
    viewer: Teacher, db: AsyncSession, group_id: uuid.UUID | None = None, *, lock: bool = False
) -> list[GroupPlan]:
    """Compare *viewer*'s linked groups (or one of them) with their sources. Writers pass *lock*: the group row lock serializes them, so two cannot both version the same current row."""
    query = select(ExerciseGroup).where(
        ExerciseGroup.teacher_id == viewer.id, ExerciseGroup.source_group_id.is_not(None)
    )
    if group_id is not None:
        query = query.where(ExerciseGroup.id == group_id)
    if lock:
        query = query.with_for_update()
    groups = list((await db.execute(query)).scalars())
    if not groups:
        return []

    own_rows, source_rows, lineage, digests = await _load_plan_inputs(viewer, db, groups)
    return [_plan_one_group(g, own_rows, source_rows, lineage, digests) for g in groups]


async def plan_group(
    viewer: Teacher, db: AsyncSession, group_id: uuid.UUID, *, lock: bool = False
) -> GroupPlan:
    """The plan of one of *viewer*'s linked groups; 404 if it is not one."""
    plans = await plan_groups(viewer, db, group_id, lock=lock)
    if not plans:
        raise api_error(404, "Exercise group not found", "ERR_EXERCISE_GROUP_NOT_FOUND")
    return plans[0]


def _mark_synced(own: Exercise, src: Exercise, fp: str) -> None:
    """Content equal to the source means in sync (e.g. a proposal accepted unchanged): advance the sync point. Provenance only, on the copy owner's own row in their own request."""
    if own.synced_fingerprint != fp or own.copied_from_exercise_id != src.id:
        own.synced_fingerprint = fp
        own.copied_from_exercise_id = src.id


def _match(
    src: Exercise,
    mine: list[Exercise],
    taken: set[uuid.UUID],
    lineage: dict[uuid.UUID, tuple[uuid.UUID | None, str | None]],
) -> Exercise | None:
    """The copy row that tracks *src*: same source row, else a row copied from an earlier version of the same source variant, else (lineage gone) the same variant key."""
    free = [r for r in mine if r.id not in taken]
    for row in free:
        if row.copied_from_exercise_id == src.id:
            return row
    for row in free:
        origin = lineage.get(row.copied_from_exercise_id) if row.copied_from_exercise_id else None
        if origin == (src.exercise_group_id, src.variant_key):
            return row
    for row in free:
        if row.copied_from_exercise_id not in lineage and row.variant_key == src.variant_key:
            return row
    return None


class ResyncConflict(HTTPException):
    """The source changed after the preview the client reviewed."""

    def __init__(self) -> None:
        super().__init__(
            409,
            "The original changed meanwhile; review the update again.",
            headers={"code": "ERR_SHARE_SOURCE_CHANGED"},
        )


async def apply_resync(
    plan: GroupPlan,
    reviewed: dict[uuid.UUID, str],
    db: AsyncSession,
    overrides: dict[uuid.UUID, str] | None = None,
) -> list[Exercise]:
    """Take over the *reviewed* variants (source row id -> fingerprint the user saw; a subset is fine, the rest stays pending). Compare-and-set per variant. *overrides* holds edited LaTeX. Never updates a row in place: changes become new versions."""
    overrides = overrides or {}
    applicable = {v.source.id: (v, v.source) for v in plan.applicable if v.source}
    if not reviewed or any(
        sid not in applicable or applicable[sid][0].source_fingerprint != fp
        for sid, fp in reviewed.items()
    ):
        raise ResyncConflict
    if not set(overrides) <= set(reviewed):
        raise ResyncConflict
    sibling = next((v.own for v in plan.variants if v.own is not None), None)
    created: list[Exercise] = []
    for sid in reviewed:
        variant, src = applicable[sid]
        content = edited_content(content_of(src), overrides.get(sid))
        if variant.own is not None:
            row = next_version(
                variant.own,
                copied_from_exercise_id=src.id,
                synced_fingerprint=variant.source_fingerprint,
                **content,
            )
        else:
            row = new_variant_row(
                plan.group,
                sibling,
                variant_key=src.variant_key,
                copied_from_exercise_id=src.id,
                synced_fingerprint=variant.source_fingerprint,
                **content,
            )
        db.add(row)
        await db.flush()
        await copy_resources(src.id, row.id, db)
        created.append(row)
    return created
