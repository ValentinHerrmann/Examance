"""Exam sharing and forks (issue #251, docs/dev/exam_sharing.md): who may read a foreign exam, its fingerprint, forking it and resyncing a fork. The only place that decides who reads a foreign exam. A foreign exam is only read; forking copies it, and its exercises, into own rows."""
from __future__ import annotations

import copy
import hashlib
import json
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any, Literal

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, and_, delete, false, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_score import ExerciseScore
from app.models.logo import ExamLogo
from app.models.scan_submission import ScanSubmission
from app.models.teacher import Teacher
from app.services import exercise_sharing as ex_sharing
from app.services import fork_network
from app.services.exam_copy import (
    EXAM_HEADER_FIELDS,
    ExamStructure,
    KeptLink,
    KeyMapper,
    VersionSpec,
    apply_structure,
    clone_exam_structure,
    copy_logo_override,
    relink_kept,
    structure_of,
)
from app.services.exam_merge import LOGO_FIELD, merge_structure, rekey
from app.services.exam_queries import (
    ExerciseRow,
    fetch_exercises_for_exams,
    fetch_mc_groups_for_exams,
)
from app.services.exam_versions import fetch_versions_for_exams, versions_with_results

# What a fork carries and the fingerprint covers besides the structure; every other `Exam` column is identity, results, share state, provenance or the owner's organisation (a test classifies each).
EXAM_CONTENT_FIELDS = ("title", *EXAM_HEADER_FIELDS, "extra_notes")

EXAM_NETWORK = fork_network.Columns(
    id=Exam.id, teacher_id=Exam.teacher_id, parent=Exam.copied_from_exam_id, root=Exam.network_root_id
)


def owner_may_share() -> ColumnElement[bool]:
    """The exam's owner is approved, may share and has not paused. Correlated on exams only."""
    return (
        select(Teacher.id)
        .where(
            Teacher.id == Exam.teacher_id,
            Teacher.allow_exercise_sharing.is_(True),
            Teacher.sharing_paused.is_(False),
            Teacher.approved_at.is_not(None),
        )
        .correlate(Exam)
        .exists()
    )


def shared_with_clause(viewer: Teacher) -> ColumnElement[bool]:
    """Exams another account shared and *viewer* may see; same gates as exercises. Checked per query (fails closed)."""
    if not viewer.allow_exercise_sharing:
        return false()
    return and_(
        Exam.is_public.is_(True),
        Exam.deleted_at.is_(None),
        Exam.teacher_id != viewer.id,
        owner_may_share(),
    )


def shared_exam_ids(viewer: Teacher) -> Any:
    """Subquery of the exam ids shared with *viewer*; read-only use (exercise_sharing.readable_clause)."""
    return select(Exam.id).where(shared_with_clause(viewer))


def not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Exam not found.",
        headers={"code": "ERR_EXAM_NOT_FOUND"},
    )


async def shared_exam(db: AsyncSession, viewer: Teacher, exam_id: uuid.UUID) -> Exam:
    """A foreign exam shared with *viewer*; 404 for anything else, existing or not."""
    row = await db.scalar(select(Exam).where(Exam.id == exam_id, shared_with_clause(viewer)))
    if row is None:
        raise not_found()
    return row


# --- Fingerprints ---------------------------------------------------------


@dataclass
class ExamParts:
    """An exam with its structure, loaded once for fingerprints, views and copies."""

    exam: Exam
    rows: list[ExerciseRow]
    groups: list[ExamMcGroup]
    versions: list[ExamVersion]
    logo: ExamLogo | None
    fingerprints: dict[uuid.UUID, str] = field(default_factory=dict)


