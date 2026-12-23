"""Result sharing with students (issue #207): the teacher's endpoints under /exams/{id}/shares and /exams/{id}/deliveries (delivery status, issue #221) and the public, session-less open endpoint under /shares."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response, status

from app.dependencies import DB, TeachingTeacher, get_exam_for_teacher, get_teaching_teacher
from app.middleware.rate_limit import limiter
from app.models.exam import Exam
from app.models.teacher import Teacher
from app.schemas.binary import encode_b64
from app.schemas.result_share import (
    ResultDeliveryOut,
    ResultShareContent,
    ResultShareCreate,
    ResultShareOpen,
    ResultShareOut,
    ReviewListItem,
    ReviewReply,
    ReviewSubmit,
    SealedPayload,
)
from app.services import account_mail, bounces, ephemeral_store, result_deliveries, result_shares
from app.services import audit as audit_svc
from app.services.app_modules import module_blocked
from app.services.capabilities import ensure_module, mail_configured
from app.services.share_owner import ShareOwner

REVIEW_MAIL_INTERVAL_SECONDS = 3600

router = APIRouter(
    prefix="/exams/{exam_id}/shares",
    tags=["result-shares"],
    dependencies=[Depends(get_teaching_teacher)],
)
public_router = APIRouter(prefix="/shares", tags=["result-shares"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_result_share(
    body: ResultShareCreate,
    request: Request,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> ResultShareOut:
    """Store one student's sealed result PDF; sent again under their share id it updates that share in place, so the link stays (issue #310). Allowed in every storage mode: the server can never open it."""
    ensure_module(teacher, "result_sharing")
    if body.review_until is not None:
        ensure_module(teacher, "objections")
    # A blocked module offers no deadline to send, so a resend keeps the one the student was promised.
    share = await result_shares.create_or_replace(
        db, teacher.id, ShareOwner.exam(exam.id), body, keep_review=module_blocked(teacher, "objections")
    )
    await audit_svc.log(db, request, teacher, "RESULT_SHARED", exam.id)
    return result_shares.to_out(share)


@router.get("")
async def list_result_shares(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ResultShareOut]:
    """The exam's live shares (expired ones are gone or about to be)."""
    shares = await result_shares.list_for(db, ShareOwner.exam(exam.id))
    return [result_shares.to_out(s, r) for s, r in shares]


