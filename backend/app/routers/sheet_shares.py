"""Filled criterion sheets sent to students (issue #427): links and delivery statuses of one sheet use, under /courses/{id}/sheet-shares/{scope_key}. Same storage and public open endpoint as exam results; no objections."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, status

from app.dependencies import DB, TeachingTeacher, get_teaching_teacher
from app.middleware.rate_limit import limiter
from app.schemas.result_share import ResultDeliveryOut, ResultShareCreate, ResultShareOut
from app.services import audit as audit_svc
from app.services import bounces, result_deliveries, result_shares, sealed_rows
from app.services.capabilities import ensure_module
from app.services.share_owner import ShareOwner

_HEX64 = r"^[0-9a-f]{64}$"

router = APIRouter(
    prefix="/courses/{course_id}/sheet-shares/{scope_key}",
    tags=["result-shares"],
    dependencies=[Depends(get_teaching_teacher)],
)
students_router = APIRouter(tags=["result-shares"], dependencies=[Depends(get_teaching_teacher)])


async def get_sheet_owner(
    course_id: uuid.UUID,
    scope_key: Annotated[str, Path(pattern=_HEX64)],
    db: DB,
    teacher: TeachingTeacher,
) -> ShareOwner:
    """The sheet use of the teacher's course; missing and foreign courses answer the same 404."""
    await sealed_rows.own_course(db, teacher, course_id)
    return ShareOwner.sheet(course_id, scope_key)


SheetOwner = Annotated[ShareOwner, Depends(get_sheet_owner)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_sheet_share(
    body: ResultShareCreate, request: Request, db: DB, owner: SheetOwner, teacher: TeachingTeacher
) -> ResultShareOut:
    """Store one student's sealed filled sheet; sent again under their share id it updates that share in place, so the link stays."""
    ensure_module(teacher, "result_sharing")
    share = await result_shares.create_or_replace(db, teacher.id, owner, body)
    await audit_svc.log(db, request, teacher, "RESULT_SHARED", owner.audit_target)
    return result_shares.to_out(share)


@router.get("")
async def list_sheet_shares(db: DB, owner: SheetOwner) -> list[ResultShareOut]:
    """The sheet use's live links."""
    return [result_shares.to_out(s, r) for s, r in await result_shares.list_for(db, owner)]


@router.delete("/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_sheet_share(
    share_id: uuid.UUID, request: Request, db: DB, owner: SheetOwner, teacher: TeachingTeacher
) -> None:
    """Revoke one link; its ciphertext is deleted."""
    if not await result_shares.revoke(db, owner, [share_id]):
        raise result_shares.not_found()
    await audit_svc.log(db, request, teacher, "RESULT_SHARE_REVOKED", owner.audit_target)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_sheet_shares(
    request: Request,
    db: DB,
    owner: SheetOwner,
    teacher: TeachingTeacher,
    student_key: Annotated[
        str | None, Query(pattern=_HEX64, description="Only this student's link (a deleted student).")
    ] = None,
) -> None:
    """Revoke every link of the sheet use, or only one student's."""
    if student_key is not None:
        revoked = await result_shares.revoke_student(db, owner, student_key)
    else:
        revoked = await result_shares.revoke(db, owner, None)
    if revoked:
        await audit_svc.log(db, request, teacher, "RESULT_SHARE_REVOKED", owner.audit_target)


@router.get("/deliveries")
async def list_sheet_deliveries(db: DB, owner: SheetOwner) -> list[ResultDeliveryOut]:
    """Each student's delivery status for mails and Artemis messages of this sheet use."""
    return [result_deliveries.to_out(d) for d in await result_deliveries.list_for(db, owner)]


@router.post("/deliveries/check")
@limiter.limit("30/minute")
async def check_sheet_deliveries(
    request: Request,  # required by slowapi
    db: DB,
    owner: SheetOwner,
) -> list[ResultDeliveryOut]:
    """Read the bounce mailbox now (while the send tab waits), then list the statuses."""
    await bounces.poll_bounces(db)
    return [result_deliveries.to_out(d) for d in await result_deliveries.list_for(db, owner)]


@router.post("/deliveries/close", status_code=status.HTTP_204_NO_CONTENT)
async def close_sheet_deliveries(db: DB, owner: SheetOwner, teacher: TeachingTeacher) -> None:
    """The send tab stopped waiting: bounces from now on are forwarded to the teacher by mail."""
    await result_deliveries.close_window(db, owner, teacher.id)


@students_router.delete("/sheet-shares/students/{student_key}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_roster_student_sheet_shares(
    student_key: Annotated[str, Path(pattern=_HEX64)], request: Request, db: DB, teacher: TeachingTeacher
) -> None:
    """A deleted roster student: their sheet links in all of the teacher's courses end (the key is the same in every sheet use)."""
    if await result_shares.revoke_roster_student(db, teacher.id, student_key):
        await audit_svc.log(db, request, teacher, "RESULT_SHARE_REVOKED", None)
