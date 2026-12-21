"""Accepting an exam proposal (issue #251, docs/dev/exam_sharing.md): the owner's reviewed choice taken in place through `exam_resync.rebuild_exam` or as a new exam; split from `exam_contributions`."""
from __future__ import annotations

import copy
import uuid
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_resource import ExerciseResource
from app.models.logo import ExamLogo
from app.models.teacher import Teacher
from app.schemas.exam_sharing import ExamMergePreview
from app.services import exam_resync as resync
from app.services import exam_sharing as sharing
from app.services import exercise_contributions as ex_contrib
from app.services.exam_contributions import (
    AcceptMode,
    close_pending,
    group_key,
    header_of,
    nothing_error,
    parts_of,
    proposed_of,
)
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
    merge_fields,
    merge_structure,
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

    # New exam: its retention and pseudonym version, like a duplicate.
    retention_until: date | None = None
    pseudonym_version: int = 1

    def keeping(self, exercise_ids: set[uuid.UUID]) -> AcceptChoice:
        """This choice with the removals of *exercise_ids* declined: graded exercises always stay."""
        kept = copy.copy(self)
        kept.removed = self.removed - exercise_ids
        return kept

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
        structure.links.append(LinkSpec(group_key(part_id), order + i))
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
        raise ex_contrib.not_found()
    if row.status != "pending":
        raise ex_contrib.decided()
    original = await db.get(Exam, row.source_exam_id, with_for_update=lock)
    if original is None or original.teacher_id != owner.id or original.deleted_at is not None:
        raise api_error(409, "The original exam no longer exists.", "ERR_CONTRIBUTION_TARGET_GONE")
    parts = {p.id: p for p in await parts_of(row, db)}
    offered = proposed_of(row)
    if (
        not choice.parts <= set(parts)
        or not set(choice.merges) <= choice.parts
        or not set(choice.fields) <= set(offered.fields)
        or not choice.removed <= set(offered.removed)
        or (choice.structure and not offered.structure)
    ):
        raise nothing_error()
    if choice.empty:
        raise api_error(400, "Choose at least one part.", "ERR_NOT_CONTRIBUTABLE")
    if lock and choice.mode == "new_exam" and choice.retention_until is None:
        raise api_error(422, "A new exam needs a retention date.", "ERR_RETENTION_REQUIRED")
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
        add={group_key(pid) for pid in added},
        remove={str(r) for r in choice.removed},
    )


async def accept(owner: Teacher, contribution_id: uuid.UUID, choice: AcceptChoice, db: AsyncSession) -> Exam:
    """Adopt the taken parts: in place on the original (resync rules) or as a new own exam; parts not taken are declined. Returns the exam the proposal went into."""
    row, original, parts = await _load_for_accept(owner, contribution_id, choice, db)
    keep = choice.keep_exercise_ids
    if choice.mode == "in_place":
        keep = keep | await resync.graded_exercise_ids(original.id, db)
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
        await resync.rebuild_exam(
            target_parts, structure, exercise_for, db, keep=keep, keep_versions=choice.keep_version_ids
        )
    else:
        await apply_structure(structure, target, db, exercise_for)
    # The claim: of two concurrent decisions only one sees the proposal still pending; the loser's rows roll back with its request.
    if not await _claim_accepted(db, row, target, results):
        raise ex_contrib.decided()
    await db.flush()
    return target


async def accept_preview(
    owner: Teacher, contribution_id: uuid.UUID, choice: AcceptChoice, db: AsyncSession
) -> ExamMergePreview:
    """The original (or new exam) as accepting with *choice* would leave it, graded links as the server knows them; writes nothing."""
    row, original, parts = await _load_for_accept(owner, contribution_id, choice, db, lock=False)
    graded = await resync.graded_exercise_ids(original.id, db) if choice.mode == "in_place" else set()
    ours = await structure_of(original.id, db)
    structure = _structure_for(row, choice.keeping(graded), ours, parts)
    rows = {key: PreviewRow(ex) for key, ex in ours.exercises.items()}
    for pid in choice.parts:
        part = parts[pid]
        target = part.target_exercise_id
        if part.kind == "group":
            rows[group_key(pid)] = PreviewRow(part, choice.merges.get(pid))
        elif target is not None and target not in graded:
            rows[str(target)] = PreviewRow(part, choice.merges.get(pid))
    values = merge_fields(header_of(original), row.header or {}, choice.fields)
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
            **header_of(original),
        )
        db.add(target)
        await db.flush()
        if LOGO_FIELD not in choice.fields:
            await copy_logo_override(original.id, target.id, db)
    header = row.header or {}
    resync.take_header(target, {f: header[f] for f in choice.fields if f in header})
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
    claimed = await close_pending(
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
