"""Exam proposals: picked parts of a fork sent back to its parent's owner (issue #251, docs/dev/exam_sharing.md). The owner's rows change only when the owner accepts a reviewed, immutable snapshot: exercises only by new versions or new groups, the exam in place only through `exam_resync.rebuild_exam` (graded links and versions with submissions stay), or a new exam."""
from __future__ import annotations

import copy
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import HTTPException
from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_resource import ExerciseResource
from app.models.teacher import Teacher
from app.schemas.exam_sharing import ExamMergePreview
from app.services import account_mail
from app.services import exam_resync as resync
from app.services import exam_sharing as sharing
from app.services import exercise_contributions as ex_contrib
from app.services.exam_copy import (
    ExamStructure,
    structure_of,
)
from app.services.exam_merge import (
    LOGO_FIELD,
    exercise_keys,
    merge_fields,
    merge_structure,
    rekey,
    structure_differs,
    without,
)
from app.services.exam_merge_preview import LogoSource, PreviewRow, build_preview
from app.services.exercise_sharing import (
    content_of,
    file_fields,
)
from app.services.logo import get_exam_logo
from app.services.notice_throttle import announced_recently
from app.services.tokens import rowcount

AcceptMode = Literal["in_place", "new_exam"]
# Key of the offered fields, structure flag and removals in a proposal's stored structure.
PROPOSED = "proposed"


def nothing_error() -> HTTPException:
    return api_error(400, "Nothing to propose.", "ERR_NOT_CONTRIBUTABLE")


def group_key(part_id: uuid.UUID) -> str:
    return f"p:{part_id}"


# --- What a fork can propose --------------------------------------------


@dataclass
class Proposable:
    """The parts a fork could send to its parent right now."""

    plan: resync.ExamPlan
    # Content fields (and the logo) that differ from the parent.
    fields: list[str] = field(default_factory=list)
    # Order, versions, MC blocks or page breaks differ.
    structure: bool = False
    # Own exercise id -> (part kind, the parent row it changes; None for one the fork added).
    exercises: dict[uuid.UUID, tuple[Literal["version", "group"], Exercise | None]] = field(default_factory=dict)
    # Own exercise id -> parent exercise id, for every matched exercise.
    matched: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # Parent exercises the fork once had and no longer links.
    removed: dict[uuid.UUID, Exercise] = field(default_factory=dict)


async def _fork_had(contributor: Teacher, sources: Sequence[Exercise], db: AsyncSession) -> set[uuid.UUID]:
    """Parent exercises *contributor* holds a copy of (of that row or its group and variant): the fork had them, so their absence is a removal, not a later addition of the parent."""
    if not sources:
        return set()
    groups = {s.exercise_group_id for s in sources if s.exercise_group_id}
    origin = await db.execute(
        select(Exercise.id, Exercise.exercise_group_id, Exercise.variant_key).where(
            Exercise.id.in_([s.id for s in sources]) | Exercise.exercise_group_id.in_(groups)
        )
    )
    lineage = {rid: (gid, vk) for rid, gid, vk in origin.tuples().all()}
    copies = set(
        await db.scalars(
            select(Exercise.copied_from_exercise_id).where(
                Exercise.teacher_id == contributor.id, Exercise.copied_from_exercise_id.in_(list(lineage))
            )
        )
    )
    had = {lineage[c] for c in copies if c in lineage}
    return {
        s.id for s in sources
        if s.id in copies or (s.exercise_group_id is not None and (s.exercise_group_id, s.variant_key) in had)
    }


async def proposable(fork: Exam, contributor: Teacher, db: AsyncSession) -> Proposable:
    """Compare an own fork with its still-shared parent: which parts it could propose. Reads only."""
    plan = await resync.plan_resync(fork, contributor, db)
    out = Proposable(plan)
    if plan.source is None:
        return out
    owner_id = plan.source.exam.teacher_id
    origins = await resync.origin_owners(
        [i.own for i in plan.items if i.kind == "removed" and i.own is not None], db
    )
    for item in plan.items:
        own = item.own
        if own is None:
            continue
        if item.source is not None:
            out.matched[own.id] = item.source.id
            own_fp = plan.fork.fingerprints.get(own.id)
            src_fp = plan.source.fingerprints.get(item.source.id)
            if item.locally_modified and own_fp != src_fp and not own.code_withheld:
                out.exercises[own.id] = ("version", item.source)
        elif not own.code_withheld and origins.get(own.id) != owner_id:
            # Added in the fork; one forked from the parent that the parent later removed is not offered back.
            out.exercises[own.id] = ("group", None)
    missing = [i.source for i in plan.items if i.kind == "new" and i.source is not None]
    had = await _fork_had(contributor, missing, db)
    out.removed = {src.id: src for src in missing if src.id in had}
    out.fields = plan.changed_fields
    mine = rekey(await structure_of(fork.id, db), {str(o): str(s) for o, s in out.matched.items()})
    out.structure = structure_differs(mine, await structure_of(plan.source.exam.id, db))
    return out


