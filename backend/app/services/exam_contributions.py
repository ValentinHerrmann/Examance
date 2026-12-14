"""Exam proposals: picked parts of a fork sent back to its parent's owner (issue #251, docs/dev/exam_sharing.md). The owner's rows change only when the owner accepts a reviewed, immutable snapshot: exercises only by new versions or new groups, the exam in place only through `exam_sharing.rebuild_exam` (graded links and versions with submissions stay), or a new exam."""
from __future__ import annotations

import copy
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_resource import ExerciseResource
from app.models.logo import ExamLogo
from app.models.teacher import Teacher
from app.schemas.exam_sharing import ExamMergePreview
from app.services import account_mail
from app.services import exam_sharing as sharing
from app.services import exercise_contributions as ex_contrib
from app.services.exam_copy import (
    ExamStructure,
    KeyMapper,
    LinkSpec,
    apply_structure,
    copy_logo_override,
    own_row_for,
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
    edited_content,
    file_fields,
    new_variant_row,
    next_version,
)
from app.services.logo import get_exam_logo

ContributionError = ex_contrib.ContributionError
AcceptMode = Literal["in_place", "new_exam"]
# Key of the offered fields, structure flag and removals in a proposal's stored structure.
PROPOSED = "proposed"


def _not_found() -> ContributionError:
    return ContributionError(404, "Proposal not found")


def _decided() -> ContributionError:
    return ContributionError(409, "This proposal was already decided.", "ERR_CONTRIBUTION_DECIDED")


def _nothing() -> ContributionError:
    return ContributionError(400, "Nothing to propose.", "ERR_NOT_CONTRIBUTABLE")


def _group_key(part_id: uuid.UUID) -> str:
    return f"p:{part_id}"


# --- What a fork can propose --------------------------------------------


