"""Submissions router — /api/v1/exams/{id}/submissions"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.dependencies import (
    DB,
    TeachingTeacher,
    agent_lacks,
    agent_scope_refused,
    agent_write_time,
    get_exam_for_teacher,
    get_submission_for_teacher,
    get_teaching_teacher,
)
from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_version import ExamVersion
from app.models.exercise_score import ExerciseScore
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.schemas.binary import GCM_IV_BYTES, decode_b64, encode_b64, encode_b64_or_none
from app.schemas.submission import (
    SubmissionAnnotationsUpdate,
    SubmissionCreate,
    SubmissionResponse,
    SubmissionScoreUpdate,
)
from app.services import erasures, scan_storage, trash, trash_snapshots
from app.services.agent_scopes import SCANS_READ
from app.services.capabilities import ensure_module, require_server_results_writable
from app.services.pseudonyms import require_pseudonym_version
from app.services.scan_storage import (
    SCAN_IV_HEADER,
    SEALED_MEDIA_TYPE,
    has_scan,
    load_scan,
    store_scan,
)
from app.services.tokens import rowcount


def _upload_conflict() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        "A submission with this id already exists, or a parallel upload won the race.",
        "ERR_SUBMISSION_CONFLICT",
    )


def _annotations_changed() -> HTTPException:
    # 412, never 409: the offline queue counts a 409 as applied and would drop the write.
    return api_error(
        status.HTTP_412_PRECONDITION_FAILED,
        "The annotation layer changed since it was read.",
        "ERR_ANNOTATIONS_CHANGED",
    )


def _expected_iv(if_iv_b64: str | None) -> bytes | None:
    if if_iv_b64 is None:
        return None
    return decode_b64(if_iv_b64, "if_annotation_iv_b64", expected_len=GCM_IV_BYTES)


async def _swap_annotations(
    db: AsyncSession,
    sub: ScanSubmission,
    expected: bytes | None,
    ciphertext: bytes | None,
    iv: bytes | None,
    agent_at: datetime | None = None,
) -> None:
    """Compare-and-set of the annotation layer in one UPDATE, so two writers can never both pass the check; 412 when the stored IV is not *expected*."""
    stored = ScanSubmission.annotation_iv
    match = stored.is_(None) if expected is None else stored == expected
    result = await db.execute(
        update(ScanSubmission)
        .where(ScanSubmission.id == sub.id, match)
        .values(annotation_ciphertext=ciphertext, annotation_iv=iv, annotation_agent_at=agent_at)
        .execution_options(synchronize_session=False)
    )
    if rowcount(result) != 1:
        raise _annotations_changed()
    await db.refresh(sub, ["annotation_ciphertext", "annotation_iv", "annotation_agent_at"])


router = APIRouter(
    prefix="/exams/{exam_id}/submissions",
    tags=["submissions"],
    dependencies=[Depends(get_teaching_teacher)],
)


async def _live_submission(
    sub_id: uuid.UUID,
    db: DB,
    exam: Exam = Depends(get_exam_for_teacher),
) -> ScanSubmission:
    """`get_submission_for_teacher` under this router's `{sub_id}` path parameter name."""
    return await get_submission_for_teacher(sub_id, db=db, exam=exam)


LiveSubmission = Annotated[ScanSubmission, Depends(_live_submission)]


def _to_response(
    sub: ScanSubmission,
    *,
    pseudonym_version: int,
    scan_present: bool | None = None,
    annotations_present: bool | None = None,
    **overrides: Any,
) -> SubmissionResponse:
    """A submission without scan bytes; *overrides* add them or replace a field. Pass *scan_present* when known: `has_scan` reads a deferred column, which a fresh row lacks. *annotations_present* given means the layer was deferred and is left out. *pseudonym_version* is the exam's, so a client never guesses how the value was keyed."""
    layer = sub.annotation_ciphertext if annotations_present is None else None
    return SubmissionResponse(
        id=sub.id,
        exam_id=sub.exam_id,
        pseudonym_hmac=sub.pseudonym_hmac,
        pseudonym_version=pseudonym_version,
        total_score=sub.total_score,
        version_id=sub.version_id,
        tilted_pages=sub.tilted_pages,
        scan_iv_b64=encode_b64_or_none(sub.scan_iv),
        annotation_ciphertext_b64=encode_b64_or_none(layer),
        annotation_iv_b64=encode_b64_or_none(sub.annotation_iv),
        annotation_agent_at=sub.annotation_agent_at,
        created_at=sub.created_at,
        has_scan=has_scan(sub) if scan_present is None else scan_present,
        has_annotations=bool(layer) if annotations_present is None else annotations_present,
    ).model_copy(update=overrides)