# --- Submitting -----------------------------------------------------------


@dataclass
class Pick:
    """What a contributor sends: fields, the structure, own exercises and removals of parent exercises."""

    fields: list[str]
    structure: bool
    exercise_ids: list[uuid.UUID]
    removed_ids: list[uuid.UUID]

    @property
    def empty(self) -> bool:
        return not (self.fields or self.structure or self.exercise_ids or self.removed_ids)


def header_of(exam: Exam) -> dict[str, Any]:
    return {name: copy.deepcopy(getattr(exam, name)) for name in sharing.EXAM_CONTENT_FIELDS}


def _keys_for_owner(offer: Proposable, added: Mapping[uuid.UUID, str]) -> dict[str, str]:
    """Fork exercise key -> key in the owner's space: the parent id for a matched one, *added*'s key for a sent addition."""
    out = {str(own): str(src) for own, src in offer.matched.items()}
    out |= {str(own): key for own, key in added.items()}
    return out


async def _proposal_structure(fork: Exam, key_of: Mapping[str, str], db: AsyncSession) -> ExamStructure:
    """The fork's structure keyed for the owner; exercises without a key (not sent) are left out."""
    mine = await structure_of(fork.id, db)
    return rekey(without(mine, exercise_keys(mine) - set(key_of)), key_of)


def _check_pick(offer: Proposable, pick: Pick) -> Exam:
    """The parent to propose to, once every picked part is proposable."""
    if offer.plan.source is None:
        raise api_error(404, "The original is no longer shared.", "ERR_EXAM_SOURCE_UNAVAILABLE")
    if (
        any(eid not in offer.exercises for eid in pick.exercise_ids)
        or any(f not in offer.fields for f in pick.fields)
        or any(rid not in offer.removed for rid in pick.removed_ids)
        or (pick.structure and not offer.structure)
    ):
        raise nothing_error()
    if pick.empty:
        raise api_error(400, "Choose at least one part.", "ERR_NOT_CONTRIBUTABLE")
    return offer.plan.source.exam


async def _check_limit(contributor: Teacher, fork: Exam, db: AsyncSession) -> None:
    """Withdraw the fork's older pending proposal, then enforce the open-proposal limit."""
    await close_pending(
        db,
        (ExamContribution.contributor_id == contributor.id, ExamContribution.from_exam_id == fork.id),
        "withdrawn",
    )
    pending = await db.scalar(
        select(func.count())
        .select_from(ExamContribution)
        .where(ExamContribution.contributor_id == contributor.id, ExamContribution.status == "pending")
    ) or 0
    if pending >= ex_contrib.MAX_PENDING_PER_CONTRIBUTOR:
        raise api_error(429, "Too many open proposals; wait for decisions first.", "ERR_CONTRIBUTION_LIMIT")


async def _snapshot_header(
    row: ExamContribution, fork: Exam, offer: Proposable, pick: Pick, group_parts: dict[uuid.UUID, uuid.UUID], db: AsyncSession
) -> None:
    """The picked fields, the structure keyed for the owner (always: it places added exercises), the removals and the logo choice."""
    values = header_of(fork)
    row.header = {f: values[f] for f in pick.fields if f in values}
    key_of = _keys_for_owner(offer, {own: group_key(pid) for own, pid in group_parts.items()})
    structure = (await _proposal_structure(fork, key_of, db)).to_json()
    structure[PROPOSED] = {
        "fields": pick.fields,
        "structure": pick.structure,
        "removed": [{"id": str(rid), "name": offer.removed[rid].name} for rid in pick.removed_ids],
    }
    row.structure = structure
    logo = await get_exam_logo(fork.id, db) if LOGO_FIELD in pick.fields else None
    if logo is not None:
        row.logo_mode, row.logo_mime_type = logo.mode, logo.mime_type
        row.logo_byte_size, row.logo_content = logo.byte_size, logo.content


