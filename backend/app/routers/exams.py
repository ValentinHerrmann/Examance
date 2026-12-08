"""Exams router — /api/v1/exams/*"""
from __future__ import annotations

import copy
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import Select, delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import (
    DB,
    CurrentTeacher,
    get_exam_for_teacher,
    get_teaching_teacher,
)
from app.middleware.rate_limit import limiter
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.logo import ExamLogo
from app.models.teacher import Teacher
from app.schemas.exam import (
    ExamCreate,
    ExamDuplicate,
    ExamResponse,
    ExamSummaryResponse,
    ExamUpdate,
    ExerciseLinkCreate,
    ExerciseResponse,
    PseudonymList,
    PseudonymRekey,
    PseudonymRekeyResult,
)
from app.services import audit as audit_svc
from app.services import result_deliveries, result_shares, trash
from app.services.capabilities import require_server_results_writable
from app.services.exam_queries import (
    ExerciseRow,
    exam_response,
    exercise_response,
    fetch_exam_exercises,
    fetch_exam_mc_groups,
    find_own_course,
    find_own_exercise,
    load_exam_response,
    load_exam_responses,
    load_exam_summaries,
)
from app.services.exam_versions import (
    apply_page_code_rule,
    create_versions,
    default_version_id,
    fetch_exam_versions,
    replace_versions,
    resolve_version_id,
)
from app.services.latex_score import parse_exercise_score
from app.services.logo import get_exam_logo
from app.services.overview_flags import archived_since
from app.services.pseudonyms import exam_pseudonyms, rekey

router = APIRouter(prefix="/exams", tags=["exams"], dependencies=[Depends(get_teaching_teacher)])


# Plain header columns that create, update and duplicate treat alike.
_HEADER_FIELDS = (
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
# What a duplicate takes over; the title, retention and versions are set separately.
_COPIED_FIELDS = (*_HEADER_FIELDS, "extra_notes", "course_id")
# Update keeps the stored value for a null here, except `topic` (null or blank clears it).
_UPDATED_FIELDS = {"title", "retention_until", *_HEADER_FIELDS}


async def _resolve_linkable_exercise(
    exercise_id: uuid.UUID, teacher: Teacher, db: AsyncSession
) -> Exercise:
    """Load an exercise *teacher* may place into their own exam: only their own. A shared exercise is copied first (issue #65): linking another account's row would let its owner's edit or deletion cascade into this exam and its scores. Anything else raises 404."""
    ex = await find_own_exercise(db, teacher.id, exercise_id)
    if ex is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Referenced exercise not found.",
        )
    return ex


async def _linkable_course(course_id: uuid.UUID, teacher: Teacher, db: AsyncSession) -> uuid.UUID:
    """Only the teacher's own course may be linked (issue #374); anything else is 404."""
    if await find_own_course(db, teacher.id, course_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
            headers={"code": "ERR_COURSE_NOT_FOUND"},
        )
    return course_id


def _resolve_mc_group_id(
    client_group_id: uuid.UUID | None,
    id_map: dict[uuid.UUID, uuid.UUID],
) -> uuid.UUID | None:
    """Map a client-supplied MC group id onto the group just persisted for this exam. An id that is not in *id_map* does not belong to this exam's groups and is rejected rather than stored verbatim."""
    if client_group_id is None:
        return None
    resolved = id_map.get(client_group_id)
    if resolved is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unknown mc_group_id for this exam.",
        )
    return resolved


def _dedupe_exercise_links(
    links: list[ExerciseLinkCreate], default_version: uuid.UUID
) -> list[ExerciseLinkCreate]:
    """Collapse repeated exercise_ids within one version. (version_id, exercise_id) is the primary key, so a duplicate (e.g. standalone and as an MC group member) would raise an IntegrityError (500). MC group membership wins, else the first entry."""
    kept: dict[tuple[uuid.UUID, uuid.UUID], ExerciseLinkCreate] = {}
    order: list[tuple[uuid.UUID, uuid.UUID]] = []
    for link in links:
        key = (link.version_id or default_version, link.exercise_id)
        existing = kept.get(key)
        if existing is None:
            kept[key] = link
            order.append(key)
        elif existing.mc_group_id is None and link.mc_group_id is not None:
            kept[key] = link
    return [kept[k] for k in order]