async def load_parts(exams: Sequence[Exam], db: AsyncSession) -> dict[uuid.UUID, ExamParts]:
    """Every listed exam's structure and exercise fingerprints, one query per table. Reads only."""
    ids = [e.id for e in exams]
    rows = await fetch_exercises_for_exams(ids, db)
    groups = await fetch_mc_groups_for_exams(ids, db)
    versions = await fetch_versions_for_exams(ids, db)
    logos = {
        logo.exam_id: logo
        for logo in await db.scalars(select(ExamLogo).where(ExamLogo.exam_id.in_(ids)))
    } if ids else {}
    exercises = {row[0].id: row[0] for by_exam in rows.values() for row in by_exam}
    digests = await ex_sharing.resource_digests(exercises, db)
    fps = {eid: ex_sharing.content_fingerprint(ex, digests.get(eid, [])) for eid, ex in exercises.items()}
    return {
        e.id: ExamParts(e, rows[e.id], groups[e.id], versions[e.id], logos.get(e.id), fps)
        for e in exams
    }


def _jsonable(value: object) -> object:
    if isinstance(value, float):
        return round(value, 6)
    return value


def exam_fingerprint(parts: ExamParts) -> str:
    """SHA-256 of what a fork carries: content fields, versions, MC groups, links by position, page breaks and the logo choice. Ids are left out, so an unchanged fork matches its parent."""
    exam = parts.exam
    first = parts.versions[0].label if parts.versions else "A"
    label = {v.id: v.label for v in parts.versions}
    group_key = {g.id: f"{label.get(g.version_id, first)}:{g.order_index}:{g.title}" for g in parts.groups}
    item_key = {**{str(k): f"g:{v}" for k, v in group_key.items()}}
    for ex, *_ in parts.rows:
        item_key[str(ex.id)] = f"x:{parts.fingerprints.get(ex.id, '')}"
    payload = {
        "fields": {name: _jsonable(getattr(exam, name)) for name in EXAM_CONTENT_FIELDS},
        "versions": sorted(
            [
                [v.kind, v.label, v.order_index, v.datum or "",
                 [item_key.get(item, item) for item in v.page_breaks or []]]
                for v in parts.versions
            ],
            key=lambda v: (v[2], v[1]),
        ),
        "groups": sorted([[k, g.scoring_text] for g, k in ((g, group_key[g.id]) for g in parts.groups)]),
        "links": sorted(
            [
                label.get(vid, first) if vid else first,
                order,
                sidx if sidx is not None else -1,
                group_key.get(gid, "") if gid else "",
                parts.fingerprints.get(ex.id, ""),
            ]
            for ex, order, gid, sidx, vid in parts.rows
        ),
        "logo": [parts.logo.mode, ex_sharing.sha256_hex(parts.logo.content or b"")] if parts.logo else None,
    }
    data = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


async def fingerprints_of(exams: Sequence[Exam], db: AsyncSession) -> dict[uuid.UUID, str]:
    return {eid: exam_fingerprint(p) for eid, p in (await load_parts(exams, db)).items()}


# --- Sharing --------------------------------------------------------------


def withheld_exercises(parts: ExamParts) -> list[Exercise]:
    """Linked exercises whose code was withheld: there is nothing to share, so the exam cannot be."""
    seen: dict[uuid.UUID, Exercise] = {}
    for ex, *_ in parts.rows:
        if ex.code_withheld:
            seen[ex.id] = ex
    return list(seen.values())


def withheld_error(rows: Iterable[Exercise]) -> HTTPException:
    """400 naming the exercises as a list, so names with commas or colons reach the dialog intact."""
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail={
            "message": "Exercises without code cannot be shared.",
            "exercises": sorted({r.name or "?" for r in rows}),
        },
        headers={"code": "ERR_EXAM_SHARE_WITHHELD"},
    )


def own_library_groups(parts: ExamParts, teacher: Teacher) -> set[uuid.UUID]:
    """The teacher's own library groups the exam links; only these are shared with it."""
    return {
        ex.exercise_group_id
        for ex, *_ in parts.rows
        if ex.exercise_group_id is not None and ex.teacher_id == teacher.id and ex.exam_id is None
    }


def set_exam_shared(exam: Exam, shared: bool) -> bool:
    """Flip the share state; `shared_at` marks consent. Returns whether it changed."""
    if exam.is_public == shared:
        return False
    exam.is_public = shared
    exam.shared_at = datetime.now(UTC) if shared else None
    exam.share_asked_at = exam.share_asked_at or datetime.now(UTC)
    return True


