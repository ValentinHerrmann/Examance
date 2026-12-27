"""Exam sharing, forking and resync (issue #251, docs/dev/exam_sharing.md). Visibility is decided only in app/services/exam_sharing.py. Registered before the exams router: `/exams/shared` and `/exams/sync-status` must match before `/exams/{exam_id}`."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import DB, TeachingTeacher, get_exam_for_teacher, get_teaching_teacher
from app.errors import api_error
from app.middleware.rate_limit import account_key, limiter
from app.models.exam import Exam
from app.models.exercise_group import ExerciseGroup
from app.models.teacher import Teacher
from app.schemas.exam import ExamResponse
from app.schemas.exam_sharing import (
    ExamBulkSharingResult,
    ExamBulkSharingUpdate,
    ExamCopyRequest,
    ExamMergePreview,
    ExamResyncExercise,
    ExamResyncPreview,
    ExamResyncPreviewRequest,
    ExamResyncRequest,
    ExamShareDefaultUpdate,
    ExamSharingResult,
    ExamSharingUpdate,
    ExamSyncStatusItem,
    SharedExamDetail,
    SharedExamExercise,
    SharedExamSummary,
)
from app.schemas.fork_network import NetworkInfo
from app.services import audit as audit_svc
from app.services import exam_merge_preview as merge_preview
from app.services import exam_resync as resync
from app.services import exam_sharing as sharing
from app.services import exercise_sharing as ex_sharing
from app.services import fork_network
from app.services.capabilities import ensure_exercise_sharing, require_exercise_sharing
from app.services.exam_copy import structure_of
from app.services.exam_merge import rekey, structure_differs
from app.services.exam_queries import ExerciseRow, exam_response, load_exam_response
from app.services.latex_resources import resource_response
from app.services.logo import resolve_logo

router = APIRouter(prefix="/exams", tags=["exam-sharing"], dependencies=[Depends(get_teaching_teacher)])

SharingTeacher = Annotated[Teacher, Depends(require_exercise_sharing)]
OwnExam = Annotated[Exam, Depends(get_exam_for_teacher)]

_EXERCISE_FIELDS = SharedExamExercise.model_fields.keys() - {
    "shared_by_email", "order_index", "mc_group_id", "sub_index", "version_id", "shared_at", "network"
}


def _first_version_rows(parts: sharing.ExamParts) -> list[ExerciseRow]:
    first = parts.versions[0].id if parts.versions else None
    return [r for r in parts.rows if r[4] in (None, first)]


def _summary(
    parts: sharing.ExamParts, email: str, network: NetworkInfo
) -> SharedExamSummary:
    exam = parts.exam
    first = {r[0].id: r[0] for r in _first_version_rows(parts)}
    return SharedExamSummary(
        id=exam.id,
        **{n: getattr(exam, n) for n in sharing.EXAM_CONTENT_FIELDS},
        exercise_count=len(first),
        total_points=sum(float(ex.max_points or 0) for ex in first.values()),
        version_labels=[v.label for v in parts.versions],
        shared_at=exam.shared_at,
        shared_by_email=email,
        network=network,
    )


def _detail(parts: sharing.ExamParts, email: str) -> SharedExamDetail:
    exam = parts.exam
    full = exam_response(exam, parts.rows, parts.groups, parts.versions)
    default = parts.versions[0].id if parts.versions else None
    return SharedExamDetail(
        id=exam.id,
        **{n: getattr(exam, n) for n in sharing.EXAM_CONTENT_FIELDS},
        shared_at=exam.shared_at,
        shared_by_email=email,
        fingerprint=sharing.exam_fingerprint(parts),
        versions=full.versions,
        mc_groups=full.mc_groups,
        exercises=[
            SharedExamExercise(
                **{f: getattr(ex, f) for f in _EXERCISE_FIELDS},
                shared_by_email=email,
                order_index=order,
                mc_group_id=gid,
                sub_index=sidx,
                version_id=vid or default,
            )
            for ex, order, gid, sidx, vid in parts.rows
        ],
    )


def _matches(exam: Exam, search: str | None) -> bool:
    if not search:
        return True
    needle = search.casefold()
    return any(needle in (getattr(exam, f) or "").casefold() for f in ("title", "topic", "fach", "testart"))


@router.get("/shared")
@limiter.limit("60/minute", key_func=account_key)
async def list_shared_exams(
    request: Request,  # Required by slowapi for rate limiting
    db: DB,
    teacher: SharingTeacher,
    search: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[SharedExamSummary]:
    """Exams other accounts shared, one network per original with its forks that have own changes (read-only; copy to use). Paged by network."""
    found = (
        await db.execute(
            select(Exam, Teacher.email)
            .join(Teacher, Teacher.id == Exam.teacher_id)
            .where(sharing.shared_with_clause(teacher))
            .order_by(Exam.title.asc(), Exam.id.asc())
        )
    ).tuples().all()
    emails = {exam.id: email for exam, email in found}
    exams = [exam for exam, _ in found]
    # Only forks need a fingerprint (own changes since their sync); originals are loaded when listed.
    parts = await sharing.load_parts([e for e in exams if e.copied_from_exam_id is not None], db)
    fps = {eid: sharing.exam_fingerprint(p) for eid, p in parts.items()}
    nodes = await fork_network.load_nodes(db, sharing.EXAM_NETWORK, emails)
    networks = fork_network.group_networks(
        exams,
        nodes,
        teacher.id,
        id_of=lambda e: e.id,
        shared_at=lambda e: e.shared_at,
        own_changes=lambda e: e.copied_from_exam_id is not None and fps[e.id] != e.synced_fingerprint,
    )
    placed = fork_network.placements(networks, lambda e: e.id)
    by_id = {e.id: e for e in exams}
    picked = [
        net for net in networks
        if any(_matches(by_id[i], search) for i, p in placed.items() if p.root_id == net.root_id)
    ][offset : offset + limit]
    listed = [item for net in picked for item in (net.head, *net.forks, net.last_shared) if item is not None]
    parts |= await sharing.load_parts([e for e in listed if e.id not in parts], db)
    out: list[SharedExamSummary] = []
    for net in picked:
        for item in [net.head, *net.forks, net.last_shared]:
            if item is None:
                continue
            place = placed[item.id]
            parent = nodes[item.id].parent_id if item.id in nodes else None
            info = NetworkInfo(
                root_id=place.root_id,
                role=place.role,
                head_state=place.head_state,
                unchanged_forks=place.unchanged_forks,
                forked_from_email=emails.get(parent) if parent else None,
            )
            out.append(_summary(parts[item.id], emails[item.id], info))
    return out


@router.get("/sync-status")
async def exam_sync_status(db: DB, teacher: SharingTeacher) -> list[ExamSyncStatusItem]:
    """For each own fork: whether its parent changed since the last sync. "source_unavailable" does not tell unshared from deleted, on purpose."""
    forks = list(
        await db.scalars(
            select(Exam).where(
                Exam.teacher_id == teacher.id,
                Exam.copied_from_exam_id.is_not(None),
                Exam.deleted_at.is_(None),
            )
        )
    )
    if not forks:
        return []
    sources = list(
        await db.scalars(
            select(Exam).where(
                Exam.id.in_({f.copied_from_exam_id for f in forks}),
                sharing.shared_with_clause(teacher),
            )
        )
    )
    fps = await sharing.fingerprints_of([*forks, *sources], db)
    out: list[ExamSyncStatusItem] = []
    for fork in forks:
        src_fp = fps.get(fork.copied_from_exam_id) if fork.copied_from_exam_id else None
        state: resync.SyncState = "update_available"
        if src_fp is None:
            state = "source_unavailable"
        elif src_fp == fork.synced_fingerprint:
            state = "up_to_date"
        modified = fps[fork.id] != fork.synced_fingerprint
        out.append(
            ExamSyncStatusItem(
                exam_id=fork.id,
                state=state,
                locally_modified=modified,
                proposable=src_fp is not None and modified and fps[fork.id] != src_fp,
            )
        )
    return out


@router.put("/sharing/default", status_code=status.HTTP_204_NO_CONTENT)
async def set_exam_share_default(
    request: Request, body: ExamShareDefaultUpdate, teacher: TeachingTeacher, db: DB
) -> None:
    """Remember the answer to the share question on exam creation. Choosing "always share" needs the sharing switch; it is standing consent, so it is audited."""
    if body.share_new_exams:
        ensure_exercise_sharing(teacher)
    teacher.share_new_exams = body.share_new_exams
    await audit_svc.log(db, request, teacher, "EXAM_SHARE_DEFAULT_CHANGED", teacher.id)
    await db.flush()


async def _share_exam(
    request: Request, exam: Exam, teacher: Teacher, shared: bool, db: AsyncSession
) -> int:
    """Share or unshare one own exam; sharing also shares its own exercise groups in the library. Returns how many groups were newly shared. Unsharing leaves the library alone."""
    if not shared:
        if sharing.set_exam_shared(exam, False):
            await audit_svc.log(db, request, teacher, "EXAM_UNSHARED", exam.id)
        return 0
    parts = (await sharing.load_parts([exam], db))[exam.id]
    withheld = sharing.withheld_exercises(parts)
    if withheld:
        raise sharing.withheld_error(withheld)
    newly = 0
    for gid in sorted(sharing.own_library_groups(parts, teacher)):
        group = await db.get(ExerciseGroup, gid)
        if group is None or group.teacher_id != teacher.id:
            continue
        if await ex_sharing.group_fully_shared(group, teacher, db):
            continue
        await ex_sharing.share_group(group, teacher, db, True)
        await audit_svc.log(db, request, teacher, "EXERCISE_SHARED", group.id)
        newly += 1
    if sharing.set_exam_shared(exam, True):
        await audit_svc.log(db, request, teacher, "EXAM_SHARED", exam.id)
    return newly


@router.post("/sharing/bulk")
async def set_exam_sharing_bulk(
    request: Request, body: ExamBulkSharingUpdate, db: DB, teacher: TeachingTeacher
) -> ExamBulkSharingResult:
    """Share or stop sharing the chosen own exams. Exams with withheld exercise code are skipped and listed; stopping is never gated."""
    if body.shared:
        ensure_exercise_sharing(teacher)
    exams = list(
        await db.scalars(
            select(Exam).where(
                Exam.id.in_(body.exam_ids), Exam.teacher_id == teacher.id, Exam.deleted_at.is_(None)
            )
        )
    )
    result = ExamBulkSharingResult(exams=0, skipped_withheld=[])
    for exam in exams:
        try:
            result.library_groups_shared += await _share_exam(request, exam, teacher, body.shared, db)
        except HTTPException as err:
            if (err.headers or {}).get("code") != "ERR_EXAM_SHARE_WITHHELD":
                raise
            result.skipped_withheld.append(exam.id)
            continue
        result.exams += 1
    await db.flush()
    return result


@router.get("/shared/{exam_id}")
async def get_shared_exam(exam_id: uuid.UUID, db: DB, teacher: SharingTeacher) -> SharedExamDetail:
    """Everything a shared exam prints, for its preview; 404 for anything not shared with the caller."""
    exam = await sharing.shared_exam(db, teacher, exam_id)
    parts = (await sharing.load_parts([exam], db))[exam.id]
    email = await db.scalar(select(Teacher.email).where(Teacher.id == exam.teacher_id))
    return _detail(parts, email or "")


@router.get("/shared/{exam_id}/logo/file")
async def download_shared_exam_logo(exam_id: uuid.UUID, db: DB, teacher: SharingTeacher) -> Response:
    """The logo a shared exam prints (its own or its owner's account logo, as shared); 404 for none."""
    exam = await sharing.shared_exam(db, teacher, exam_id)
    _, logo = await resolve_logo(exam.teacher_id, exam.id, db)
    if logo is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "No logo.", "ERR_LOGO_NOT_FOUND")
    return resource_response(logo.content, logo.mime_type, logo.filename, no_store=True)