def _own_exams(
    teacher_id: uuid.UUID, grade: str | None, subject: str | None, search: str | None
) -> Select[tuple[Exam]]:
    """The teacher's live exams with the list filters, newest first."""
    query = select(Exam).where(
        Exam.teacher_id == teacher_id,
        Exam.deleted_at.is_(None),
    )

    if grade:
        query = query.where(Exam.grade == grade)

    if subject:
        query = query.where(Exam.fach == subject)

    if search:
        search_pattern = f"%{search}%"
        query = query.where(
            or_(
                Exam.title.ilike(search_pattern),
                Exam.grade.ilike(search_pattern),
                Exam.klasse.ilike(search_pattern),
                Exam.fach.ilike(search_pattern),
                Exam.topic.ilike(search_pattern),
            )
        )

    return query.order_by(Exam.created_at.desc())


@router.get("")
async def list_exams(
    db: DB,
    teacher: CurrentTeacher,
    grade: str | None = None,
    subject: str | None = None,
    search: str | None = None,
) -> list[ExamResponse]:
    """List all non-deleted exams belonging to the authenticated teacher."""
    result = await db.execute(_own_exams(teacher.id, grade, subject, search))
    return await load_exam_responses(list(result.scalars().all()), db)


@router.get("/summaries")
async def list_exam_summaries(
    db: DB,
    teacher: CurrentTeacher,
    grade: str | None = None,
    subject: str | None = None,
    search: str | None = None,
) -> list[ExamSummaryResponse]:
    """The same exams as `GET /exams` without LaTeX, exercises and MC groups, plus their counts: for overviews (issue #414)."""
    result = await db.execute(_own_exams(teacher.id, grade, subject, search))
    return await load_exam_summaries(list(result.scalars().all()), db)


class _Versions:
    """The exam's version ids, for resolving the version a link or MC group names."""

    def __init__(self, versions: list[ExamVersion]) -> None:
        self.known = {v.id for v in versions}
        self.default = default_version_id(versions)

    def resolve(self, requested: uuid.UUID | None) -> uuid.UUID:
        return resolve_version_id(requested, self.known, self.default)


async def _persist_mc_groups(
    exam_id: uuid.UUID,
    mc_groups_data: list[Any],
    versions: _Versions,
    db: AsyncSession,
) -> dict[uuid.UUID, uuid.UUID]:
    """Create ExamMcGroup rows and return the {client_id: db_id} mapping. A client-supplied id is kept verbatim, like Exam.id and Exercise.id: minting a fresh one would desync the client's local (IndexedDB) group records on every write."""
    id_map: dict[uuid.UUID, uuid.UUID] = {}
    for g in mc_groups_data:
        group_id = g.id or uuid.uuid4()
        group = ExamMcGroup(
            id=group_id,
            exam_id=exam_id,
            version_id=versions.resolve(g.version_id),
            title=g.title,
            scoring_text=g.scoring_text,
            order_index=g.order_index,
        )
        db.add(group)
        # Both directions resolve, so a payload may address a group either by the id it sent or by the id a previous response handed back.
        id_map[group_id] = group_id
        if g.id is not None:
            id_map[g.id] = group_id
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An MC group with this id already exists.",
        ) from None
    return id_map