async def _exam_pseudonym_version(db: AsyncSession, sub: ScanSubmission) -> int:
    return await db.scalar(select(Exam.pseudonym_version).where(Exam.id == sub.exam_id)) or 1


def _echo(body: SubmissionCreate) -> dict[str, Any]:
    """An upload answers with the encrypted fields as sent (`Any`: they spread into `_to_response`'s keywords)."""
    return {
        "scan_ciphertext_b64": body.scan_ciphertext_b64,
        "scan_iv_b64": body.scan_iv_b64,
        "annotation_ciphertext_b64": body.annotation_ciphertext_b64,
        "annotation_iv_b64": body.annotation_iv_b64,
    }


@router.get("")
async def list_submissions(
    db: DB,
    request: Request,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    include_annotations: Annotated[bool, Query(description=(
            "Include annotation_ciphertext_b64 for every submission. Off by default "
            "(issue #414): has_annotations tells whether a layer exists and "
            "annotation_iv_b64 which one, so a client fetches a layer only when it "
            "opens that submission (GET /exams/{id}/submissions/{sub_id})."
        ))] = False,
) -> list[SubmissionResponse]:
    """List all non-deleted submissions for an exam, without their scans: `has_scan` tells whether one exists and `GET …/submissions/{sub_id}/scan` fetches its bytes."""
    # A `results:read` agent token reaches this list too; scans and annotations stay `scans:read` (issue #361).
    no_scans = agent_lacks(request, SCANS_READ)
    if include_annotations and no_scans:
        raise agent_scope_refused("This agent token lacks the permission to read scans.")
    query = select(ScanSubmission, ScanSubmission.annotation_ciphertext.is_not(None)).where(
        ScanSubmission.exam_id == exam.id,
        ScanSubmission.deleted_at.is_(None),
    )
    if not include_annotations:
        # The layers are the bulk of a list without scans; never read them from the database.
        query = query.options(defer(ScanSubmission.annotation_ciphertext))
    rows = (await db.execute(query)).tuples().all()
    return [
        _to_response(
            s,
            pseudonym_version=exam.pseudonym_version,
            annotations_present=None if include_annotations else layered,
            scan_iv_b64=None,
            **({"annotation_ciphertext_b64": None, "annotation_iv_b64": None} if no_scans else {}),
        )
        for s, layered in rows
    ]


async def _ensure_student_identity(body: SubmissionCreate, exam: Exam, db: AsyncSession) -> None:
    # Ensure the student identity exists first (foreign key). The FK spans (pseudonym_hmac, exam_id), so the identity is looked up within this exam only: a submission cannot link to another exam's (and tenant's) identity.
    student_res = await db.execute(
        select(StudentIdentity).where(
            StudentIdentity.pseudonym_hmac == body.pseudonym_hmac,
            StudentIdentity.exam_id == exam.id,
        )
    )
    existing_identity = student_res.scalar_one_or_none()
    if existing_identity is None:
        # In a savepoint: a parallel upload for the same new pseudonym may insert the placeholder first, and then this upload simply links to it (a 409 would make the queue drop it).
        try:
            async with db.begin_nested():
                db.add(
                    StudentIdentity(
                        pseudonym_hmac=body.pseudonym_hmac,
                        exam_id=exam.id,
                        pii_ciphertext=b"\x00",
                        iv=b"\x00" * 12,
                        encryption_salt=b"\x00" * 16,
                    )
                )
        except IntegrityError:
            pass
    elif existing_identity.deleted_at is not None:
        # Its erasure would cascade to this submission. It comes back as the placeholder, as if already erased: only a student upload brings deleted PII back.
        existing_identity.pii_ciphertext = b"\x00"
        existing_identity.iv = b"\x00" * 12
        existing_identity.encryption_salt = b"\x00" * 16
        existing_identity.deleted_at = None
        existing_identity.retention_until = None
        await db.flush()