@router.post("/shared/{exam_id}/copy", status_code=status.HTTP_201_CREATED)
@limiter.limit("60/hour")
async def copy_shared_exam(
    request: Request, exam_id: uuid.UUID, body: ExamCopyRequest, db: DB, teacher: SharingTeacher
) -> ExamResponse:
    """Fork a shared exam into the caller's exams; its exercises become own forks in the library. Never copies results."""
    source = await sharing.shared_exam(db, teacher, exam_id)
    exam = await sharing.fork_exam(source, teacher, db, body.retention_until, body.pseudonym_version)
    await audit_svc.log(db, request, teacher, "EXAM_COPIED", exam.id)
    return await load_exam_response(exam, db)


@router.put("/{exam_id}/sharing")
async def set_exam_sharing(
    request: Request, body: ExamSharingUpdate, db: DB, exam: OwnExam, teacher: TeachingTeacher
) -> ExamSharingResult:
    """Share an own exam with every account (its own exercise groups too), or stop sharing it. Stopping is never gated; forks stay with their owners."""
    if body.shared:
        ensure_exercise_sharing(teacher)
    newly = await _share_exam(request, exam, teacher, body.shared, db)
    await db.flush()
    return ExamSharingResult(exam=await load_exam_response(exam, db), library_groups_shared=newly)