# --- Forking --------------------------------------------------------------


@dataclass
class ExerciseForker:
    """Turns a parent's exercise into an own row of *viewer*: an unchanged own fork of the same row is reused, else a fork in a fork group per parent group."""

    viewer: Teacher
    db: AsyncSession
    fingerprints: dict[uuid.UUID, str]
    reusable: dict[uuid.UUID, Exercise] = field(default_factory=dict)
    groups: dict[uuid.UUID, ExerciseGroup] = field(default_factory=dict)
    group_nodes: dict[uuid.UUID, fork_network.Node] = field(default_factory=dict)
    # Parent row id -> the teacher's merged LaTeX; such a row is always forked, never reused.
    overrides: dict[uuid.UUID, str] = field(default_factory=dict)

    async def prepare(self, sources: Iterable[Exercise]) -> None:
        srcs = list(sources)
        ids = [s.id for s in srcs]
        if not ids:
            return
        own = list(
            await self.db.scalars(
                select(Exercise).where(
                    Exercise.teacher_id == self.viewer.id,
                    Exercise.is_current.is_(True),
                    Exercise.copied_from_exercise_id.in_(ids),
                )
            )
        )
        digests = await ex_sharing.resource_digests([r.id for r in own], self.db)
        for row in own:
            fp = ex_sharing.content_fingerprint(row, digests.get(row.id, []))
            src_fp = self.fingerprints.get(row.copied_from_exercise_id)  # type: ignore[arg-type]
            if fp == row.synced_fingerprint == src_fp and row.copied_from_exercise_id not in self.reusable:
                self.reusable[row.copied_from_exercise_id] = row  # type: ignore[index]
        self.group_nodes = await fork_network.load_nodes(
            self.db, ex_sharing.GROUP_NETWORK, {s.exercise_group_id for s in srcs if s.exercise_group_id}
        )

    async def __call__(self, src: Exercise) -> Exercise:
        if src.teacher_id == self.viewer.id and src.exam_id is None:
            return src
        reused = self.reusable.get(src.id)
        if reused is not None and src.id not in self.overrides:
            return reused
        return await self.fork(src)

    async def _group_for(self, src: Exercise) -> ExerciseGroup | None:
        if src.exercise_group_id is None or src.exam_id is not None:
            return None
        group = self.groups.get(src.exercise_group_id)
        if group is not None:
            return group
        parent = await self.db.get(ExerciseGroup, src.exercise_group_id)
        group = ExerciseGroup(
            teacher_id=self.viewer.id,
            name=(parent.name if parent else src.name) or "Untitled Group",
            topic_tag=parent.topic_tag if parent else src.topic_tag,
            grade=parent.grade if parent else src.grade,
            subject=parent.subject if parent else src.subject,
            source_group_id=src.exercise_group_id,
            network_root_group_id=fork_network.fork_root(src.exercise_group_id, self.group_nodes),
            copied_at=datetime.now(UTC),
        )
        self.db.add(group)
        await self.db.flush()
        self.groups[src.exercise_group_id] = group
        return group

    async def fork(self, src: Exercise) -> Exercise:
        group = await self._group_for(src)
        linked = group is not None and not src.code_withheld
        row = Exercise(
            teacher_id=self.viewer.id,
            name=group.name if group else src.name,
            topic_tag=group.topic_tag if group else src.topic_tag,
            grade=group.grade if group else src.grade,
            subject=group.subject if group else src.subject,
            version=1,
            exercise_group_id=group.id if group else None,
            variant_key=src.variant_key,
            is_current=True,
            code_withheld=src.code_withheld,
            copied_from_exercise_id=src.id if linked else None,
            synced_fingerprint=self.fingerprints.get(src.id) if linked else None,
            **ex_sharing.edited_content(ex_sharing.content_of(src), self.overrides.get(src.id)),
        )
        self.db.add(row)
        await self.db.flush()
        await ex_sharing.copy_resources(src.id, row.id, self.db)
        return row