@router.put("/{share_id}/content", status_code=status.HTTP_204_NO_CONTENT)
async def update_result_share_content(
    share_id: uuid.UUID,
    body: SealedPayload,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> Response:
    """Re-seal the share's PDF under the same link (issue #226); 409 `ERR_SHARE_NOT_UPDATABLE` for a share made without a wrapped key."""
    await result_shares.update_content(db, exam.id, share_id, body.iv_b64, body.ciphertext_b64)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{share_id}/review/open", status_code=status.HTTP_204_NO_CONTENT)
async def open_result_share_review(
    share_id: uuid.UUID,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> Response:
    """The teacher opened the objection: the student can no longer change or withdraw it."""
    await result_shares.mark_opened(db, exam.id, share_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{share_id}/review/reply", status_code=status.HTTP_204_NO_CONTENT)
async def reply_to_result_share_review(
    share_id: uuid.UUID,
    body: ReviewReply,
    request: Request,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> Response:
    """Store the teacher's sealed reply for the student's page."""
    await result_shares.store_reply(
        db, exam.id, share_id, body.iv_b64, body.ciphertext_b64, body.complete
    )
    await audit_svc.log(db, request, teacher, "REVIEW_REPLIED", exam.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_result_share(
    share_id: uuid.UUID,
    request: Request,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> None:
    """Revoke one link; its ciphertext is deleted."""
    if not await result_shares.revoke(db, ShareOwner.exam(exam.id), [share_id]):
        raise result_shares.not_found()
    await audit_svc.log(db, request, teacher, "RESULT_SHARE_REVOKED", exam.id)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_all_result_shares(
    request: Request,
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
    student_key: Annotated[
        str | None,
        Query(pattern=r"^[0-9a-f]{64}$", description="Only this student's link and delivery status (a deleted student)."),
    ] = None,
) -> None:
    """Revoke every link of the exam, or only one student's."""
    if student_key is not None:
        revoked = await result_shares.revoke_student(db, ShareOwner.exam(exam.id), student_key)
        await result_deliveries.drop_student(db, ShareOwner.exam(exam.id), student_key)
    else:
        revoked = await result_shares.revoke(db, ShareOwner.exam(exam.id), None)
    if revoked:
        await audit_svc.log(db, request, teacher, "RESULT_SHARE_REVOKED", exam.id)


@public_router.post("/{share_id}/open")
@limiter.limit("120/minute")
async def open_result_share(
    share_id: uuid.UUID,
    body: ResultShareOpen,
    request: Request,  # required by slowapi
    db: DB,
) -> ResultShareContent:
    """Public, no session: the ciphertext of a student's result, for the lookup secret their link derives. Decryption happens only in the student's browser."""
    share, data, review = await result_shares.open_share(db, share_id, body.lookup_b64)
    return ResultShareContent(
        factor=share.factor,  # type: ignore[arg-type]
        kdf_salt_b64=encode_b64(share.kdf_salt) if share.kdf_salt is not None else None,
        iv_b64=encode_b64(share.iv),
        ciphertext_b64=encode_b64(data),
        expires_at=share.expires_at,
        content_updated_at=share.content_updated_at,
        review_until=share.review_until,
        review=result_shares.review_out(review) if review is not None else None,
    )


@public_router.post("/{share_id}/review", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def submit_result_share_review(
    share_id: uuid.UUID,
    body: ReviewSubmit,
    request: Request,  # required by slowapi
    background_tasks: BackgroundTasks,
    db: DB,
) -> Response:
    """Public, no session: create or replace the student's sealed objection until the teacher opens it or the deadline passes."""
    share = await result_shares.submit_objection(
        db, share_id, body.lookup_b64, body.iv_b64, body.ciphertext_b64
    )
    teacher = await db.get(Teacher, share.teacher_id)
    exam = await db.get(Exam, share.exam_id) if share.exam_id is not None else None
    if teacher is not None and exam is not None:
        # Without an address: the entry is in the teacher's name, the request is the student's.
        await audit_svc.write(
            db,
            teacher_id=teacher.id,
            teacher_email=teacher.email,
            action="REVIEW_SUBMITTED",
            target_id=str(exam.id),
        )
        # One mail per share and hour: edits and resubmits through one link must not flood the inbox.
        if (
            mail_configured()
            and teacher.review_mail is not False
            and await ephemeral_store.incr(f"review-mail:{share.id}", REVIEW_MAIL_INTERVAL_SECONDS) == 1
        ):
            mail = account_mail.review_notice_mail(
                teacher.email, exam.title, account_mail.frontend_link(f"/exam/{exam.id}/review/objections")
            )
            background_tasks.add_task(account_mail.send_all, [mail])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@public_router.post("/{share_id}/review/withdraw", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def withdraw_result_share_review(
    share_id: uuid.UUID,
    body: ResultShareOpen,
    request: Request,  # required by slowapi
    db: DB,
) -> Response:
    """Public, no session: delete the student's objection while it is still open."""
    await result_shares.withdraw_objection(db, share_id, body.lookup_b64)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


reviews_router = APIRouter(
    prefix="/exams/{exam_id}/reviews",
    tags=["result-shares"],
    dependencies=[Depends(get_teaching_teacher)],
)


@reviews_router.get("")
async def list_result_share_reviews(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ReviewListItem]:
    """Every objection and reply of the exam, still sealed; the student appears only as the pseudonym."""
    return await result_shares.list_reviews(db, exam.id)


deliveries_router = APIRouter(
    prefix="/exams/{exam_id}/deliveries",
    tags=["result-shares"],
    dependencies=[Depends(get_teaching_teacher)],
)


@deliveries_router.get("")
async def list_result_deliveries(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ResultDeliveryOut]:
    """Each student's delivery status for result mails and Artemis messages (issue #221)."""
    rows = await result_deliveries.list_for(db, ShareOwner.exam(exam.id))
    return [result_deliveries.to_out(d) for d in rows]


@deliveries_router.post("/check")
@limiter.limit("30/minute")
async def check_result_deliveries(
    request: Request,  # required by slowapi
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
) -> list[ResultDeliveryOut]:
    """Read the bounce mailbox now (while the share dialog waits), then list the statuses."""
    await bounces.poll_bounces(db)
    rows = await result_deliveries.list_for(db, ShareOwner.exam(exam.id))
    return [result_deliveries.to_out(d) for d in rows]


@deliveries_router.post("/close", status_code=status.HTTP_204_NO_CONTENT)
async def close_result_deliveries(
    db: DB,
    exam: Annotated[Exam, Depends(get_exam_for_teacher)],
    teacher: TeachingTeacher,
) -> None:
    """The share dialog stopped waiting: bounces from now on are forwarded to the teacher by mail."""
    await result_deliveries.close_window(db, ShareOwner.exam(exam.id), teacher.id)
