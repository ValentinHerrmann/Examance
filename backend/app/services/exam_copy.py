"""Copying an exam's structure (versions, MC groups, exercise links, page breaks, logo override) onto another exam: the one keeper for Duplicate (#121), forking a shared exam and exam resync (#251). Never copies results."""
from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.logo import ExamLogo
from app.services import exercise_sharing as ex_sharing
from app.services.exam_queries import fetch_exam_exercises, fetch_exam_mc_groups
from app.services.exam_versions import fetch_exam_versions
from app.services.logo import get_exam_logo

# Plain header columns that create, update, duplicate, fork and resync treat alike.
EXAM_HEADER_FIELDS = (
    "latex_template",
    "testart",
    "grade",
    "klasse",
    "course",
    "datum",
    "duration_minutes",
    "reading_minutes",
    "nr",
    "fach",
    "topic",
    "lehrernachname",
    "info_text",
    "grading_key",
    "name_line",
    "mc_correction_hint",
    "page_codes",
    "print_layout",
    "sticker_spots",
    "print_mode",
    "paper_style",
    "extra_pages",
    "booklet_offset_mm",
    "digital_grading",
    "results_qr_box",
    "cut_corner",
    "fold_strip",
    "dotted_fields",
    "font_size",
    "latex_titles",
)

# Maps a source exercise to the row the target links (the same own row, a fresh own row or a fork); None leaves it out.
ExerciseMapper = Callable[[Exercise], Awaitable[Exercise | None]]
# Maps an exercise key of an `ExamStructure` to the row the target links; None (or a missing key) leaves it out.
KeyMapper = Callable[[str], Awaitable[Exercise | None]] | Mapping[str, Exercise]


@dataclass
class VersionSpec:
    key: str
    kind: str
    label: str
    order_index: int
    datum: str | None = None
    # Exercise or MC-group keys that start a new page.
    page_breaks: list[str] | None = None


@dataclass
class GroupSpec:
    key: str
    version_key: str
    title: str
    scoring_text: str
    order_index: int


@dataclass
class LinkSpec:
    exercise_key: str
    order_index: int
    # None places the link in the first version.
    version_key: str | None = None
    group_key: str | None = None
    sub_index: int | None = None


@dataclass
class ExamStructure:
    """An exam's versions, MC groups, links and page breaks by key, detached from ids: read from an exam, or carried by an exam proposal (issue #251)."""

    versions: list[VersionSpec] = field(default_factory=list)
    groups: list[GroupSpec] = field(default_factory=list)
    links: list[LinkSpec] = field(default_factory=list)
    # The linked rows by key, when read from an exam.
    exercises: dict[str, Exercise] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        return {
            "versions": [asdict(v) for v in self.versions],
            "groups": [asdict(g) for g in self.groups],
            "links": [asdict(link) for link in self.links],
        }

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> ExamStructure:
        return cls(
            versions=[VersionSpec(**v) for v in data.get("versions") or []],
            groups=[GroupSpec(**g) for g in data.get("groups") or []],
            links=[LinkSpec(**link) for link in data.get("links") or []],
        )


async def structure_of(exam_id: uuid.UUID, db: AsyncSession) -> ExamStructure:
    """The exam's structure keyed by its own ids (as strings)."""
    out = ExamStructure()
    for v in await fetch_exam_versions(exam_id, db):
        out.versions.append(
            VersionSpec(str(v.id), v.kind, v.label, v.order_index, v.datum, list(v.page_breaks) if v.page_breaks else None)
        )
    for g in await fetch_exam_mc_groups(exam_id, db):
        out.groups.append(GroupSpec(str(g.id), str(g.version_id), g.title, g.scoring_text, g.order_index))
    for ex, order, gid, sidx, vid in await fetch_exam_exercises(exam_id, db):
        out.exercises[str(ex.id)] = ex
        out.links.append(
            LinkSpec(str(ex.id), order, str(vid) if vid else None, str(gid) if gid else None, sidx)
        )
    return out