async def fork_exam(
    source: Exam,
    viewer: Teacher,
    db: AsyncSession,
    retention_until: date,
    pseudonym_version: int,
) -> Exam:
    """A new own exam of *viewer* forked from *source* (title kept, no course), its exercises forked into the viewer's library."""
    parts = (await load_parts([source], db))[source.id]
    nodes = await fork_network.load_nodes(db, EXAM_NETWORK, [source.id])
    exam = Exam(
        teacher_id=viewer.id,
        retention_until=retention_until,
        pseudonym_version=pseudonym_version,
        copied_from_exam_id=source.id,
        network_root_id=fork_network.fork_root(source.id, nodes),
        synced_fingerprint=exam_fingerprint(parts),
        **{name: copy.deepcopy(getattr(source, name)) for name in EXAM_CONTENT_FIELDS},
    )
    db.add(exam)
    await db.flush()
    forker = ExerciseForker(viewer, db, parts.fingerprints)
    await forker.prepare(row[0] for row in parts.rows)
    await clone_exam_structure(source, exam, db, forker)
    return exam


# --- Sync status and resync ----------------------------------------------

SyncState = Literal["up_to_date", "update_available", "source_unavailable"]


@dataclass
class ResyncItem:
    kind: Literal["new", "changed", "unchanged", "removed"]
    source: Exercise | None
    own: Exercise | None
    locally_modified: bool = False
    graded: bool = False


@dataclass
class ExamPlan:
    fork: ExamParts
    source: ExamParts | None
    fork_fp: str
    source_fp: str | None
    items: list[ResyncItem] = field(default_factory=list)

    @property
    def state(self) -> SyncState:
        if self.source is None or self.source_fp is None:
            return "source_unavailable"
        return "up_to_date" if self.source_fp == self.fork.exam.synced_fingerprint else "update_available"

    @property
    def locally_modified(self) -> bool:
        return self.fork_fp != self.fork.exam.synced_fingerprint

    @property
    def changed_fields(self) -> list[str]:
        """Content fields (and the logo) that differ between fork and parent, in field order."""
        if self.source is None:
            return []
        out = [n for n in EXAM_CONTENT_FIELDS if getattr(self.source.exam, n) != getattr(self.fork.exam, n)]
        if _logo_key(self.source.logo) != _logo_key(self.fork.logo):
            out.append(LOGO_FIELD)
        return out

    @property
    def matched(self) -> dict[uuid.UUID, uuid.UUID]:
        """Own exercise id -> parent exercise id, for every matched exercise."""
        return {i.own.id: i.source.id for i in self.items if i.own is not None and i.source is not None}


def _logo_key(logo: ExamLogo | None) -> tuple[str, str] | None:
    return (logo.mode, ex_sharing.sha256_hex(logo.content or b"")) if logo else None


async def graded_exercise_ids(exam_id: uuid.UUID, db: AsyncSession) -> set[uuid.UUID]:
    """Exercises with a stored score in this exam (server rows; hybrid scores live in the browser)."""
    rows = await db.scalars(
        select(ExerciseScore.exercise_id)
        .join(ScanSubmission, ScanSubmission.id == ExerciseScore.submission_id)
        .where(ScanSubmission.exam_id == exam_id, ScanSubmission.deleted_at.is_(None))
        .distinct()
    )
    return set(rows)


async def _lineage(rows: Iterable[Exercise], db: AsyncSession) -> dict[uuid.UUID, tuple[uuid.UUID | None, str | None]]:
    """Group and variant of each row's parent row, to match a fork row to a newer version of its parent."""
    ids = [r.copied_from_exercise_id for r in rows if r.copied_from_exercise_id]
    if not ids:
        return {}
    res = await db.execute(
        select(Exercise.id, Exercise.exercise_group_id, Exercise.variant_key).where(Exercise.id.in_(ids))
    )
    return {rid: (gid, vk) for rid, gid, vk in res.all()}


def _match(
    src: Exercise,
    mine: list[Exercise],
    taken: set[uuid.UUID],
    lineage: dict[uuid.UUID, tuple[uuid.UUID | None, str | None]],
) -> Exercise | None:
    free = [r for r in mine if r.id not in taken]
    for row in free:
        if row.copied_from_exercise_id == src.id:
            return row
    for row in free:
        origin = lineage.get(row.copied_from_exercise_id) if row.copied_from_exercise_id else None
        if origin is not None and src.exercise_group_id and origin == (src.exercise_group_id, src.variant_key):
            return row
    return None