@router.post("/{exam_id}/share-asked", status_code=status.HTTP_204_NO_CONTENT)
async def mark_exam_share_asked(db: DB, exam: OwnExam) -> None:
    """Record that the owner answered the share question for this exam; it is not asked again."""
    exam.share_asked_at = exam.share_asked_at or datetime.now(UTC)
    await db.flush()


@router.get("/{exam_id}/resync-preview")
async def exam_resync_preview(db: DB, exam: OwnExam, teacher: SharingTeacher) -> ExamResyncPreview:
    """How an own fork differs from its parent: header, and per exercise new, changed, unchanged or removed, with the fingerprint the resync must echo."""
    plan = await resync.plan_resync(exam, teacher, db)
    source = None
    structure_changed = False
    droppable: set[uuid.UUID] = set()
    if plan.source is not None:
        email = await db.scalar(select(Teacher.email).where(Teacher.id == plan.source.exam.teacher_id))
        source = _detail(plan.source, email or "")
        mine = await structure_of(exam.id, db)
        ours = rekey(mine, {str(o): str(s) for o, s in plan.matched.items()})
        structure_changed = structure_differs(ours, await structure_of(plan.source.exam.id, db))
        droppable = await resync.parent_removed(plan, db)
    return ExamResyncPreview(
        exam_id=exam.id,
        state=plan.state,
        locally_modified=plan.locally_modified,
        changed_fields=plan.changed_fields,
        structure_changed=structure_changed,
        source=source,
        exercises=[
            ExamResyncExercise(
                kind=i.kind,
                source_exercise_id=i.source.id if i.source else None,
                own_exercise_id=i.own.id if i.own else None,
                locally_modified=i.locally_modified,
                graded=i.graded,
                droppable=i.own is not None and i.own.id in droppable,
            )
            for i in plan.items
        ],
    )


