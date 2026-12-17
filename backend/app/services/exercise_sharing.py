"""Exercise sharing (issue #65): who may read a foreign exercise, copying, and resyncing copies. The only place that decides visibility. A foreign row is never linked into an exam, only copied, and a resync only adds versions: an owner's edit or deletion never reaches a recipient's exams."""
from __future__ import annotations

import copy
import json
import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.errors import api_error
from app.models.exam_exercise import ExamExercise
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_resource import ExerciseResource
from app.models.teacher import Teacher
from app.services import fork_network
from app.services.latex_score import parse_exercise_score
from app.services.tokens import sha256_hex

# A group's place among the forks of one original (issue #251): parent and stored root, no FKs.
GROUP_NETWORK = fork_network.Columns(
    id=ExerciseGroup.id,
    teacher_id=ExerciseGroup.teacher_id,
    parent=ExerciseGroup.source_group_id,
    root=ExerciseGroup.network_root_group_id,
)


def owner_may_share(owner_id: InstrumentedAttribute[Any]) -> ColumnElement[bool]:
    """The shared row's owner (*owner_id*, e.g. `Exercise.teacher_id`) is approved, has the sharing switch on and has not paused; the one owner gate of every shared kind."""
    # Correlate on the shared row's table only: a caller that also joins teachers must not empty this subquery.
    return (
        select(Teacher.id)
        .where(
            Teacher.id == owner_id,
            Teacher.allow_exercise_sharing.is_(True),
            Teacher.sharing_paused.is_(False),
            Teacher.approved_at.is_not(None),
        )
        .correlate(owner_id.class_)
        .exists()
    )


def shared_with_clause(viewer: Teacher) -> ColumnElement[bool]:
    """Rows another account shared and *viewer* may see: current library rows with code whose owner may share (`owner_may_share`). Checked per query (fails closed)."""
    if not viewer.allow_exercise_sharing:
        return false()
    return and_(
        Exercise.is_public.is_(True),
        Exercise.is_current.is_(True),
        Exercise.code_withheld.is_(False),
        Exercise.exam_id.is_(None),
        # Kept exercises of a deleted account are ownerless and visible to no one.
        Exercise.teacher_id.is_not(None),
        Exercise.teacher_id != viewer.id,
        owner_may_share(Exercise.teacher_id),
    )


def readable_clause(viewer: Teacher) -> ColumnElement[bool]:
    """Rows *viewer* may read: their own, shared with them, or placed in an exam shared with them (issue #251). Never use it for writes or links."""
    # Local import: exam sharing builds on this module.
    from app.services.exam_sharing import shared_exam_ids

    exams = shared_exam_ids(viewer)
    in_shared_exam = or_(
        Exercise.id.in_(select(ExamExercise.exercise_id).where(ExamExercise.exam_id.in_(exams))),
        Exercise.exam_id.in_(exams),
    )
    return or_(Exercise.teacher_id == viewer.id, shared_with_clause(viewer), in_shared_exam)


def set_shared(rows: Iterable[Exercise], shared: bool) -> None:
    """Flip the share state of *rows*; `shared_at` marks when consent was given."""
    shared_at = datetime.now(UTC) if shared else None
    for row in rows:
        if row.is_public != shared:
            row.is_public = shared
            row.shared_at = shared_at


async def share_group(
    group: ExerciseGroup, teacher: Teacher, db: AsyncSession, shared: bool
) -> list[Exercise]:
    """Share or stop sharing every own library row with code of *group*; a fork may be shared like own work (issue #251). Returns the rows."""
    rows = list(
        await db.scalars(
            select(Exercise).where(
                Exercise.exercise_group_id == group.id,
                Exercise.teacher_id == teacher.id,
                Exercise.exam_id.is_(None),
                Exercise.code_withheld.is_(False),
            )
        )
    )
    set_shared(rows, shared)
    group.share_asked_at = group.share_asked_at or datetime.now(UTC)
    return rows


async def group_fully_shared(group: ExerciseGroup, teacher: Teacher, db: AsyncSession) -> bool:
    """Whether every own library row with code of *group* is already shared."""
    unshared = await db.scalar(
        select(Exercise.id).where(
            Exercise.exercise_group_id == group.id,
            Exercise.teacher_id == teacher.id,
            Exercise.exam_id.is_(None),
            Exercise.code_withheld.is_(False),
            Exercise.is_public.is_(False),
        ).limit(1)
    )
    return unshared is None


# --- Content ---------------------------------------------------------------

# : What a copy, a resync and a proposal carry, and what `content_fingerprint` covers besides file : digests. Every other `Exercise` column is identity, placement, share state or provenance of one : account's row; a test fails when a new column is classified as neither.
EXERCISE_CONTENT_FIELDS = (
    "latex_body",
    "max_points",
    "question_type",
    "correct_answers",
    "penalty",
    "latex_title",
)


