"""Sync status and resync of an exam fork with its parent (issue #251, docs/dev/exam_sharing.md); `rebuild_exam` is also the keeper for accepted exam proposals."""
from __future__ import annotations

import copy
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from fastapi import status
from sqlalchemy import and_, delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.exercise_score import ExerciseScore
from app.models.logo import ExamLogo
from app.models.scan_submission import ScanSubmission
from app.models.teacher import Teacher
from app.services import exercise_sharing as ex_sharing
from app.services import sealed_rows
from app.services.exam_copy import (
    ExamStructure,
    KeptLink,
    KeyMapper,
    VersionSpec,
    apply_structure,
    copy_logo_override,
    relink_kept,
    structure_of,
)
from app.services.exam_merge import LOGO_FIELD, merge_structure, rekey

# What a fork carries and the fingerprint covers besides the structure; every other `Exam` column is identity, results, share state, provenance or the owner's organisation (a test classifies each).
from app.services.exam_sharing import (
    EXAM_CONTENT_FIELDS,
    ExamParts,
    ExerciseForker,
    exam_fingerprint,
    load_parts,
    shared_with_clause,
)
from app.services.exam_versions import versions_with_results
from app.services.tokens import sha256_hex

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
    return (logo.mode, sha256_hex(logo.content or b"")) if logo else None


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


def require_source(plan: ExamPlan) -> ExamParts:
    """The fork's parent; 404 once it is no longer shared."""
    if plan.source is None or plan.source_fp is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "The original of this exam is no longer shared.",
            "ERR_EXAM_SOURCE_UNAVAILABLE",
        )
    return plan.source


def _check_resync(plan: ExamPlan, reviewed: str, force: bool) -> ExamParts:
    """The parent to rebuild from, once the review and local edits allow it."""
    source = require_source(plan)
    if plan.source_fp != reviewed:
        raise api_error(status.HTTP_409_CONFLICT, "The original changed meanwhile; review the update again.", "ERR_EXAM_SOURCE_CHANGED")
    if plan.locally_modified and not force:
        raise api_error(status.HTTP_409_CONFLICT, "This exam was changed since its last sync.", "ERR_EXAM_LOCALLY_MODIFIED")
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


async def _kept_links(target: ExamParts, keep: set[uuid.UUID], db: AsyncSession) -> list[KeptLink]:
    """The current links of *keep* exercises with their MC block, to bring back after the rebuild."""
    old_links = await db.scalars(select(ExamExercise).where(ExamExercise.exam_id == target.exam.id))
    blocks = {g.id: g for g in target.groups}
    restore: list[KeptLink] = []
    for link in old_links:
        block = blocks.get(link.mc_group_id) if link.mc_group_id else None
        if link.exercise_id in keep:
            restore.append(KeptLink(
                link.version_id, link.exercise_id, link.order_index, link.sub_index,
                block.id if block else None, block.title if block else "", block.scoring_text if block else "",
            ))
    return restore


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
    # No exam column may change here, so the compare-and-set stamp moves by hand: a stale PATCH must not undo this (#465).
    exam.updated_at = sealed_rows.now()
    restore = await _kept_links(target, keep, db)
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
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Unknown exam field.",
            "ERR_VALIDATION",
        )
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
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Merged exercises must be taken over.",
            "ERR_VALIDATION",
        )
    if not drop <= await parent_removed(plan, db):
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Only exercises the original removed can be dropped.",
            "ERR_VALIDATION",
        )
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