async def _snapshot_part(
    row: ExamContribution, own: Exercise, kind: str, target: Exercise | None, part_id: uuid.UUID, db: AsyncSession
) -> None:
    """One exercise of the fork with its files, as a part of *row*."""
    part = ExerciseContribution(
        id=part_id,
        owner_id=row.owner_id,
        contributor_id=row.contributor_id,
        exam_contribution_id=row.id,
        source_group_id=target.exercise_group_id if target is not None else None,
        target_exercise_id=target.id if target is not None else None,
        from_exercise_id=own.id,
        kind=kind,
        variant_key=own.variant_key,
        name=(own.name or "")[:200] or None,
        base_fingerprint=own.synced_fingerprint if kind == "version" else None,
        status="pending",
        **content_of(own),
    )
    db.add(part)
    await db.flush()
    files = await db.scalars(select(ExerciseResource).where(ExerciseResource.exercise_id == own.id))
    for f in files:
        db.add(ExerciseContributionResource(contribution_id=part.id, **file_fields(f)))


def _clean_pick(pick: Pick) -> Pick:
    return Pick(
        list(dict.fromkeys(pick.fields)),
        pick.structure,
        list(dict.fromkeys(pick.exercise_ids)),
        list(dict.fromkeys(pick.removed_ids)),
    )


async def submit(
    contributor: Teacher, fork: Exam, pick: Pick, *, message: str | None, db: AsyncSession
) -> ExamContribution:
    """Snapshot the picked parts of *contributor*'s fork as one proposal to its direct parent. A newer proposal from the same fork replaces (withdraws) the older."""
    offer = await proposable(fork, contributor, db)
    pick = _clean_pick(pick)
    source = _check_pick(offer, pick)
    await _check_limit(contributor, fork, db)
    row = ExamContribution(
        id=uuid.uuid4(),
        owner_id=source.teacher_id,
        contributor_id=contributor.id,
        source_exam_id=source.id,
        from_exam_id=fork.id,
        base_fingerprint=fork.synced_fingerprint,
        message=(message or "").strip() or None,
        status="pending",
    )
    group_parts = {eid: uuid.uuid4() for eid in pick.exercise_ids if offer.exercises[eid][0] == "group"}
    await _snapshot_header(row, fork, offer, pick, group_parts, db)
    db.add(row)
    await db.flush()
    own_rows = {ex.id: ex for ex, *_ in offer.plan.fork.rows}
    for eid in pick.exercise_ids:
        kind, target = offer.exercises[eid]
        await _snapshot_part(row, own_rows[eid], kind, target, group_parts.get(eid, uuid.uuid4()), db)
    await db.flush()
    return row


async def submit_preview(contributor: Teacher, fork: Exam, pick: Pick, db: AsyncSession) -> ExamMergePreview:
    """The original as it would look if its author took every picked part; writes nothing."""
    offer = await proposable(fork, contributor, db)
    pick = _clean_pick(pick)
    parent = _check_pick(offer, pick)
    added = {eid: str(eid) for eid in pick.exercise_ids if offer.exercises[eid][0] == "group"}
    theirs = await _proposal_structure(fork, _keys_for_owner(offer, added), db)
    ours = await structure_of(parent.id, db)
    structure = merge_structure(
        ours, theirs, take_structure=pick.structure, add=set(added.values()), remove={str(r) for r in pick.removed_ids}
    )
    own_rows = {ex.id: ex for ex, *_ in offer.plan.fork.rows}
    rows = {key: PreviewRow(ex) for key, ex in ours.exercises.items()}
    for eid in pick.exercise_ids:
        kind, target = offer.exercises[eid]
        rows[str(eid) if kind == "group" or target is None else str(target.id)] = PreviewRow(own_rows[eid])
    values = merge_fields(header_of(parent), header_of(fork), pick.fields)
    logo: LogoSource = "own_exam" if LOGO_FIELD in pick.fields else "shared_exam"
    return build_preview(
        parent.id, values, structure, rows, logo_source=logo, logo_id=fork.id if logo == "own_exam" else parent.id
    )


async def notice_mails(db: AsyncSession, owner_id: uuid.UUID, new_id: uuid.UUID) -> list[account_mail.Mail]:
    """The owner's notice, throttled like exercise proposals: none when another exam proposal arrived during the quiet period."""
    if await announced_recently(
        db, ExamContribution.created_at, ExamContribution.owner_id == owner_id, ExamContribution.id != new_id
    ):
        return []
    owner = await db.get(Teacher, owner_id)
    if owner is None:
        return []
    pending = await db.scalar(
        select(func.count())
        .select_from(ExamContribution)
        .where(ExamContribution.owner_id == owner_id, ExamContribution.status == "pending")
    ) or 0
    return [account_mail.contribution_notice_mail(owner.email, pending, kind="exam")]


# --- Reading --------------------------------------------------------------