_DecodedUpload = tuple[bytes | None, bytes, bytes | None, bytes | None]


def _decode_upload(body: SubmissionCreate) -> _DecodedUpload:
    """The scan and annotation bytes of an upload as (scan, scan_iv, annotation, annotation_iv)."""
    scan_bytes = (
        decode_b64(body.scan_ciphertext_b64, "scan_ciphertext_b64")
        if body.scan_ciphertext_b64
        else None
    )
    scan_iv = (
        decode_b64(body.scan_iv_b64, "scan_iv_b64", expected_len=GCM_IV_BYTES)
        if body.scan_iv_b64
        else b""
    )
    ann_bytes = (
        decode_b64(body.annotation_ciphertext_b64, "annotation_ciphertext_b64")
        if body.annotation_ciphertext_b64
        else None
    )
    ann_iv = (
        decode_b64(body.annotation_iv_b64, "annotation_iv_b64", expected_len=GCM_IV_BYTES)
        if body.annotation_iv_b64
        else None
    )
    return scan_bytes, scan_iv, ann_bytes, ann_iv


async def _require_exam_version(body: SubmissionCreate, exam: Exam, db: AsyncSession) -> None:
    """A submission may only name a version of its own exam. 422, not 409: the offline queue would count a 409 as applied."""
    if body.version_id is None:
        return
    found = await db.scalar(
        select(ExamVersion.id).where(ExamVersion.id == body.version_id, ExamVersion.exam_id == exam.id)
    )
    if found is None:
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Unknown version_id for this exam.",
            "ERR_VERSION_UNKNOWN",
        )


async def _capture_annotations(
    db: AsyncSession, trash_scope: trash.Trash, exam: Exam, sub: ScanSubmission
) -> None:
    """The trash keeps the layer a clear removes (issue #125)."""
    await trash_scope.capture(
        db,
        "annotations",
        await trash_snapshots.snapshot_grading(db, sub.id, scores=False),
        label={
            **await trash_snapshots.result_label(db, exam, sub.pseudonym_hmac),
            "submission_id": str(sub.id),
        },
        exam_id=exam.id,
    )


async def _apply_annotations(
    body: SubmissionCreate,
    exam: Exam,
    trash_scope: trash.Trash,
    db: AsyncSession,
    sub: ScanSubmission,
    layer: tuple[bytes | None, bytes | None],
) -> None:
    """Writes or clears the layer of an upsert; an absent annotation field leaves it, deleting is explicit. With `if_annotation_iv_b64` it is a compare-and-set."""
    ann_bytes, ann_iv = layer
    if ann_bytes is None and not body.clear_annotations:
        return
    if ann_bytes is None:
        await _capture_annotations(db, trash_scope, exam, sub)
    # The agent's time stays with the marks until the teacher looked through the sheet or the layer is gone.
    agent_at = None if ann_bytes is None or body.annotations_checked else sub.annotation_agent_at
    if "if_annotation_iv_b64" in body.model_fields_set:
        await db.flush()
        await _swap_annotations(db, sub, _expected_iv(body.if_annotation_iv_b64), ann_bytes, ann_iv, agent_at)
        return
    sub.annotation_ciphertext = ann_bytes
    sub.annotation_iv = ann_iv if ann_bytes is not None else None
    sub.annotation_agent_at = agent_at