async def _link_library_exercises(
    body: ExamCreate,
    exam_id: uuid.UUID,
    mc_group_id_map: dict[uuid.UUID, uuid.UUID],
    versions: _Versions,
    teacher: Teacher,
    db: AsyncSession,
) -> tuple[list[ExerciseRow], int]:
    """Links the library exercises named by `exercise_links` (mc-aware) or the legacy `exercise_ids`; returns the rows and the next order index."""
    linked: list[ExerciseRow] = []
    order = 1
    if body.exercise_links:
        for link_data in _dedupe_exercise_links(body.exercise_links, versions.default):
            ex = await _resolve_linkable_exercise(link_data.exercise_id, teacher, db)
            resolved_group_id = _resolve_mc_group_id(link_data.mc_group_id, mc_group_id_map)
            version_id = versions.resolve(link_data.version_id)
            effective_order = link_data.order_index or order
            link = ExamExercise(
                exam_id=exam_id,
                version_id=version_id,
                exercise_id=ex.id,
                order_index=effective_order,
                mc_group_id=resolved_group_id,
                sub_index=link_data.sub_index,
            )
            db.add(link)
            linked.append((ex, effective_order, resolved_group_id, link_data.sub_index, version_id))
            order = effective_order + 1
    elif body.exercise_ids:
        for eid in body.exercise_ids:
            ex = await _resolve_linkable_exercise(eid, teacher, db)
            link = ExamExercise(
                exam_id=exam_id, version_id=versions.default, exercise_id=ex.id, order_index=order
            )
            db.add(link)
            linked.append((ex, order, None, None, versions.default))
            order += 1
    return linked, order


async def _create_inline_exercises(
    body: ExamCreate,
    exam_id: uuid.UUID,
    mc_group_id_map: dict[uuid.UUID, uuid.UUID],
    versions: _Versions,
    teacher: Teacher,
    db: AsyncSession,
    linked: list[ExerciseRow],
    order: int,
) -> None:
    """Creates the exam's inline exercises and links them after the library ones."""
    for ex_data in body.exercises or []:
        computed_score = (
            parse_exercise_score(ex_data.latex_body)
            if ex_data.latex_body
            else ex_data.max_points
        )
        ex = Exercise(
            teacher_id=teacher.id,
            name=ex_data.name,
            topic_tag=ex_data.topic_tag,
            latex_body=None if ex_data.code_withheld else ex_data.latex_body,
            code_withheld=ex_data.code_withheld,
            max_points=computed_score,
            version=1,
            question_type=ex_data.question_type,
            correct_answers=ex_data.correct_answers,
            penalty=ex_data.penalty,
        )
        db.add(ex)
        await db.flush()

        resolved_group_id = _resolve_mc_group_id(ex_data.mc_group_id, mc_group_id_map)

        link = ExamExercise(
            exam_id=exam_id,
            version_id=versions.default,
            exercise_id=ex.id,
            order_index=order,
            mc_group_id=resolved_group_id,
            sub_index=ex_data.sub_index,
        )
        db.add(link)
        linked.append((ex, order, resolved_group_id, ex_data.sub_index, versions.default))
        order += 1


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_exam(
    body: ExamCreate,
    db: DB,
    teacher: CurrentTeacher,
) -> ExamResponse:
    """Create a new exam and live-link exercises from library or inline creation."""
    kwargs = {
        **{name: getattr(body, name) for name in ("title", "retention_until", *_HEADER_FIELDS)},
        "teacher_id": teacher.id,
        "pseudonym_version": body.pseudonym_version,
        "extra_notes": body.extra_notes.model_dump() if body.extra_notes else None,
        "step_checks": body.step_checks,
    }
    if body.id:
        kwargs["id"] = body.id
    if body.course_id is not None:
        kwargs["course_id"] = await _linkable_course(body.course_id, teacher, db)
    exam = Exam(**kwargs)
    db.add(exam)
    # Client-chosen ids let local-mode records keep their UUID when syncing. A collision must be a deterministic 409, not an IntegrityError surfacing as a 500 — which would distinguish "id exists" from "id is free".
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An exam with this id already exists.",
        ) from None

    version_rows = await create_versions(exam, body.versions, body.page_breaks, db)
    versions = _Versions(version_rows)
    # Persist MC groups first so we can map client IDs to DB IDs
    mc_group_id_map: dict[uuid.UUID, uuid.UUID] = {}
    if body.mc_groups:
        mc_group_id_map = await _persist_mc_groups(exam.id, body.mc_groups, versions, db)

    linked_exercises, order = await _link_library_exercises(
        body, exam.id, mc_group_id_map, versions, teacher, db
    )
    await _create_inline_exercises(
        body, exam.id, mc_group_id_map, versions, teacher, db, linked_exercises, order
    )

    await db.flush()
    mc_groups = await fetch_exam_mc_groups(exam.id, db)
    return exam_response(exam, linked_exercises, mc_groups, version_rows)