async def plan_resync(fork: Exam, viewer: Teacher, db: AsyncSession) -> ExamPlan:
    """Compare an own fork with its parent, when the parent is still shared with *viewer*. Reads only."""
    source = None
    if fork.copied_from_exam_id is not None:
        source = await db.scalar(
            select(Exam).where(Exam.id == fork.copied_from_exam_id, shared_with_clause(viewer))
        )
    parts = await load_parts([fork, *([source] if source else [])], db)
    mine = parts[fork.id]
    theirs = parts.get(source.id) if source else None
    plan = ExamPlan(
        fork=mine,
        source=theirs,
        fork_fp=exam_fingerprint(mine),
        source_fp=exam_fingerprint(theirs) if theirs else None,
    )
    if theirs is None:
        return plan
    graded = await graded_exercise_ids(fork.id, db)
    own_rows = list({ex.id: ex for ex, *_ in mine.rows}.values())
    lineage = await _lineage(own_rows, db)
    taken: set[uuid.UUID] = set()
    for src in {ex.id: ex for ex, *_ in theirs.rows}.values():
        own = _match(src, own_rows, taken, lineage)
        src_fp = theirs.fingerprints.get(src.id)
        if own is None:
            plan.items.append(ResyncItem("new", src, None))
            continue
        taken.add(own.id)
        own_fp = mine.fingerprints.get(own.id)
        same = src_fp in (own.synced_fingerprint, own_fp)
        plan.items.append(
            ResyncItem(
                "unchanged" if same else "changed",
                src,
                own,
                locally_modified=own_fp != own.synced_fingerprint,
                graded=own.id in graded,
            )
        )
    for own in own_rows:
        if own.id not in taken:
            plan.items.append(ResyncItem("removed", None, own, graded=own.id in graded))
    return plan


class ExamResyncConflict(HTTPException):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(status.HTTP_409_CONFLICT, detail, headers={"code": code})


def require_source(plan: ExamPlan) -> ExamParts:
    """The fork's parent; 404 once it is no longer shared."""
    if plan.source is None or plan.source_fp is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "The original of this exam is no longer shared.",
            headers={"code": "ERR_EXAM_SOURCE_UNAVAILABLE"},
        )
    return plan.source


def _check_resync(plan: ExamPlan, reviewed: str, force: bool) -> ExamParts:
    """The parent to rebuild from, once the review and local edits allow it."""
    source = require_source(plan)
    if plan.source_fp != reviewed:
        raise ExamResyncConflict("ERR_EXAM_SOURCE_CHANGED", "The original changed meanwhile; review the update again.")
    if plan.locally_modified and not force:
        raise ExamResyncConflict("ERR_EXAM_LOCALLY_MODIFIED", "This exam was changed since its last sync.")
    return source


async def _decide_links(
    plan: ExamPlan,
    source: ExamParts,
    viewer: Teacher,
    db: AsyncSession,
    take: set[uuid.UUID],
    keep: set[uuid.UUID],
    overrides: dict[uuid.UUID, str],
) -> dict[uuid.UUID, Exercise]:
    """Parent exercise id -> the own row the rebuilt exam links; parent exercises left out are not linked. *overrides* holds merged LaTeX for taken ones."""
    decided: dict[uuid.UUID, Exercise] = {}
    to_fork: list[Exercise] = []
    for item in plan.items:
        if item.source is None:
            continue
        if item.own is not None and (item.own.id in keep or item.source.id not in take or item.kind == "unchanged"):
            decided[item.source.id] = item.own
        elif item.own is not None:
            row = ex_sharing.next_version(
                item.own,
                copied_from_exercise_id=item.source.id,
                synced_fingerprint=source.fingerprints.get(item.source.id),
                **ex_sharing.edited_content(ex_sharing.content_of(item.source), overrides.get(item.source.id)),
            )
            db.add(row)
            await db.flush()
            await ex_sharing.copy_resources(item.source.id, row.id, db)
            decided[item.source.id] = row
        elif item.source.id in take:
            to_fork.append(item.source)
    forker = ExerciseForker(viewer, db, source.fingerprints, overrides=overrides)
    await forker.prepare(to_fork)
    for src in to_fork:
        decided[src.id] = await forker(src)
    return decided