async def _upsert_existing(
    body: SubmissionCreate,
    exam: Exam,
    trash_scope: trash.Trash,
    db: AsyncSession,
    uploaded: _DecodedUpload,
) -> SubmissionResponse | None:
    """Updates the submission `body.id` names (or revives it) and answers it; None when no such row exists."""
    scan_bytes, scan_iv, ann_bytes, ann_iv = uploaded
    sub_res = await db.execute(
        select(ScanSubmission).where(ScanSubmission.id == body.id)
    )
    existing_sub = sub_res.scalar_one_or_none()
    if existing_sub is None:
        return None
    if existing_sub.exam_id != exam.id:
        raise api_error(
            status.HTTP_409_CONFLICT,
            "Submission belongs to another exam.",
            "ERR_SUBMISSION_EXAM_MISMATCH",
        )
    had_scan = has_scan(existing_sub)
    existing_sub.pseudonym_hmac = body.pseudonym_hmac
    # An upsert onto a soft-deleted submission makes it live again.
    existing_sub.deleted_at = None
    existing_sub.retention_until = None
    if body.total_score is not None:
        existing_sub.total_score = body.total_score
    if body.version_id is not None:
        existing_sub.version_id = body.version_id
    # Absent keeps the count, an explicit null clears it (a split leaves both parts unmeasured).
    if "tilted_pages" in body.model_fields_set:
        existing_sub.tilted_pages = body.tilted_pages
    if scan_bytes is not None:
        await store_scan(db, existing_sub, exam.id, existing_sub.id, scan_bytes)
        existing_sub.scan_iv = scan_iv
    await _apply_annotations(body, exam, trash_scope, db, existing_sub, (ann_bytes, ann_iv))
    await db.flush()
    return _to_response(
        existing_sub,
        pseudonym_version=exam.pseudonym_version,
        **_echo(body),
        scan_present=had_scan or scan_bytes is not None,
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_server_results_writable)],
)
async def upload_submission(
    body: SubmissionCreate,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> SubmissionResponse:
    """Upload encrypted scan submission."""
    if body.scan_ciphertext_b64:
        # Scans fill the server's storage: an admin may block them (issue #219); paper points need none.
        ensure_module(teacher, "scans")
    await require_pseudonym_version(db, exam.id, body.pseudonym_version)
    await erasures.require_not_erased(db, request, teacher, erasures.exam_student(exam.id, body.pseudonym_hmac))
    await _require_exam_version(body, exam, db)
    await _ensure_student_identity(body, exam, db)
    uploaded = _decode_upload(body)
    scan_bytes, scan_iv, ann_bytes, ann_iv = uploaded

    # Handle submission upsert if ID already exists
    if body.id:
        existing = await _upsert_existing(body, exam, trash_scope, db, uploaded)
        if existing is not None:
            return existing
    # A writer that read a layer finds no row to compare with.
    if body.if_annotation_iv_b64 is not None:
        raise _annotations_changed()

    sub = ScanSubmission(
        id=body.id or uuid.uuid4(),
        exam_id=exam.id,
        pseudonym_hmac=body.pseudonym_hmac,
        total_score=body.total_score,
        version_id=body.version_id,
        tilted_pages=body.tilted_pages,
        scan_iv=scan_iv,
        annotation_ciphertext=ann_bytes,
        annotation_iv=ann_iv,
    )
    if scan_bytes is not None:
        await store_scan(db, sub, exam.id, sub.id, scan_bytes)
    db.add(sub)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise _upload_conflict() from None

    return _to_response(
        sub,
        pseudonym_version=exam.pseudonym_version,
        **_echo(body),
        scan_present=scan_bytes is not None,
    )


@router.get("/{sub_id}")
async def get_submission(
    db: DB,
    sub: Annotated[ScanSubmission, Depends(_live_submission)],
    include_scan: Annotated[bool, Query(description=(
            "Include scan_ciphertext_b64. Pass false to read only the annotation layer "
            "and fetch the scan as raw bytes from GET .../{sub_id}/scan (issue #414)."
        ))] = True,
) -> SubmissionResponse:
    """Download encrypted scan submission by ID."""
    return _to_response(
        sub,
        pseudonym_version=await _exam_pseudonym_version(db, sub),
        scan_ciphertext_b64=encode_b64_or_none(await load_scan(db, sub)) if include_scan else None,
        scan_iv_b64=encode_b64(sub.scan_iv),
    )


@router.get(
    "/{sub_id}/scan",
    response_class=Response,
    responses={
        200: {
            "content": {SEALED_MEDIA_TYPE: {}},
            "description": f"The sealed scan as raw bytes; its AES-GCM IV (base64) is in `{SCAN_IV_HEADER}`.",
        },
        404: {"description": "No such live submission in an own exam, or it has no scan."},
    },
)
async def get_submission_scan(db: DB, sub: LiveSubmission) -> Response:
    """The sealed scan as raw bytes (issue #414): a third smaller than base64 in JSON and never parsed."""
    data = await load_scan(db, sub)
    if data is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "This submission has no scan.",
            "ERR_SUBMISSION_NO_SCAN",
        )
    # Personal data: never in a shared or disk cache.
    headers = {SCAN_IV_HEADER: encode_b64(sub.scan_iv), "Cache-Control": "no-store"}
    return Response(content=data, media_type=SEALED_MEDIA_TYPE, headers=headers)


