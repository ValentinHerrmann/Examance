"""Copying an exam's structure (versions, MC groups, exercise links, page breaks, logo override) onto another exam: the one keeper for Duplicate (#121), forking a shared exam and exam resync (#251). Never copies results."""
from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable, Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.logo import ExamLogo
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
)

# Maps a source exercise to the row the target links (the same own row, a fresh own row or a fork); None leaves it out.
ExerciseMapper = Callable[[Exercise], Awaitable[Exercise | None]]


async def clone_exam_structure(
    source: Exam,
    target: Exam,
    db: AsyncSession,
    exercise_for: ExerciseMapper | Mapping[uuid.UUID, Exercise],
    *,
    version_ids: dict[uuid.UUID, uuid.UUID] | None = None,
    logo: bool = True,
) -> dict[uuid.UUID, uuid.UUID]:
    """Rebuild *target*'s versions, MC groups and links from *source*; returns source version id -> target version id. *target* must hold no links or MC groups in the versions it rebuilds; other target versions (kept for their submissions) are left alone (source id -> kept target id, updated in place, so submissions keep theirs). A mapping as *exercise_for* links only the source exercises it names."""
    source_versions = await fetch_exam_versions(source.id, db)
    version_map = await _clone_versions(source_versions, target, db, version_ids or {})
    group_map: dict[uuid.UUID, uuid.UUID] = {}
    for g in await fetch_exam_mc_groups(source.id, db):
        new_group = ExamMcGroup(
            exam_id=target.id, version_id=version_map[g.version_id].id, title=g.title,
            scoring_text=g.scoring_text, order_index=g.order_index,
        )
        db.add(new_group)
        await db.flush()
        group_map[g.id] = new_group.id

    # Page breaks name exercise or MC-group ids, so they follow every id that changes.
    item_map: dict[str, str] = {str(old): str(new) for old, new in group_map.items()}
    item_map |= await _clone_links(
        source, target, db, exercise_for, version_map, group_map, version_map[source_versions[0].id].id
    )
    for v in source_versions:
        version_map[v.id].page_breaks = (
            [item_map.get(item, item) for item in v.page_breaks] if v.page_breaks else None
        )
    if logo:
        await copy_logo_override(source.id, target.id, db)
    await db.flush()
    return {sid: row.id for sid, row in version_map.items()}


async def _clone_versions(
    source_versions: list[ExamVersion], target: Exam, db: AsyncSession, version_ids: dict[uuid.UUID, uuid.UUID]
) -> dict[uuid.UUID, ExamVersion]:
    """Source version id -> the target's version: a kept one updated in place, else a new row."""
    existing = {v.id: v for v in await fetch_exam_versions(target.id, db)}
    version_map: dict[uuid.UUID, ExamVersion] = {}
    for v in source_versions:
        kept = existing.get(version_ids.get(v.id, uuid.uuid4()))
        if kept is not None:
            kept.kind, kept.label, kept.order_index, kept.datum = v.kind, v.label, v.order_index, v.datum
            version_map[v.id] = kept
            continue
        row = ExamVersion(
            id=uuid.uuid4(), exam_id=target.id, kind=v.kind, label=v.label,
            order_index=v.order_index, datum=v.datum,
        )
        db.add(row)
        version_map[v.id] = row
    await db.flush()
    return version_map


async def _map_exercise(exercise_for: ExerciseMapper | Mapping[uuid.UUID, Exercise], ex: Exercise) -> Exercise | None:
    if isinstance(exercise_for, Mapping):
        return exercise_for.get(ex.id)
    return await exercise_for(ex)


async def _clone_links(
    source: Exam,
    target: Exam,
    db: AsyncSession,
    exercise_for: ExerciseMapper | Mapping[uuid.UUID, Exercise],
    version_map: dict[uuid.UUID, ExamVersion],
    group_map: dict[uuid.UUID, uuid.UUID],
    first_version: uuid.UUID,
) -> dict[str, str]:
    """Link the mapped exercises into *target*; returns old exercise id -> new id for page breaks."""
    item_map: dict[str, str] = {}
    mapped: dict[uuid.UUID, Exercise | None] = {}
    taken: set[tuple[uuid.UUID, uuid.UUID]] = set()
    for ex, order, gid, sidx, vid in await fetch_exam_exercises(source.id, db):
        if ex.id not in mapped:
            mapped[ex.id] = await _map_exercise(exercise_for, ex)
        new_ex = mapped[ex.id]
        if new_ex is None:
            continue
        if new_ex.id != ex.id:
            item_map[str(ex.id)] = str(new_ex.id)
        version_id = version_map[vid].id if vid else first_version
        if (version_id, new_ex.id) in taken:
            continue
        taken.add((version_id, new_ex.id))
        db.add(
            ExamExercise(
                exam_id=target.id,
                version_id=version_id,
                exercise_id=new_ex.id,
                order_index=order,
                mc_group_id=group_map.get(gid) if gid else None,
                sub_index=sidx,
            )
        )
    return item_map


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