async def clone_exam_structure(
    source: Exam,
    target: Exam,
    db: AsyncSession,
    exercise_for: ExerciseMapper | Mapping[uuid.UUID, Exercise],
    *,
    version_ids: dict[uuid.UUID, uuid.UUID] | None = None,
    logo: bool = True,
) -> dict[uuid.UUID, uuid.UUID]:
    """Rebuild *target*'s versions, MC groups and links from *source*; returns source version id -> target version id. *target* must hold no links or MC groups in the versions it rebuilds; other target versions (kept for their submissions) are left alone. A mapping as *exercise_for* links only the source exercises it names."""
    structure = await structure_of(source.id, db)

    async def by_key(key: str) -> Exercise | None:
        ex = structure.exercises[key]
        if isinstance(exercise_for, Mapping):
            return exercise_for.get(ex.id)
        return await exercise_for(ex)

    kept = {str(k): v for k, v in (version_ids or {}).items()}
    version_map = await apply_structure(structure, target, db, by_key, version_ids=kept)
    if logo:
        await copy_logo_override(source.id, target.id, db)
    await db.flush()
    return {uuid.UUID(k): v for k, v in version_map.items()}


async def apply_structure(
    structure: ExamStructure,
    target: Exam,
    db: AsyncSession,
    exercise_for: KeyMapper,
    *,
    version_ids: Mapping[str, uuid.UUID] | None = None,
) -> dict[str, uuid.UUID]:
    """Build *structure* on *target*; returns version key -> target version id. A version named in *version_ids* is updated in place (submissions keep theirs); links whose exercise maps to None are left out, and so are their page breaks."""
    versions = sorted(structure.versions, key=lambda v: (v.order_index, v.label))
    if not versions:
        return {}
    version_map = await _clone_versions(versions, target, db, dict(version_ids or {}))
    group_map: dict[str, uuid.UUID] = {}
    for g in sorted(structure.groups, key=lambda g: g.order_index):
        row = version_map.get(g.version_key)
        if row is None:
            continue
        new_group = ExamMcGroup(
            exam_id=target.id, version_id=row.id, title=g.title,
            scoring_text=g.scoring_text, order_index=g.order_index,
        )
        db.add(new_group)
        await db.flush()
        group_map[g.key] = new_group.id

    # Page breaks name exercise or MC-group keys, so they follow every id that changes.
    item_map: dict[str, str] = {k: str(v) for k, v in group_map.items()}
    item_map |= await _clone_links(structure, target, db, exercise_for, version_map, group_map, version_map[versions[0].key].id)
    linked_keys = {link.exercise_key for link in structure.links}
    for v in versions:
        breaks = [item_map.get(item, item) for item in v.page_breaks or [] if item in item_map or item not in linked_keys]
        version_map[v.key].page_breaks = breaks or None
    await db.flush()
    return {key: row.id for key, row in version_map.items()}


async def _clone_versions(
    specs: list[VersionSpec], target: Exam, db: AsyncSession, version_ids: dict[str, uuid.UUID]
) -> dict[str, ExamVersion]:
    """Version key -> the target's version: a kept one updated in place, else a new row."""
    existing = {v.id: v for v in await fetch_exam_versions(target.id, db)}
    version_map: dict[str, ExamVersion] = {}
    for v in specs:
        kept_id = version_ids.get(v.key)
        kept = existing.get(kept_id) if kept_id else None
        if kept is not None:
            kept.kind, kept.label, kept.order_index, kept.datum = v.kind, v.label, v.order_index, v.datum
            version_map[v.key] = kept
            continue
        row = ExamVersion(
            id=uuid.uuid4(), exam_id=target.id, kind=v.kind, label=v.label,
            order_index=v.order_index, datum=v.datum,
        )
        db.add(row)
        version_map[v.key] = row
    await db.flush()
    return version_map


async def _resolve(exercise_for: KeyMapper, key: str) -> Exercise | None:
    if isinstance(exercise_for, Mapping):
        return exercise_for.get(key)
    return await exercise_for(key)


async def _clone_links(
    structure: ExamStructure,
    target: Exam,
    db: AsyncSession,
    exercise_for: KeyMapper,
    version_map: dict[str, ExamVersion],
    group_map: dict[str, uuid.UUID],
    first_version: uuid.UUID,
) -> dict[str, str]:
    """Link the mapped exercises into *target*; returns exercise key -> new id for page breaks."""
    item_map: dict[str, str] = {}
    mapped: dict[str, Exercise | None] = {}
    taken: set[tuple[uuid.UUID, uuid.UUID]] = set()
    for link in structure.links:
        if link.exercise_key not in mapped:
            mapped[link.exercise_key] = await _resolve(exercise_for, link.exercise_key)
        new_ex = mapped[link.exercise_key]
        if new_ex is None:
            continue
        item_map[link.exercise_key] = str(new_ex.id)
        row = version_map.get(link.version_key) if link.version_key else None
        version_id = row.id if row is not None else first_version
        if (version_id, new_ex.id) in taken:
            continue
        taken.add((version_id, new_ex.id))
        db.add(
            ExamExercise(
                exam_id=target.id,
                version_id=version_id,
                exercise_id=new_ex.id,
                order_index=link.order_index,
                mc_group_id=group_map.get(link.group_key) if link.group_key else None,
                sub_index=link.sub_index,
            )
        )
    return item_map