@dataclass
class Proposable:
    """The parts a fork could send to its parent right now."""

    plan: sharing.ExamPlan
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
    plan = await sharing.plan_resync(fork, contributor, db)
    out = Proposable(plan)
    if plan.source is None:
        return out
    owner_id = plan.source.exam.teacher_id
    origins = await sharing.origin_owners(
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


def _header_of(exam: Exam) -> dict[str, Any]:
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
        raise ContributionError(404, "The original is no longer shared.", "ERR_EXAM_SOURCE_UNAVAILABLE")
    if (
        any(eid not in offer.exercises for eid in pick.exercise_ids)
        or any(f not in offer.fields for f in pick.fields)
        or any(rid not in offer.removed for rid in pick.removed_ids)
        or (pick.structure and not offer.structure)
    ):
        raise _nothing()
    if pick.empty:
        raise ContributionError(400, "Choose at least one part.", "ERR_NOT_CONTRIBUTABLE")
    return offer.plan.source.exam


async def _check_limit(contributor: Teacher, fork: Exam, db: AsyncSession) -> None:
    """Withdraw the fork's older pending proposal, then enforce the open-proposal limit."""
    await _close(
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
        raise ContributionError(429, "Too many open proposals; wait for decisions first.", "ERR_CONTRIBUTION_LIMIT")


async def _snapshot_header(
    row: ExamContribution, fork: Exam, offer: Proposable, pick: Pick, group_parts: dict[uuid.UUID, uuid.UUID], db: AsyncSession
) -> None:
    """The picked fields, the structure keyed for the owner (always: it places added exercises), the removals and the logo choice."""
    values = _header_of(fork)
    row.header = {f: values[f] for f in pick.fields if f in values}
    key_of = _keys_for_owner(offer, {own: _group_key(pid) for own, pid in group_parts.items()})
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
    values = merge_fields(_header_of(parent), _header_of(fork), pick.fields)
    logo: LogoSource = "own_exam" if LOGO_FIELD in pick.fields else "shared_exam"
    return build_preview(
        parent.id, values, structure, rows, logo_source=logo, logo_id=fork.id if logo == "own_exam" else parent.id
    )


async def notice_mails(db: AsyncSession, owner_id: uuid.UUID, new_id: uuid.UUID) -> list[account_mail.Mail]:
    """The owner's notice, throttled like exercise proposals: none when another exam proposal arrived during the quiet period."""
    since = datetime.now(UTC) - timedelta(minutes=ex_contrib.NOTICE_QUIET_MINUTES)
    recent = await db.scalar(
        select(func.count())
        .select_from(ExamContribution)
        .where(
            ExamContribution.owner_id == owner_id,
            ExamContribution.id != new_id,
            ExamContribution.created_at >= since,
        )
    )
    if recent:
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
        raise _not_found()
    return row


async def parts_of(row: ExamContribution, db: AsyncSession) -> list[ExerciseContribution]:
    return list(
        await db.scalars(
            select(ExerciseContribution)
            .where(ExerciseContribution.exam_contribution_id == row.id)
            .order_by(ExerciseContribution.kind, ExerciseContribution.name)
        )
    )


@dataclass
class Staleness:
    stale: bool
    target_gone: bool


async def staleness(row: ExamContribution, db: AsyncSession) -> Staleness:
    """Whether the original moved on since the contributor's last sync; gone when deleted or trashed."""
    original = await db.get(Exam, row.source_exam_id)
    if original is None or original.deleted_at is not None or original.teacher_id != row.owner_id:
        return Staleness(True, True)
    fps = await sharing.fingerprints_of([original], db)
    return Staleness(fps.get(original.id) != row.base_fingerprint, False)


# --- Deciding -------------------------------------------------------------


async def _close(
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
    return int(getattr(res, "rowcount", 0) or 0)


async def decide_without_merge(
    viewer: Teacher, contribution_id: uuid.UUID, db: AsyncSession, *, status: str, note: str | None = None
) -> None:
    """Reject (owner) or withdraw (contributor) a pending proposal; never gated."""
    row = await db.get(ExamContribution, contribution_id)
    if row is None or viewer.id != (row.owner_id if status == "rejected" else row.contributor_id):
        raise _not_found()
    note = ((note or "").strip() or None) if status == "rejected" else None
    if not await _close(db, (ExamContribution.id == row.id,), status, decision_note=note):
        raise _decided()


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


@dataclass
class AcceptChoice:
    mode: AcceptMode
    # Proposed content fields (and the logo) to take.
    fields: list[str]
    # Take the proposed order, versions, MC blocks and page breaks.
    structure: bool
    # Exercise part ids to take; the rest is declined with the proposal.
    parts: set[uuid.UUID]
    # Proposed removals (parent exercise ids) to take.
    removed: set[uuid.UUID]
    # Part id -> the owner's merged LaTeX.
    merges: dict[uuid.UUID, str]
    # In place: own exercises with scores and versions with submissions (read in the browser, so hybrid mode counts).
    keep_exercise_ids: set[uuid.UUID] = field(default_factory=set)
    keep_version_ids: set[uuid.UUID] = field(default_factory=set)

    def keeping(self, exercise_ids: set[uuid.UUID]) -> AcceptChoice:
        """This choice with the removals of *exercise_ids* declined: graded exercises always stay."""
        return replace(self, removed=self.removed - exercise_ids)
    # New exam: its retention and pseudonym version, like a duplicate.
    retention_until: date | None = None
    pseudonym_version: int = 1

    @property
    def empty(self) -> bool:
        return not (self.fields or self.structure or self.parts or self.removed)


async def _part_files(part: ExerciseContribution, db: AsyncSession) -> list[dict[str, object]]:
    rows = await db.scalars(
        select(ExerciseContributionResource).where(ExerciseContributionResource.contribution_id == part.id)
    )
    return [file_fields(f) for f in rows]


async def _lock_base_groups(part: ExerciseContribution, db: AsyncSession) -> None:
    """The group lock the editor, resync and exercise accepts take, so a concurrent save never leaves two current rows."""
    target_group = (
        await db.scalar(select(Exercise.exercise_group_id).where(Exercise.id == part.target_exercise_id))
        if part.target_exercise_id
        else None
    )
    ids = {gid for gid in (part.source_group_id, target_group) if gid is not None}
    if ids:
        await db.execute(
            select(ExerciseGroup.id).where(ExerciseGroup.id.in_(ids)).order_by(ExerciseGroup.id).with_for_update()
        )


async def _accept_part(
    owner: Teacher, original: Exam, part: ExerciseContribution, latex: str | None, db: AsyncSession
) -> Exercise:
    """The owner's new row for one taken part: a new version of the row it changes, else (added, or that row is gone) version 1 in a new own group."""
    content = edited_content({**content_of(part), "question_type": part.question_type or "free_text"}, latex)
    base = None
    if part.kind == "version":
        await _lock_base_groups(part, db)
        base = await ex_contrib.resolve_base(part, db)
    if base is not None:
        result = next_version(base, **content)
    else:
        group = ExerciseGroup(
            teacher_id=owner.id,
            name=(part.name or original.title or "Untitled Group")[:200],
            subject=original.fach,
            grade=original.grade,
        )
        db.add(group)
        await db.flush()
        result = new_variant_row(group, None, variant_key=part.variant_key, **content)
    db.add(result)
    await db.flush()
    for f in await _part_files(part, db):
        db.add(ExerciseResource(exercise_id=result.id, **f))
    return result


def _with_added_parts(structure: ExamStructure, added: Iterable[uuid.UUID]) -> ExamStructure:
    """*structure* with added exercises appended to its first version."""
    order = max((link.order_index for link in structure.links), default=0)
    for i, part_id in enumerate(added, start=1):
        structure.links.append(LinkSpec(_group_key(part_id), order + i))
    return structure


async def logo_content(row: ExamContribution, db: AsyncSession) -> bytes | None:
    """The proposed logo bytes; the column is deferred and an async session cannot lazy-load it."""
    await db.refresh(row, ["logo_content"])
    return row.logo_content


async def _set_logo(target: Exam, row: ExamContribution, db: AsyncSession) -> None:
    """The proposed logo choice replaces *target*'s; None returns it to the account logo."""
    current = await get_exam_logo(target.id, db)
    if current is not None:
        await db.delete(current)
        await db.flush()
    if row.logo_mode is not None:
        db.add(
            ExamLogo(
                exam_id=target.id,
                mode=row.logo_mode,
                mime_type=row.logo_mime_type,
                byte_size=row.logo_byte_size or 0,
                content=await logo_content(row, db),
            )
        )


async def _load_for_accept(
    owner: Teacher, contribution_id: uuid.UUID, choice: AcceptChoice, db: AsyncSession, *, lock: bool = True
) -> tuple[ExamContribution, Exam, dict[uuid.UUID, ExerciseContribution]]:
    """The pending proposal, its original (locked: accepts into one original run one at a time) and its parts, once *choice* fits them."""
    row = await db.get(ExamContribution, contribution_id)
    if row is None or row.owner_id != owner.id:
        raise _not_found()
    if row.status != "pending":
        raise _decided()
    original = await db.get(Exam, row.source_exam_id, with_for_update=lock)
    if original is None or original.teacher_id != owner.id or original.deleted_at is not None:
        raise ContributionError(409, "The original exam no longer exists.", "ERR_CONTRIBUTION_TARGET_GONE")
    parts = {p.id: p for p in await parts_of(row, db)}
    offered = proposed_of(row)
    if (
        not choice.parts <= set(parts)
        or not set(choice.merges) <= choice.parts
        or not set(choice.fields) <= set(offered.fields)
        or not choice.removed <= set(offered.removed)
        or (choice.structure and not offered.structure)
    ):
        raise _nothing()
    if choice.empty:
        raise ContributionError(400, "Choose at least one part.", "ERR_NOT_CONTRIBUTABLE")
    if lock and choice.mode == "new_exam" and choice.retention_until is None:
        raise ContributionError(422, "A new exam needs a retention date.")
    return row, original, parts


def _structure_for(
    row: ExamContribution, choice: AcceptChoice, ours: ExamStructure, parts: dict[uuid.UUID, ExerciseContribution]
) -> ExamStructure:
    """The original's structure merged with the proposal's by the author's choice."""
    added = [pid for pid in choice.parts if parts[pid].kind == "group"]
    if row.structure is None:
        # Older proposal without its structure: added exercises go to the end of the first version.
        theirs = _with_added_parts(copy.deepcopy(ours), added)
    else:
        theirs = ExamStructure.from_json(row.structure)
    return merge_structure(
        ours,
        theirs,
        take_structure=choice.structure,
        add={_group_key(pid) for pid in added},
        remove={str(r) for r in choice.removed},
    )


async def accept(owner: Teacher, contribution_id: uuid.UUID, choice: AcceptChoice, db: AsyncSession) -> Exam:
    """Adopt the taken parts: in place on the original (resync rules) or as a new own exam; parts not taken are declined. Returns the exam the proposal went into."""
    row, original, parts = await _load_for_accept(owner, contribution_id, choice, db)
    keep = choice.keep_exercise_ids
    if choice.mode == "in_place":
        keep = keep | await sharing.graded_exercise_ids(original.id, db)
    results = {
        pid: await _accept_part(owner, original, parts[pid], choice.merges.get(pid), db) for pid in choice.parts
    }
    by_target = {
        parts[pid].target_exercise_id: ex for pid, ex in results.items() if parts[pid].target_exercise_id
    }
    ours = await structure_of(original.id, db)
    structure = _structure_for(row, choice.keeping(keep), ours, parts)
    target = await _target_exam(owner, original, row, choice, db)
    exercise_for = _mapper(owner, target, results, by_target, keep, db)
    if choice.mode == "in_place":
        target_parts = (await sharing.load_parts([target], db))[target.id]
        await sharing.rebuild_exam(
            target_parts, structure, exercise_for, db, keep=keep, keep_versions=choice.keep_version_ids
        )
    else:
        await apply_structure(structure, target, db, exercise_for)
    # The claim: of two concurrent decisions only one sees the proposal still pending; the loser's rows roll back with its request.
    if not await _claim_accepted(db, row, target, results):
        raise _decided()
    await db.flush()
    return target


async def accept_preview(
    owner: Teacher, contribution_id: uuid.UUID, choice: AcceptChoice, db: AsyncSession
) -> ExamMergePreview:
    """The original (or new exam) as accepting with *choice* would leave it, graded links as the server knows them; writes nothing."""
    row, original, parts = await _load_for_accept(owner, contribution_id, choice, db, lock=False)
    graded = await sharing.graded_exercise_ids(original.id, db) if choice.mode == "in_place" else set()
    ours = await structure_of(original.id, db)
    structure = _structure_for(row, choice.keeping(graded), ours, parts)
    rows = {key: PreviewRow(ex) for key, ex in ours.exercises.items()}
    for pid in choice.parts:
        part = parts[pid]
        target = part.target_exercise_id
        if part.kind == "group":
            rows[_group_key(pid)] = PreviewRow(part, choice.merges.get(pid))
        elif target is not None and target not in graded:
            rows[str(target)] = PreviewRow(part, choice.merges.get(pid))
    values = merge_fields(_header_of(original), row.header or {}, choice.fields)
    logo: LogoSource = "own_exam"
    if LOGO_FIELD in choice.fields:
        logo = "contribution" if row.logo_mode is not None else "account"
    return build_preview(
        original.id, values, structure, rows, logo_source=logo, logo_id=row.id if logo == "contribution" else original.id
    )


async def _target_exam(
    owner: Teacher, original: Exam, row: ExamContribution, choice: AcceptChoice, db: AsyncSession
) -> Exam:
    """The exam the proposal goes into, with the taken fields and logo."""
    if choice.mode == "in_place":
        target = original
    else:
        target = Exam(
            teacher_id=owner.id,
            retention_until=choice.retention_until,
            pseudonym_version=choice.pseudonym_version,
            **_header_of(original),
        )
        db.add(target)
        await db.flush()
        if LOGO_FIELD not in choice.fields:
            await copy_logo_override(original.id, target.id, db)
    header = row.header or {}
    sharing.take_header(target, {f: header[f] for f in choice.fields if f in header})
    if LOGO_FIELD in choice.fields:
        await _set_logo(target, row, db)
    await db.flush()
    return target


def _mapper(
    owner: Teacher,
    target: Exam,
    results: dict[uuid.UUID, Exercise],
    by_target: dict[uuid.UUID | None, Exercise],
    keep: set[uuid.UUID],
    db: AsyncSession,
) -> KeyMapper:
    """Structure key -> the row the target links: a taken part's new row, else the owner's own row (a graded one always stays); never another account's row."""
    cache: dict[str, Exercise | None] = {}

    async def exercise_for(key: str) -> Exercise | None:
        if key in cache:
            return cache[key]
        found: Exercise | None = None
        if key.startswith("p:"):
            found = results.get(uuid.UUID(key[2:]))
        else:
            eid = uuid.UUID(key)
            taken = by_target.get(eid)
            if taken is not None and eid not in keep:
                found = taken
            else:
                own = await db.get(Exercise, eid)
                if own is not None and own.teacher_id == owner.id:
                    found = await own_row_for(own, target, db)
        cache[key] = found
        return found

    return exercise_for


async def _claim_accepted(
    db: AsyncSession, row: ExamContribution, target: Exam, results: dict[uuid.UUID, Exercise]
) -> int:
    """Close the proposal: taken parts accepted with their new rows, the rest declined."""
    claimed = await _close(
        db, (ExamContribution.id == row.id,), "accepted", part_status="rejected", result_exam_id=target.id
    )
    for pid, ex in results.items() if claimed else ():
        await db.execute(
            update(ExerciseContribution)
            .where(ExerciseContribution.id == pid)
            .values(status="accepted", result_exercise_id=ex.id)
            .execution_options(synchronize_session=False)
        )
    return claimed