@dataclass
class VersionPlan:
    """How the target's versions follow a structure's."""

    # Structure version key -> the target version updated in place.
    paired: dict[str, uuid.UUID]
    # Target versions the structure no longer has and that hold no submissions.
    dropped: list[uuid.UUID]
    # Target versions the structure no longer has but that hold submissions: left exactly as they are.
    kept: set[uuid.UUID]


async def _pair_versions(
    target: ExamParts, specs: Sequence[VersionSpec], db: AsyncSession, with_submissions: set[uuid.UUID]
) -> VersionPlan:
    """Kind and label pair the structure's versions with the target's. A version with submissions (server rows, trashed ones included, or *with_submissions* from the browser in hybrid mode) is never dropped."""
    by_key = {(v.kind, v.label): v for v in target.versions}
    paired = {v.key: by_key[(v.kind, v.label)].id for v in specs if (v.kind, v.label) in by_key}
    taken = set(paired.values())
    with_results = with_submissions | await versions_with_results(target.exam.id, target.versions, db)
    unpaired = [v.id for v in target.versions if v.id not in taken]
    return VersionPlan(
        paired=paired,
        dropped=[vid for vid in unpaired if vid not in with_results],
        kept={vid for vid in unpaired if vid in with_results},
    )


async def rebuild_exam(
    target: ExamParts,
    structure: ExamStructure,
    exercise_for: KeyMapper,
    db: AsyncSession,
    *,
    keep: set[uuid.UUID],
    keep_versions: set[uuid.UUID],
) -> None:
    """Rebuild *target*'s versions, MC groups and links from *structure*: the one keeper for exam resync and accepted exam proposals. Versions are matched by kind and label and updated in place; a version with submissions (client *keep_versions* plus server rows) is never deleted, and one the structure no longer has stays untouched; links of *keep* (graded) exercises the structure no longer places come back after their version's last item, still in their MC block. Never touches results."""
    exam = target.exam
    old_links = list(await db.scalars(select(ExamExercise).where(ExamExercise.exam_id == exam.id)))
    blocks = {g.id: g for g in target.groups}
    restore: list[KeptLink] = []
    for link in old_links:
        block = blocks.get(link.mc_group_id) if link.mc_group_id else None
        if link.exercise_id in keep:
            restore.append(KeptLink(
                link.version_id, link.exercise_id, link.order_index, link.sub_index,
                block.id if block else None, block.title if block else "", block.scoring_text if block else "",
            ))
    versions = await _pair_versions(target, structure.versions, db, keep_versions)
    # A kept version keeps its links and MC groups as students wrote them; the rest is rebuilt.
    rebuilt = [v.id for v in target.versions if v.id not in versions.kept]
    if rebuilt:
        links = and_(ExamExercise.exam_id == exam.id, ExamExercise.version_id.in_(rebuilt))
        await db.execute(update(ExamExercise).where(links).values(mc_group_id=None))
        await db.execute(
            delete(ExamMcGroup).where(ExamMcGroup.exam_id == exam.id, ExamMcGroup.version_id.in_(rebuilt))
        )
        await db.execute(delete(ExamExercise).where(links))
    if versions.dropped:
        await db.execute(delete(ExamVersion).where(ExamVersion.id.in_(versions.dropped)))
    await db.flush()

    version_map = await apply_structure(structure, exam, db, exercise_for, version_ids=versions.paired)
    remaining = {v.id for v in target.versions if v.id not in versions.dropped} | set(version_map.values())
    await relink_kept(exam.id, [k for k in restore if k.version_id in remaining], db)