@router.patch(
    "/{sub_id}/score",
    dependencies=[Depends(require_server_results_writable)],
)
async def update_score(body: SubmissionScoreUpdate, sub: LiveSubmission, db: DB) -> SubmissionResponse:
    """Update plaintext total score for server-side statistics."""
    sub.total_score = body.total_score
    await db.flush()
    return _to_response(sub, pseudonym_version=await _exam_pseudonym_version(db, sub))


@router.put(
    "/{sub_id}/annotations",
    dependencies=[Depends(require_server_results_writable)],
)
async def replace_annotations(
    body: SubmissionAnnotationsUpdate, request: Request, sub: LiveSubmission, db: DB
) -> SubmissionResponse:
    """Replace the sealed annotation layer if it is still the one the writer read (issue #361); 412 `ERR_ANNOTATIONS_CHANGED` otherwise. Scan and pseudonym stay untouched."""
    ciphertext = decode_b64(body.annotation_ciphertext_b64, "annotation_ciphertext_b64")
    iv = decode_b64(body.annotation_iv_b64, "annotation_iv_b64", expected_len=GCM_IV_BYTES)
    await _swap_annotations(db, sub, _expected_iv(body.if_annotation_iv_b64), ciphertext, iv, agent_write_time(request))
    return _to_response(sub, pseudonym_version=await _exam_pseudonym_version(db, sub))


@router.delete("/{sub_id}/grading", status_code=status.HTTP_204_NO_CONTENT)
async def clear_grading(
    sub: LiveSubmission,
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> Response:
    """Clear all grading data (score + annotations) for a submission; the trash keeps a copy (issue #125)."""
    await trash_scope.capture(
        db,
        "grading",
        await trash_snapshots.snapshot_grading(db, sub.id),
        label={**await trash_snapshots.result_label(db, exam, sub.pseudonym_hmac), "submission_id": str(sub.id)},
        exam_id=exam.id,
    )
    sub.total_score = None
    sub.annotation_ciphertext = None
    sub.annotation_iv = None
    sub.annotation_agent_at = None
    # Per-exercise scores are grading data too.
    await db.execute(delete(ExerciseScore).where(ExerciseScore.submission_id == sub.id))
    await db.flush()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{sub_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_submission(
    sub: LiveSubmission,
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    permanent: Annotated[bool, Query(description="Skip the trash (GDPR erasure).")] = False,
) -> Response:
    """Delete a scan submission and its scores. Unless *permanent*, the trash keeps a copy (and the scan file) for RETENTION_GRACE_DAYS (issue #125)."""
    snap = await trash_snapshots.snapshot_submission(db, exam, sub.id)
    if permanent:
        scan_storage.forget_scans(db, [sub])
        await trash.purge_submission(db, trash_scope.teacher, exam.id, sub.id)
    else:
        await trash_scope.capture(
            db,
            "submission",
            snap,
            label={
                **await trash_snapshots.result_label(db, exam, sub.pseudonym_hmac),
                "submission_id": str(sub.id),
            },
            exam_id=exam.id,
        )
    await snap.delete(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