@router.post("/{exam_id}/resync/merge-preview")
async def exam_resync_merge_preview(
    body: ExamResyncPreviewRequest, db: DB, exam: OwnExam, teacher: SharingTeacher
) -> ExamMergePreview:
    """The fork as an update with these choices would leave it, for its compiled preview; writes nothing."""
    plan = await resync.plan_resync(exam, teacher, db)
    return await merge_preview.resync_preview(
        plan,
        db,
        take=set(body.take_exercise_ids),
        overrides={sid: o.latex_body for sid, o in body.overrides.items()},
        fields=body.fields,
        take_structure=body.structure,
        drop=set(body.drop_exercise_ids),
    )


@router.post("/{exam_id}/resync")
@limiter.limit("60/hour")
async def resync_exam(
    request: Request, body: ExamResyncRequest, db: DB, exam: OwnExam, teacher: SharingTeacher
) -> ExamResponse:
    """Bring an own fork up to its parent: always allowed, graded exercises keep their row, versions with submissions stay. 409 when the parent changed since the reviewed preview or the fork was changed (unless forced)."""
    plan = await resync.plan_resync(exam, teacher, db)
    await resync.apply_resync(
        plan,
        teacher,
        db,
        reviewed=body.source_fingerprint,
        take=set(body.take_exercise_ids),
        keep=set(body.keep_exercise_ids),
        keep_versions=set(body.keep_version_ids),
        fields=body.fields,
        take_structure=body.structure,
        drop=set(body.drop_exercise_ids),
        force=body.force,
        overrides={sid: o.latex_body for sid, o in body.overrides.items()},
    )
    await audit_svc.log(db, request, teacher, "EXAM_RESYNCED", exam.id)
    return await load_exam_response(exam, db)


@router.delete("/{exam_id}/source", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_exam_source(request: Request, db: DB, exam: OwnExam, teacher: TeachingTeacher) -> None:
    """Detach an own fork from its parent: it becomes the original of its own network; its content stays, update notices stop."""
    exam.copied_from_exam_id = None
    exam.network_root_id = None
    exam.synced_fingerprint = None
    await audit_svc.log(db, request, teacher, "EXAM_UNLINKED", exam.id)
    await db.flush()