def content_of(src: Exercise | ExerciseContribution) -> dict[str, object]:
    """The content fields of *src* as keyword arguments. The answer key is copied, so the new row never shares a mutable dict with its source."""
    return {name: copy.deepcopy(getattr(src, name)) for name in EXERCISE_CONTENT_FIELDS}


# --- Fingerprints ---------------------------------------------------------

ResourceDigest = tuple[str, str, str]  # (filename, mime_type, content sha256)



async def resource_digests(
    exercise_ids: Iterable[uuid.UUID], db: AsyncSession
) -> dict[uuid.UUID, list[ResourceDigest]]:
    """Per exercise, its resources as digests. Rows not hashed yet (older than 0032's backfill) are hashed in memory only: the rows may belong to another account, so never write them."""
    ids = list(dict.fromkeys(exercise_ids))
    out: dict[uuid.UUID, list[ResourceDigest]] = defaultdict(list)
    if not ids:
        return out
    rows = (
        await db.execute(
            select(
                ExerciseResource.id,
                ExerciseResource.exercise_id,
                ExerciseResource.filename,
                ExerciseResource.mime_type,
                ExerciseResource.content_sha256,
            ).where(ExerciseResource.exercise_id.in_(ids))
        )
    ).all()
    missing = [r.id for r in rows if r.content_sha256 is None]
    filled: dict[uuid.UUID, str] = {}
    if missing:
        for res in (
            await db.execute(select(ExerciseResource).where(ExerciseResource.id.in_(missing)))
        ).scalars():
            filled[res.id] = sha256_hex(res.content)
    for r in rows:
        out[r.exercise_id].append((r.filename, r.mime_type, r.content_sha256 or filled[r.id]))
    return out


def content_fingerprint(ex: Exercise, resources: Sequence[ResourceDigest]) -> str:
    """SHA-256 of what a resync carries over. Name, topic, grade, subject and variant key are the recipient's own organisation and deliberately left out."""
    payload = {
        "latex_body": ex.latex_body or "",
        "question_type": ex.question_type,
        "correct_answers": ex.correct_answers,
        "penalty": float(ex.penalty or 0.0),
        "max_points": float(ex.max_points or 0.0),
        "resources": sorted([list(r) for r in resources]),
    }
    # Only when on, so fingerprints from before the switch (#470) stay valid.
    if ex.latex_title:
        payload["latex_title"] = True
    data = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return sha256_hex(data.encode("utf-8"))


# --- Copying --------------------------------------------------------------


def file_fields(f: ExerciseResource | ExerciseContributionResource) -> dict[str, object]:
    """The five fields a copied file carries (copies, proposal snapshots, accepts)."""
    return {
        "filename": f.filename,
        "mime_type": f.mime_type,
        "byte_size": f.byte_size,
        "content": f.content,
        "content_sha256": f.content_sha256 or sha256_hex(f.content),
    }