async def load_for(
    viewer: Teacher, contribution_id: uuid.UUID, db: AsyncSession, *, refresh: bool = False
) -> ExamContribution:
    """The proposal, if *viewer* is its owner or contributor; 404 otherwise."""
    row = await db.get(ExamContribution, contribution_id, populate_existing=refresh)
    if row is None or viewer.id not in (row.owner_id, row.contributor_id):
        raise ex_contrib.not_found()
    return row


async def parts_of(row: ExamContribution, db: AsyncSession) -> list[ExerciseContribution]:
    return list(
        await db.scalars(
            select(ExerciseContribution)
            .where(ExerciseContribution.exam_contribution_id == row.id)
            .order_by(ExerciseContribution.kind, ExerciseContribution.name)
        )
    )


async def staleness(row: ExamContribution, db: AsyncSession) -> ex_contrib.Staleness:
    """Whether the original moved on since the contributor's last sync; gone when deleted or trashed."""
    original = await db.get(Exam, row.source_exam_id) if row.source_exam_id else None
    if original is None or original.deleted_at is not None or original.teacher_id != row.owner_id:
        return ex_contrib.Staleness(True, True)
    fps = await sharing.fingerprints_of([original], db)
    return ex_contrib.Staleness(fps.get(original.id) != row.base_fingerprint, False)


# --- Deciding -------------------------------------------------------------


async def close_pending(
    db: AsyncSession,
    where: Sequence[ColumnElement[bool]],
    status: str,
    *,
    part_status: str | None = None,
    **extra: object,
) -> int:
    """Decide matching pending proposals with their parts (as *part_status*, default *status*) and drop the payload: the only place an exam proposal's payload is cleared. Returns how many were claimed here."""
    ids = list(
        await db.scalars(select(ExamContribution.id).where(ExamContribution.status == "pending", *where))
    )
    if not ids:
        return 0
    res = await db.execute(
        update(ExamContribution)
        .where(ExamContribution.id.in_(ids), ExamContribution.status == "pending")
        .values(
            status=status,
            decided_at=datetime.now(UTC),
            header=None,
            structure=None,
            logo_content=None,
            **extra,
        )
        .execution_options(synchronize_session=False)
    )
    await ex_contrib.close_parts(db, ids, part_status or status)
    return rowcount(res)


# The system note of a proposal closed because its exam was erased for good; the frontend shows its own text for it (`EXAM_ERASED_NOTE`).
EXAM_ERASED_NOTE = "Closed automatically: the original exam was deleted for good."


async def close_for_erased_exams(db: AsyncSession, exam_ids: Sequence[uuid.UUID]) -> None:
    """Before exams are erased for good: their pending proposals close as rejected and every proposal lets go of its exam, so the contributor keeps the record (issue #475)."""
    ids = list(exam_ids)
    if not ids:
        return
    await close_pending(db, (ExamContribution.source_exam_id.in_(ids),), "rejected", decision_note=EXAM_ERASED_NOTE)
    # The FK sets NULL too; done here as well because SQLite (tests) does not enforce it.
    await db.execute(
        update(ExamContribution)
        .where(ExamContribution.source_exam_id.in_(ids))
        .values(source_exam_id=None)
        .execution_options(synchronize_session=False)
    )


async def decide_without_merge(
    viewer: Teacher, contribution_id: uuid.UUID, db: AsyncSession, *, status: str, note: str | None = None
) -> None:
    """Reject (owner) or withdraw (contributor) a pending proposal; never gated."""
    row = await db.get(ExamContribution, contribution_id)
    if row is None or viewer.id != (row.owner_id if status == "rejected" else row.contributor_id):
        raise ex_contrib.not_found()
    note = ((note or "").strip() or None) if status == "rejected" else None
    if not await close_pending(db, (ExamContribution.id == row.id,), status, decision_note=note):
        raise ex_contrib.decided()


@dataclass
class Proposed:
    """What a stored proposal offers besides its exercise parts."""

    fields: list[str]
    structure: bool
    # Parent exercise id -> its name when proposed.
    removed: dict[uuid.UUID, str | None]


def proposed_of(row: ExamContribution) -> Proposed:
    """The offered fields, structure and removals; a proposal from before field-level picks offered its whole header and the structure together."""
    meta = (row.structure or {}).get(PROPOSED)
    if isinstance(meta, dict):
        return Proposed(
            [str(f) for f in meta.get("fields") or []],
            bool(meta.get("structure")),
            {uuid.UUID(r["id"]): r.get("name") for r in meta.get("removed") or []},
        )
    if row.header is None:
        return Proposed([], False, {})
    return Proposed([*row.header, LOGO_FIELD], True, {})
