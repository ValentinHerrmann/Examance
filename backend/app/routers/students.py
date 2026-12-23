"""Students router — /api/v1/exams/{id}/students"""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import DB, TeachingTeacher, get_exam_for_teacher, get_teaching_teacher
from app.errors import api_error
from app.models.exam import Exam
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.schemas.binary import ARGON2_SALT_BYTES, GCM_IV_BYTES, decode_b64, encode_b64
from app.schemas.student import StudentIdentityCreate, StudentIdentityResponse
from app.services import audit as audit_svc
from app.services import (
    erasures,
    result_deliveries,
    result_shares,
    scan_storage,
    trash,
    trash_snapshots,
)
from app.services.capabilities import require_server_results_writable
from app.services.pseudonyms import require_pseudonym_version
from app.services.sealed_rows import insert_or_winner
from app.services.share_owner import ShareOwner

router = APIRouter(
    prefix="/exams/{exam_id}/students",
    tags=["students"],
    dependencies=[Depends(get_teaching_teacher)],
)


async def _stored(db: AsyncSession, key: tuple[str, uuid.UUID]) -> StudentIdentity | None:
    return await db.get(StudentIdentity, key)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_server_results_writable)],
)
async def upload_student_identity(
    body: StudentIdentityCreate,
    request: Request,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> StudentIdentityResponse:
    """Upload encrypted student identity ciphertext. Handles upsert for duplicate pseudonym_hmac."""
    await require_pseudonym_version(db, exam.id, body.pseudonym_version)
    await erasures.require_not_erased(db, request, teacher, erasures.exam_student(exam.id, body.pseudonym_hmac))
    pii_bytes = decode_b64(body.pii_ciphertext_b64, "pii_ciphertext_b64")
    iv_bytes = decode_b64(body.iv_b64, "iv_b64", expected_len=GCM_IV_BYTES)
    salt_bytes = decode_b64(
        body.encryption_salt_b64, "encryption_salt_b64", expected_len=ARGON2_SALT_BYTES
    )

    # Check if this exam already holds the identity. Identities are keyed by (pseudonym_hmac, exam_id), so the same hmac under a different exam is a different identity and must not be matched here.
    key = (body.pseudonym_hmac, exam.id)
    existing = await _stored(db, key)

    if existing is None:
        identity = StudentIdentity(
            pseudonym_hmac=body.pseudonym_hmac,
            exam_id=exam.id,
            pii_ciphertext=pii_bytes,
            iv=iv_bytes,
            encryption_salt=salt_bytes,
        )
        # A concurrent first upload of this pseudonym may win the insert; this one then updates its row.
        identity, fresh = await insert_or_winner(
            db, identity, lambda: db.get(StudentIdentity, key)
        )
        if not fresh:
            existing = identity

    if existing is not None:
        existing.pii_ciphertext = pii_bytes
        existing.iv = iv_bytes
        existing.encryption_salt = salt_bytes
        # An upload onto a soft-deleted identity makes it live again, or retention would erase it.
        existing.deleted_at = None
        existing.retention_until = None
        await db.flush()

    return StudentIdentityResponse(
        pseudonym_hmac=body.pseudonym_hmac,
        exam_id=exam.id,
        pii_ciphertext_b64=body.pii_ciphertext_b64,
        iv_b64=body.iv_b64,
        encryption_salt_b64=body.encryption_salt_b64,
        pseudonym_version=exam.pseudonym_version,
    )


@router.delete("/{pseudonym_hmac}", status_code=status.HTTP_204_NO_CONTENT)
async def erase_student_identity(
    pseudonym_hmac: str,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
    permanent: Annotated[
        bool, Query(description="GDPR Art. 17 erasure: skip the trash, drop the scan files.")
    ] = False,
) -> None:
    """Delete a student identity with their submissions and scores. Unless *permanent*, the trash keeps a copy (and the scan files) for RETENTION_GRACE_DAYS (issue #125); *permanent* is the GDPR erasure, is audited, and also succeeds when only copies, links or delivery statuses are left (results kept in the browser)."""
    owner = ShareOwner.exam(exam.id)
    if permanent:
        # First: copies count too (Art. 17), and a restore still running must finish before the live rows are read.
        await trash.purge_student(db, teacher, exam.id, pseudonym_hmac)
        await erasures.begin(db, teacher)
        # Again: a write that held the lock may have put a cleared layer into the trash meanwhile.
        await trash.purge_student(db, teacher, exam.id, pseudonym_hmac)
    elif await _stored(db, (pseudonym_hmac, exam.id)) is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "Student identity not found.",
            "ERR_STUDENT_NOT_FOUND",
        )

    snap = await trash_snapshots.snapshot_student(db, exam, pseudonym_hmac)
    # Their result link goes now, trash or not (shares are keyed on the version-2 pseudonym).
    await result_shares.revoke_student(db, owner, pseudonym_hmac)
    await result_deliveries.drop_student(db, owner, pseudonym_hmac)
    if permanent:
        # Every submission of this pseudonym, soft-deleted ones included: their scan files go too.
        submissions = (
            await db.execute(
                select(ScanSubmission).where(
                    ScanSubmission.pseudonym_hmac == pseudonym_hmac,
                    ScanSubmission.exam_id == exam.id,
                )
            )
        ).scalars().all()
        scan_storage.forget_scans(db, submissions)
        await audit_svc.log(db, request, teacher, "DELETE", pseudonym_hmac)
        await erasures.record(db, request, teacher, erasures.exam_student(exam.id, pseudonym_hmac))
    else:
        await trash_scope.capture(
            db,
            "student",
            snap,
            label=await trash_snapshots.result_label(db, exam, pseudonym_hmac),
            exam_id=exam.id,
        )
    await snap.delete(db)


@router.get("")
async def list_student_identities(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[StudentIdentityResponse]:
    """List the exam's encrypted student identities that are not soft-deleted."""
    result = await db.execute(
        select(StudentIdentity).where(
            StudentIdentity.exam_id == exam.id, StudentIdentity.deleted_at.is_(None)
        )
    )
    identities = result.scalars().all()
    return [
        StudentIdentityResponse(
            pseudonym_hmac=st.pseudonym_hmac,
            exam_id=st.exam_id,
            pii_ciphertext_b64=encode_b64(st.pii_ciphertext),
            iv_b64=encode_b64(st.iv),
            encryption_salt_b64=encode_b64(st.encryption_salt),
            pseudonym_version=exam.pseudonym_version,
        )
        for st in identities
    ]