async def copy_resources(source_id: uuid.UUID, target_id: uuid.UUID, db: AsyncSession) -> None:
    """Duplicate every resource of *source_id* onto *target_id* (versions, variants, copies)."""
    rows = (
        (
            await db.execute(
                select(ExerciseResource).where(ExerciseResource.exercise_id == source_id)
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        db.add(ExerciseResource(exercise_id=target_id, **file_fields(row)))
    if rows:
        await db.flush()


def next_version(old: Exercise, **content: object) -> Exercise:
    """The row that supersedes *old*: version + 1, same owner, group, variant, share state and provenance; *content* overrides fields. *old* stays as history, so exams linking it keep it."""
    old.is_current = False
    fields: dict[str, object] = {
        "teacher_id": old.teacher_id,
        "name": old.name,
        "topic_tag": old.topic_tag,
        "grade": old.grade,
        "subject": old.subject,
        "version": old.version + 1,
        "exercise_group_id": old.exercise_group_id,
        "variant_key": old.variant_key,
        "is_current": True,
        "is_public": old.is_public,
        "shared_at": old.shared_at,
        "copied_from_exercise_id": old.copied_from_exercise_id,
        "synced_fingerprint": old.synced_fingerprint,
        **content_of(old),
    }
    fields.update(content)
    return Exercise(**fields)


async def shared_group_rows(
    source: Exercise, viewer: Teacher, db: AsyncSession
) -> list[Exercise]:
    """The current shared rows of *source*'s group that *viewer* may see."""
    if source.exercise_group_id is None:
        return [source]
    rows = (
        await db.execute(
            select(Exercise)
            .where(
                Exercise.exercise_group_id == source.exercise_group_id,
                shared_with_clause(viewer),
            )
            .order_by(Exercise.variant_key.asc(), Exercise.version.desc())
        )
    ).scalars()
    return list(rows)


async def copy_shared_group(
    source: Exercise, viewer: Teacher, db: AsyncSession
) -> tuple[ExerciseGroup, list[Exercise]]:
    """Fork *source*'s shared group into a new private group of *viewer*, linked to it for resync and placed in its network."""
    sources = await shared_group_rows(source, viewer, db)
    root = None
    if source.exercise_group_id is not None:
        nodes = await fork_network.load_nodes(db, GROUP_NETWORK, [source.exercise_group_id])
        root = fork_network.fork_root(source.exercise_group_id, nodes)
    digests = await resource_digests([s.id for s in sources], db)
    group = ExerciseGroup(
        teacher_id=viewer.id,
        name=source.name or "Untitled Group",
        topic_tag=source.topic_tag,
        grade=source.grade,
        subject=source.subject,
        source_group_id=source.exercise_group_id,
        network_root_group_id=root,
        copied_at=datetime.now(UTC),
    )
    db.add(group)
    await db.flush()
    created: list[Exercise] = []
    for src in sources:
        row = Exercise(
            teacher_id=viewer.id,
            name=group.name,
            topic_tag=group.topic_tag,
            grade=group.grade,
            subject=group.subject,
            version=1,
            exercise_group_id=group.id,
            variant_key=src.variant_key,
            is_current=True,
            copied_from_exercise_id=src.id,
            synced_fingerprint=content_fingerprint(src, digests.get(src.id, [])),
            **content_of(src),
        )
        db.add(row)
        await db.flush()
        await copy_resources(src.id, row.id, db)
        created.append(row)
    return group, created


async def duplicate_own_group(
    source: Exercise, teacher: Teacher, db: AsyncSession
) -> tuple[ExerciseGroup, list[Exercise]]:
    """Copy the current rows of *source*'s own group into a new private group (issue #121): a new original, without resync link; a duplicate of a fork keeps `copied_at` as a note."""
    sources: list[Exercise] = [source]
    origin: ExerciseGroup | None = None
    if source.exercise_group_id is not None:
        origin = await db.get(ExerciseGroup, source.exercise_group_id)
        sources = list(
            (
                await db.execute(
                    select(Exercise)
                    .where(
                        Exercise.exercise_group_id == source.exercise_group_id,
                        Exercise.teacher_id == teacher.id,
                        Exercise.is_current.is_(True),
                    )
                    .order_by(Exercise.variant_key.asc())
                )
            ).scalars()
        ) or [source]
    was_copied = (origin is not None and origin.copied_at is not None) or any(
        s.copied_from_exercise_id for s in sources
    )
    base = origin or source
    group = ExerciseGroup(
        teacher_id=teacher.id,
        name=f"{base.name or 'Untitled Group'} (Kopie)"[:200],
        topic_tag=base.topic_tag,
        grade=base.grade,
        subject=base.subject,
        copied_at=datetime.now(UTC) if was_copied else None,
    )
    db.add(group)
    await db.flush()
    created: list[Exercise] = []
    for src in sources:
        row = Exercise(
            teacher_id=teacher.id,
            name=group.name,
            topic_tag=group.topic_tag,
            grade=group.grade,
            subject=group.subject,
            version=1,
            exercise_group_id=group.id,
            variant_key=src.variant_key,
            is_current=True,
            code_withheld=src.code_withheld,
            **content_of(src),
        )
        db.add(row)
        await db.flush()
        await copy_resources(src.id, row.id, db)
        created.append(row)
    return group, created


# --- Sync status and resync -----------------------------------------------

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


def new_variant_row(group: ExerciseGroup, sibling: Exercise | None, **content: object) -> Exercise:
    """Version 1 of a new variant in *group*; it joins the group's share state like one made in the editor. *content* carries variant key, LaTeX, answers and provenance."""
    shared = bool(sibling and sibling.is_public)
    fields: dict[str, object] = {
        "teacher_id": group.teacher_id,
        "name": group.name,
        "topic_tag": group.topic_tag,
        "grade": group.grade,
        "subject": group.subject,
        "version": 1,
        "exercise_group_id": group.id,
        "is_current": True,
        "is_public": shared,
        "shared_at": sibling.shared_at if sibling and shared else None,
    }
    fields.update(content)
    return Exercise(**fields)


def edited_content(base: dict[str, object], latex_body: str | None) -> dict[str, object]:
    """*base* content with the user's edited LaTeX (points follow it); None keeps *base*."""
    if latex_body is None:
        return base
    points = parse_exercise_score(latex_body) if latex_body.strip() else base["max_points"]
    return {**base, "latex_body": latex_body, "max_points": points}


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