@dataclass
class KeptLink:
    """A graded link a rebuild must keep, with the MC block it sat in."""

    version_id: uuid.UUID
    exercise_id: uuid.UUID
    order_index: int
    sub_index: int | None = None
    group_id: uuid.UUID | None = None
    group_title: str = ""
    group_scoring: str = ""


async def _layout(exam_id: uuid.UUID, db: AsyncSession) -> tuple[set[tuple[uuid.UUID, uuid.UUID]], dict[uuid.UUID, int]]:
    """The exam's (version, exercise) links and, per version, its last item position."""
    links = (
        await db.execute(
            select(ExamExercise.version_id, ExamExercise.exercise_id, ExamExercise.order_index).where(
                ExamExercise.exam_id == exam_id
            )
        )
    ).tuples().all()
    groups = (
        await db.execute(
            select(ExamMcGroup.version_id, ExamMcGroup.order_index).where(ExamMcGroup.exam_id == exam_id)
        )
    ).tuples().all()
    end: dict[uuid.UUID, int] = defaultdict(int)
    for vid, order in [*((vid, order) for vid, _, order in links), *groups]:
        end[vid] = max(end[vid], order)
    return {(vid, eid) for vid, eid, _ in links}, end


async def _block_for(
    k: KeptLink, blocks: dict[uuid.UUID, ExamMcGroup], end: dict[uuid.UUID, int], exam_id: uuid.UUID, db: AsyncSession
) -> ExamMcGroup | None:
    """The re-created MC block of *k*'s old one (one per old block), after its version's last item."""
    if k.group_id is None:
        return None
    if k.group_id not in blocks:
        end[k.version_id] += 1
        blocks[k.group_id] = ExamMcGroup(
            exam_id=exam_id, version_id=k.version_id, title=k.group_title,
            scoring_text=k.group_scoring, order_index=end[k.version_id],
        )
        db.add(blocks[k.group_id])
        await db.flush()
    return blocks[k.group_id]


async def relink_kept(exam_id: uuid.UUID, kept: Sequence[KeptLink], db: AsyncSession) -> None:
    """Re-add graded links a rebuild dropped, after the last item of their version; members of one old MC block share a re-created block, so the printed layout and OMR keep it."""
    present, end = await _layout(exam_id, db)
    blocks: dict[uuid.UUID, ExamMcGroup] = {}
    for k in sorted(kept, key=lambda k: (k.order_index, k.sub_index or 0)):
        if (k.version_id, k.exercise_id) in present:
            continue
        present.add((k.version_id, k.exercise_id))
        block = await _block_for(k, blocks, end, exam_id, db)
        if block is None:
            end[k.version_id] += 1
        db.add(
            ExamExercise(
                exam_id=exam_id, version_id=k.version_id, exercise_id=k.exercise_id,
                order_index=block.order_index if block else end[k.version_id],
                mc_group_id=block.id if block else None, sub_index=k.sub_index if block else None,
            )
        )
    await db.flush()


async def own_row_for(ex: Exercise, target: Exam, db: AsyncSession) -> Exercise:
    """The row *target* may link for *ex*: the library row itself, or a fresh own copy of a legacy row that belongs to another exam (it dies with that exam)."""
    if ex.exam_id is None or ex.exam_id == target.id:
        return ex
    row = Exercise(
        teacher_id=target.teacher_id,
        name=ex.name,
        topic_tag=ex.topic_tag,
        grade=ex.grade,
        subject=ex.subject,
        variant_key=ex.variant_key,
        code_withheld=ex.code_withheld,
        version=1,
        **ex_sharing.content_of(ex),
    )
    db.add(row)
    await db.flush()
    await ex_sharing.copy_resources(ex.id, row.id, db)
    return row


async def copy_logo_override(source_id: uuid.UUID, target_id: uuid.UUID, db: AsyncSession) -> None:
    """Carry the exam's own logo choice; without one the target follows its own account logo."""
    current = await get_exam_logo(target_id, db)
    if current is not None:
        await db.delete(current)
        await db.flush()
    logo = await get_exam_logo(source_id, db)
    if logo is not None:
        db.add(
            ExamLogo(
                exam_id=target_id,
                mode=logo.mode,
                mime_type=logo.mime_type,
                byte_size=logo.byte_size,
                content=logo.content,
            )
        )