def take_header(target: Exam, values: Mapping[str, Any]) -> None:
    """Copy the content fields (title, header, layout) present in *values* onto *target*."""
    for name in EXAM_CONTENT_FIELDS:
        if name in values:
            setattr(target, name, copy.deepcopy(values[name]))


async def origin_owners(rows: Iterable[Exercise], db: AsyncSession) -> dict[uuid.UUID, uuid.UUID | None]:
    """Own row id -> owner of the row it was copied from, if any."""
    by_origin = {r.copied_from_exercise_id: r.id for r in rows if r.copied_from_exercise_id}
    if not by_origin:
        return {}
    res = await db.execute(select(Exercise.id, Exercise.teacher_id).where(Exercise.id.in_(list(by_origin))))
    return {by_origin[oid]: tid for oid, tid in res.tuples().all()}


async def parent_removed(plan: ExamPlan, db: AsyncSession) -> set[uuid.UUID]:
    """Own exercises of the fork that came from the parent's owner but the parent no longer links: offered for removal on update. Exercises the fork added itself always stay."""
    if plan.source is None:
        return set()
    own = [i.own for i in plan.items if i.kind == "removed" and i.own is not None]
    owners = await origin_owners(own, db)
    return {ex.id for ex in own if owners.get(ex.id) == plan.source.exam.teacher_id}


async def resync_structure(
    plan: ExamPlan, db: AsyncSession, *, take_structure: bool, take: set[uuid.UUID], drop: set[uuid.UUID]
) -> ExamStructure:
    """The fork's structure after an update, keyed by parent exercise id (matched and taken new ones) or own id (exercises only the fork links)."""
    source = require_source(plan)
    matched = plan.matched
    ours = rekey(await structure_of(plan.fork.exam.id, db), {str(o): str(s) for o, s in matched.items()})
    theirs = await structure_of(source.exam.id, db)
    return merge_structure(
        ours, theirs, take_structure=take_structure, add={str(t) for t in take}, remove={str(d) for d in drop}
    )


def _check_fields(fields: Iterable[str]) -> list[str]:
    allowed = {*EXAM_CONTENT_FIELDS, LOGO_FIELD}
    picked = list(dict.fromkeys(fields))
    if any(f not in allowed for f in picked):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown exam field.")
    return picked


async def apply_resync(
    plan: ExamPlan,
    viewer: Teacher,
    db: AsyncSession,
    *,
    reviewed: str,
    take: set[uuid.UUID],
    keep: set[uuid.UUID],
    keep_versions: set[uuid.UUID],
    fields: Iterable[str],
    take_structure: bool,
    drop: set[uuid.UUID],
    force: bool,
    overrides: dict[uuid.UUID, str] | None = None,
) -> None:
    """Update the own fork from its parent part by part through `exam_merge` and `rebuild_exam`: picked *fields*, the parent's order and layout when *take_structure*, *take*n parent exercises, *drop*ped own exercises the parent removed. Graded exercises (client *keep* plus server scores) keep their row and link; exercises the fork added stay."""
    parent = _check_resync(plan, reviewed, force)
    overrides = overrides or {}
    if not set(overrides) <= take:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Merged exercises must be taken over.")
    if not drop <= await parent_removed(plan, db):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only exercises the original removed can be dropped.")
    picked = _check_fields(fields)
    fork, source = plan.fork.exam, parent.exam
    keep = keep | {i.own.id for i in plan.items if i.graded and i.own is not None}
    decided = await _decide_links(plan, parent, viewer, db, take, keep, overrides)
    take_header(fork, {n: getattr(source, n) for n in picked if n != LOGO_FIELD})
    if LOGO_FIELD in picked:
        await copy_logo_override(source.id, fork.id, db)

    structure = await resync_structure(plan, db, take_structure=take_structure, take=take, drop=drop - keep)
    by_key: dict[str, Exercise] = {str(sid): row for sid, row in decided.items()}
    for item in plan.items:
        if item.kind == "removed" and item.own is not None:
            by_key[str(item.own.id)] = item.own
    await rebuild_exam(plan.fork, structure, by_key, db, keep=keep, keep_versions=keep_versions)
    fork.synced_fingerprint = plan.source_fp
    await db.flush()