@router.post(
    "/{exam_id}/duplicate", status_code=status.HTTP_201_CREATED
)
@limiter.limit("60/hour")
async def duplicate_exam(
    request: Request,
    body: ExamDuplicate,
    db: DB,
    source: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: CurrentTeacher,
) -> ExamResponse:
    """Copy an exam's header, settings, MC groups and exercise links into a new exam (issue #121). Never copies results: students, submissions and scores belong to the source only."""
    exam = Exam(
        teacher_id=teacher.id,
        title=f"{source.title} (Kopie)"[:500],
        retention_until=body.retention_until,
        pseudonym_version=body.pseudonym_version,
        **{name: copy.deepcopy(getattr(source, name)) for name in _COPIED_FIELDS},
    )
    db.add(exam)
    await db.flush()

    source_versions = await fetch_exam_versions(source.id, db)
    version_map: dict[uuid.UUID, ExamVersion] = {}
    for v in source_versions:
        version_map[v.id] = ExamVersion(
            id=uuid.uuid4(), exam_id=exam.id, kind=v.kind, label=v.label,
            order_index=v.order_index, datum=v.datum,
        )
    db.add_all(version_map.values())
    await db.flush()
    first_version = version_map[source_versions[0].id].id

    group_map: dict[uuid.UUID, uuid.UUID] = {}
    for g in await fetch_exam_mc_groups(source.id, db):
        new_group = ExamMcGroup(
            exam_id=exam.id, version_id=version_map[g.version_id].id, title=g.title,
            scoring_text=g.scoring_text, order_index=g.order_index,
        )
        db.add(new_group)
        await db.flush()
        group_map[g.id] = new_group.id

    # Page breaks name exercise or MC-group ids, so they follow every id that changes.
    item_map: dict[str, str] = {str(old): str(new) for old, new in group_map.items()}
    for ex, order, gid, sidx, vid in await fetch_exam_exercises(source.id, db):
        if ex.exam_id is not None:
            legacy_id = str(ex.id)
            # A legacy row belongs to its exam and dies with it: give the copy its own row.
            ex = Exercise(
                teacher_id=teacher.id,
                name=ex.name,
                topic_tag=ex.topic_tag,
                latex_body=ex.latex_body,
                code_withheld=ex.code_withheld,
                max_points=ex.max_points,
                version=1,
                question_type=ex.question_type,
                correct_answers=copy.deepcopy(ex.correct_answers),
                penalty=ex.penalty,
            )
            db.add(ex)
            await db.flush()
            item_map[legacy_id] = str(ex.id)
        db.add(
            ExamExercise(
                exam_id=exam.id,
                version_id=version_map[vid].id if vid else first_version,
                exercise_id=ex.id,
                order_index=order,
                mc_group_id=group_map.get(gid) if gid else None,
                sub_index=sidx,
            )
        )

    for v in source_versions:
        if v.page_breaks:
            version_map[v.id].page_breaks = [item_map.get(item, item) for item in v.page_breaks]

    logo = await get_exam_logo(source.id, db)
    if logo is not None:
        db.add(
            ExamLogo(
                exam_id=exam.id,
                mode=logo.mode,
                mime_type=logo.mime_type,
                byte_size=logo.byte_size,
                content=logo.content,
            )
        )
    await db.flush()
    await audit_svc.log(db, request, teacher, "EXAM_DUPLICATED", exam.id)
    return await load_exam_response(exam, db)


@router.get("/{exam_id}")
async def get_exam(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> ExamResponse:
    """Get exam details with live-linked exercises."""
    return await load_exam_response(exam, db)


@router.get("/{exam_id}/exercises")
async def list_exam_exercises(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ExerciseResponse]:
    """Get exercises linked to a specific exam."""
    default = default_version_id(await fetch_exam_versions(exam.id, db))
    return [exercise_response(row, default) for row in await fetch_exam_exercises(exam.id, db)]


async def _trash_dropped_links(
    body: ExamUpdate, exam: Exam, trash_scope: trash.TrashScope, db: AsyncSession
) -> None:
    """Copy the exercise links, MC groups and versions this edit drops into the trash (issue #125)."""
    kept_groups = {g.id for g in body.mc_groups if g.id} if body.mc_groups is not None else None
    kept_versions = {v.id for v in body.versions} if body.versions is not None else None
    default = default_version_id(await fetch_exam_versions(exam.id, db))
    kept: set[tuple[uuid.UUID, uuid.UUID]] | None
    if body.exercise_links is not None:
        kept = {(link.version_id or default, link.exercise_id) for link in body.exercise_links}
    elif body.exercise_ids is not None:
        kept = {(default, eid) for eid in body.exercise_ids}
    else:
        kept = None
    if kept is None and kept_groups is None and kept_versions is None:
        return
    snap = await trash.snapshot_exam_links(
        db, exam.id, kept_links=kept, kept_groups=kept_groups, kept_versions=kept_versions
    )
    await trash_scope.capture(db, "exam_links", snap, label=trash.exam_label(exam), exam_id=exam.id)


def _apply_exam_fields(body: ExamUpdate, exam: Exam) -> None:
    for name, value in body.model_dump(exclude_unset=True, include=_UPDATED_FIELDS).items():
        # Null clears these; for every other field it means "leave as it is".
        if value is not None or name in ("topic", "duration_minutes", "reading_minutes"):
            setattr(exam, name, value)
    if "step_checks" in body.model_fields_set:
        exam.step_checks = body.step_checks or None
    if "extra_notes" in body.model_fields_set:
        exam.extra_notes = body.extra_notes.model_dump() if body.extra_notes else None
    if body.is_favorite is not None:
        exam.is_favorite = body.is_favorite
    if body.archived is not None:
        exam.archived_at = archived_since(exam.archived_at, body.archived)


async def _apply_versions(body: ExamUpdate, exam: Exam, db: AsyncSession) -> _Versions:
    """Replaces the versions when the body names them; older clients' `page_breaks` go to the first version."""
    if body.versions is not None:
        rows = await replace_versions(exam, body.versions, db)
    else:
        rows = await fetch_exam_versions(exam.id, db)
        if "page_breaks" in body.model_fields_set:
            rows[0].page_breaks = body.page_breaks or None
        apply_page_code_rule(exam, rows)
    return _Versions(rows)


async def _replace_mc_groups(
    body: ExamUpdate, exam: Exam, versions: _Versions, db: AsyncSession
) -> dict[uuid.UUID, uuid.UUID]:
    """Swaps the exam's MC groups for the body's, or maps the groups already on it; returns the client-to-DB id map."""
    if body.mc_groups is not None:
        # Detach the links before dropping the groups. exam_exercises.mc_group_id is a real FK, so deleting a group would otherwise take its member rows with it — silently removing those exercises from the exam.
        await db.execute(
            update(ExamExercise)
            .where(ExamExercise.exam_id == exam.id)
            .values(mc_group_id=None, sub_index=None)
        )
        await db.execute(delete(ExamMcGroup).where(ExamMcGroup.exam_id == exam.id))
        await db.flush()
        return await _persist_mc_groups(exam.id, body.mc_groups, versions, db)
    # Groups untouched: links may still address the groups already on the exam.
    existing_groups = await fetch_exam_mc_groups(exam.id, db)
    return {g.id: g.id for g in existing_groups}


async def _replace_exercise_links(
    body: ExamUpdate,
    exam: Exam,
    mc_group_id_map: dict[uuid.UUID, uuid.UUID],
    versions: _Versions,
    teacher: Teacher,
    db: AsyncSession,
) -> None:
    """Rebuilds the exam's exercise links from `exercise_links` or the legacy `exercise_ids`; neither given leaves them alone."""
    if body.exercise_links is not None:
        await db.execute(delete(ExamExercise).where(ExamExercise.exam_id == exam.id))
        await db.flush()
        for link_data in _dedupe_exercise_links(body.exercise_links, versions.default):
            ex = await _resolve_linkable_exercise(link_data.exercise_id, teacher, db)
            resolved_group_id = _resolve_mc_group_id(link_data.mc_group_id, mc_group_id_map)
            db.add(ExamExercise(
                exam_id=exam.id,
                version_id=versions.resolve(link_data.version_id),
                exercise_id=ex.id,
                order_index=link_data.order_index,
                mc_group_id=resolved_group_id,
                sub_index=link_data.sub_index,
            ))
    elif body.exercise_ids is not None:
        await db.execute(delete(ExamExercise).where(ExamExercise.exam_id == exam.id))
        order = 1
        for eid in body.exercise_ids:
            ex = await _resolve_linkable_exercise(eid, teacher, db)
            db.add(ExamExercise(
                exam_id=exam.id, version_id=versions.default, exercise_id=ex.id, order_index=order
            ))
            order += 1


@router.patch("/{exam_id}")
async def update_exam(
    body: ExamUpdate,
    trash_scope: trash.Trash,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: CurrentTeacher,
    db: DB,
) -> ExamResponse:
    """Update exam details and exercise links."""
    _apply_exam_fields(body, exam)
    if "course_id" in body.model_fields_set:
        exam.course_id = (
            await _linkable_course(body.course_id, teacher, db) if body.course_id else None
        )

    await _trash_dropped_links(body, exam, trash_scope, db)
    versions = await _apply_versions(body, exam, db)
    mc_group_id_map = await _replace_mc_groups(body, exam, versions, db)
    await _replace_exercise_links(body, exam, mc_group_id_map, versions, teacher, db)

    await db.flush()
    return await load_exam_response(exam, db)


@router.delete("/{exam_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exam(
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> None:
    """Delete an exam with its links, logo and results; the trash keeps a copy for RETENTION_GRACE_DAYS (issue #125). Scan files stay until the trash entry is erased."""
    snap = await trash.snapshot_exam(db, exam)
    await trash_scope.capture(db, "exam", snap, label=trash.exam_label(exam), exam_id=exam.id)
    # Legacy exercises still name their exam (ON DELETE CASCADE) and may be linked elsewhere: detach them, they stay in the library.
    await db.execute(update(Exercise).where(Exercise.exam_id == exam.id).values(exam_id=None))
    # Students' result links are not captured: restoring the exam must not revive them (issue #207).
    await result_shares.drop_exams(db, [exam.id])
    await result_deliveries.drop_exams(db, [exam.id])
    await snap.delete(db)


@router.get("/{exam_id}/pseudonyms")
async def list_exam_pseudonyms(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> PseudonymList:
    """Every pseudonym value of the exam, soft-deleted rows included, and their version: the input of a client-side rekey (issue #177). Reads are never gated."""
    return PseudonymList(
        pseudonym_version=exam.pseudonym_version,
        values=sorted(await exam_pseudonyms(db, exam.id)),
    )


@router.post(
    "/{exam_id}/pseudonyms/rekey",
    dependencies=[Depends(require_server_results_writable)],
)
async def rekey_exam_pseudonyms(
    body: PseudonymRekey,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> PseudonymRekeyResult:
    """Renames every pseudonym of the exam to the client's keyed HMAC and moves its version (issue #177). Compare-and-set on `from_version`; `changed: false` when already done; 422 unless the pairs cover every value."""
    return await rekey(db, exam.id, body)
