"""Artemis relay and result-link e-mail. Sending (issue #209) needs the `result_delivery` switch; reading (class lists, quiz scores, issue #443) does not. The Artemis token, files and addresses live only in the request and are never logged or stored; only each student's delivery status is kept, under their pseudonym (issue #221)."""

from __future__ import annotations

import re
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, EmailStr, Field

from app.config import settings
from app.dependencies import DB, TeachingTeacher, get_teaching_teacher
from app.errors import api_error
from app.middleware.rate_limit import account_key, limiter
from app.services import (
    account_mail,
    artemis,
    bounces,
    ephemeral_store,
    result_deliveries,
    result_shares,
)
from app.services import email as email_svc
from app.services.blob_validation import check_upload, payload_too_large
from app.services.capabilities import mail_configured, require_result_delivery
from app.services.share_owner import ShareOwner

router = APIRouter(
    prefix="/integrations",
    tags=["integrations"],
    dependencies=[Depends(require_result_delivery)],
)
# Reads from Artemis need no admin switch (issue #443): only sending is gated.
read_router = APIRouter(
    prefix="/integrations",
    tags=["integrations"],
    dependencies=[Depends(get_teaching_teacher)],
)

_MAX_PDF_BYTES = 10 * 1024 * 1024
_MAX_LINK = 500
_MAIL_QUOTA_PREFIX = "result-mail:q:"
_FILENAME_UNSAFE = re.compile(r"[^\w.\- ]")

JWT = Annotated[str, Field(min_length=1, max_length=8192)]
Host = Annotated[str, Field(min_length=1, max_length=253)]
CourseId = Annotated[int, Field(gt=0)]
UserId = Annotated[int, Field(gt=0)]
StudentKey = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class ArtemisCourse(BaseModel):
    host: Host
    course_id: CourseId
    jwt: JWT


class ArtemisStudent(BaseModel):
    id: int
    name: str
    login: str | None
    email: str | None


class ArtemisStudents(BaseModel):
    students: list[ArtemisStudent]


class ArtemisMessage(ArtemisCourse):
    user_id: UserId
    content: Annotated[str, Field(min_length=1, max_length=4000)]
    # An owner (exam, or sheet course and scope) and student_key: the outcome is recorded as this student's delivery status.
    exam_id: uuid.UUID | None = None
    sheet_course_id: uuid.UUID | None = None
    sheet_scope_key: StudentKey | None = None
    student_key: StudentKey | None = None


class Ok(BaseModel):
    ok: bool = True


class ResultRecipient(BaseModel):
    email: EmailStr
    student_key: StudentKey
    url: str
    expires_at: datetime
    # The key or code, only when the teacher chose to send it along (weaker than a separate factor).
    code: Annotated[str | None, Field(default=None, max_length=16, pattern=r"^[A-Z0-9-]+$")] = None


class ResultMails(BaseModel):
    # Exactly one owner: the exam, or a criterion-sheet use of a course (issue #427).
    exam_id: uuid.UUID | None = None
    sheet_course_id: uuid.UUID | None = None
    sheet_scope_key: StudentKey | None = None
    exam_title: Annotated[str, Field(min_length=1, max_length=200)]
    locale: Literal["de", "en"]
    # "review_reply" mails the "your teacher answered your objection" text instead (issue #226); "sheet" a filled criterion sheet.
    kind: Literal["result", "review_reply", "sheet"] = "result"
    recipients: Annotated[list[ResultRecipient], Field(min_length=1, max_length=100)]


class ResultMailRun(BaseModel):
    # One owner, as in `ResultMails`.
    exam_id: uuid.UUID | None = None
    sheet_course_id: uuid.UUID | None = None
    sheet_scope_key: StudentKey | None = None
    student_keys: Annotated[list[StudentKey], Field(min_length=1, max_length=2000)]


class ResultMailsSent(BaseModel):
    sent: int
    # Indexes of the recipients not mailed; `unlinked` are those of them without a live link.
    failed: list[int]
    unlinked: list[int]
    # Indexes of the mails handed over without an answer: they may have been delivered.
    unclear: list[int]


@read_router.post("/artemis/students")
@limiter.limit("60/hour")
async def artemis_students(request: Request, body: ArtemisCourse) -> ArtemisStudents:
    """The students of an Artemis course, for matching them to exam or course students."""
    students = await artemis.list_students(body.host, body.course_id, body.jwt)
    return ArtemisStudents(students=[ArtemisStudent(**s) for s in students])


class ArtemisQuiz(BaseModel):
    id: int
    title: str
    max_points: float | None
    release_date: str | None
    start_date: str | None
    due_date: str | None


class ArtemisQuizzes(BaseModel):
    quizzes: list[ArtemisQuiz]


class ArtemisExercise(ArtemisCourse):
    exercise_id: Annotated[int, Field(gt=0)]


class ArtemisScore(BaseModel):
    login: str
    name: str
    score: float  # percent of the exercise's maximum


class ArtemisScores(BaseModel):
    scores: list[ArtemisScore]


@read_router.post("/artemis/quizzes")
@limiter.limit("60/hour")
async def artemis_quizzes(request: Request, body: ArtemisCourse) -> ArtemisQuizzes:
    """The quiz exercises of an Artemis course, for a collected grade (issue #443)."""
    quizzes = await artemis.list_quizzes(body.host, body.course_id, body.jwt)
    return ArtemisQuizzes(quizzes=[ArtemisQuiz(**q) for q in quizzes])


@read_router.post("/artemis/scores")
@limiter.limit("120/hour")
async def artemis_scores(request: Request, body: ArtemisExercise) -> ArtemisScores:
    """Each participant's score in percent on one Artemis exercise, for a collected grade (issue #443)."""
    scores = await artemis.exercise_scores(body.host, body.exercise_id, body.jwt)
    return ArtemisScores(scores=[ArtemisScore(**s) for s in scores])


@router.post("/artemis/messages")
@limiter.limit("600/hour")
async def artemis_message(
    request: Request, body: ArtemisMessage, teacher: TeachingTeacher, db: DB
) -> Ok:
    """Send a text message to one student in a one-to-one Artemis chat."""
    await _recorded(
        db,
        teacher,
        _owner(body.exam_id, body.sheet_course_id, body.sheet_scope_key),
        body.student_key,
        lambda: artemis.send_message(
            body.host, body.course_id, body.jwt, body.user_id, body.content
        ),
    )
    return Ok()


def _owner(
    exam_id: uuid.UUID | None, sheet_course_id: uuid.UUID | None, sheet_scope_key: str | None
) -> ShareOwner | None:
    """The delivery's owner, or None when none is named; a mixed or half-named owner is refused."""
    if exam_id is not None and (sheet_course_id is not None or sheet_scope_key is not None):
        raise _bad_request("Name either an exam or a criterion sheet, not both.")
    if (sheet_course_id is None) != (sheet_scope_key is None):
        raise _bad_request("A criterion sheet needs sheet_course_id and sheet_scope_key.")
    if exam_id is not None:
        return ShareOwner.exam(exam_id)
    if sheet_course_id is not None and sheet_scope_key is not None:
        return ShareOwner.sheet(sheet_course_id, sheet_scope_key)
    return None


async def _recorded(
    db: DB,
    teacher: TeachingTeacher,
    owner: ShareOwner | None,
    student_key: str | None,
    send: Callable[[], Awaitable[None]],
) -> None:
    """Run an Artemis send and keep its outcome as the student's status; the error still reaches the client."""
    if owner is None or student_key is None:
        await send()
        return
    await result_deliveries.require_own(db, teacher.id, owner)
    try:
        await send()
    except HTTPException as exc:
        await result_deliveries.record(
            db, teacher.id, owner, student_key, "artemis", "failed", detail=str(exc.detail)
        )
        # get_db rolls back on errors, so the failure is committed before it is raised.
        await db.commit()
        raise
    await result_deliveries.record(db, teacher.id, owner, student_key, "artemis", "sent")


def _bad_request(detail: str) -> HTTPException:
    return api_error(status.HTTP_400_BAD_REQUEST, detail, "ERR_BAD_REQUEST")


def _safe_filename(name: str | None) -> str:
    base = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    clean = _FILENAME_UNSAFE.sub("_", base).strip(" .")[:100]
    return clean or "result.pdf"


@router.post("/artemis/files")
@limiter.limit("600/hour")
async def artemis_file(
    request: Request,
    host: Annotated[str, Form(min_length=1, max_length=253)],
    course_id: Annotated[int, Form(gt=0)],
    jwt: Annotated[str, Form(min_length=1, max_length=8192)],
    user_id: Annotated[int, Form(gt=0)],
    file: Annotated[UploadFile, File()],
    teacher: TeachingTeacher,
    db: DB,
    message: Annotated[str | None, Form(max_length=4000)] = None,
    exam_id: Annotated[uuid.UUID | None, Form()] = None,
    sheet_course_id: Annotated[uuid.UUID | None, Form()] = None,
    sheet_scope_key: Annotated[str | None, Form(pattern=r"^[0-9a-f]{64}$")] = None,
    student_key: Annotated[str | None, Form(pattern=r"^[0-9a-f]{64}$")] = None,
) -> Ok:
    """Upload a graded PDF into a one-to-one Artemis chat. Held in memory only, never stored."""
    artemis.check_host(host)
    if file.content_type != "application/pdf":
        raise _bad_request("Only PDF files can be sent.")
    data = await file.read(_MAX_PDF_BYTES + 1)
    if len(data) > _MAX_PDF_BYTES:
        raise payload_too_large("The file is larger than 10 MB.")
    check_upload(data, _MAX_PDF_BYTES, "The file")
    if not data.startswith(b"%PDF"):
        raise _bad_request("The file is not a PDF.")
    await _recorded(
        db,
        teacher,
        _owner(exam_id, sheet_course_id, sheet_scope_key),
        student_key,
        lambda: artemis.send_file(
            host, course_id, jwt, user_id, _safe_filename(file.filename), data, message or None
        ),
    )
    return Ok()


def _link_invalid() -> HTTPException:
    return api_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "The result link is not a link into this installation.",
        "ERR_RESULT_LINK_INVALID",
    )


def _check_links(recipients: list[ResultRecipient]) -> None:
    """422 unless every link is a result link of this installation."""
    prefix = account_mail.frontend_link("/result#")
    for recipient in recipients:
        url = recipient.url
        if (
            not url.startswith(prefix)
            or len(url) > _MAX_LINK
            or "?" in url
            or any(c.isspace() for c in url)
        ):
            raise _link_invalid()


async def _send_mails(
    db: DB,
    teacher: TeachingTeacher,
    owner: ShareOwner,
    body: ResultMails,
    indexes: list[int],
) -> tuple[list[int], list[int]]:
    """Send the mails at *indexes* one by one; returns those the mail server refused and those without an answer. For a tracked kind every mail is unclear until its outcome is known, each step committed, so an interrupted request never leaves a wrong status."""
    tokens = {index: result_deliveries.new_token() for index in indexes}

    async def keep(index: int, outcome: str, detail: str | None = None) -> None:
        if body.kind != "review_reply":
            await result_deliveries.record(
                db,
                teacher.id,
                owner,
                body.recipients[index].student_key,
                "email",
                outcome,
                detail=detail,
                mail_token=None if outcome == "failed" else tokens[index],
            )

    for index in indexes:
        await keep(index, "unclear")
    await db.commit()
    refused: list[int] = []
    unclear: list[int] = []
    for index in indexes:
        token = None if body.kind == "review_reply" else tokens[index]
        sent = await account_mail.send(_result_mail(body, body.recipients[index], token))
        if sent is None:
            unclear.append(index)
        elif sent:
            await keep(index, "sent")
        else:
            refused.append(index)
            # The refusal's text can contain the address, so only that it failed is kept.
            await keep(index, "failed", result_deliveries.DETAIL_SMTP)
        await db.commit()
    return refused, unclear


def _mail_owner(body: ResultMails | ResultMailRun) -> ShareOwner:
    owner = _owner(body.exam_id, body.sheet_course_id, body.sheet_scope_key)
    if owner is None:
        raise _bad_request("Result mails name their exam; sheet mails their course and sheet.")
    return owner


def _require_mail() -> None:
    if not mail_configured():
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "E-mail delivery is not configured on this server.",
            "ERR_MAIL_UNAVAILABLE",
        )


def _mail_requests_per_hour() -> str:
    """Room for the whole daily quota in one run (20 mails per request) and for single reply mails next to it."""
    return f"{20 + settings.RESULT_MAILS_PER_TEACHER_PER_DAY // 5}/hour"


def _result_mail(
    body: ResultMails, recipient: ResultRecipient, token: str | None
) -> account_mail.Mail:
    """One student's mail; *token* names its delivery status, and a reply to an objection has none."""
    return account_mail.result_link_mail(
        recipient.email,
        body.exam_title,
        recipient.url,
        recipient.expires_at,
        None,
        body.locale,
        code=recipient.code,
        kind=body.kind,
        envelope=email_svc.Envelope(
            message_id=bounces.result_message_id(token) if token else None,
            sender=email_svc.result_sender(),
        ),
    )


@router.post("/mail/runs", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(_mail_requests_per_hour, key_func=account_key)
async def announce_result_mails(
    request: Request, body: ResultMailRun, teacher: TeachingTeacher, db: DB
) -> None:
    """Announce the students a run is about to mail: each is listed as waiting until their mail goes out, or as failed when their link has ended. A key without a link or a status is ignored."""
    owner = _mail_owner(body)
    _require_mail()
    await result_deliveries.require_own(db, teacher.id, owner)
    keys = set(body.student_keys)
    live = await result_shares.linked_students(db, owner, keys)
    ended = await result_deliveries.known_students(db, owner, keys - live)
    ended |= await result_shares.linked_students(db, owner, keys - live, ended=True)
    await result_deliveries.announce(db, teacher.id, owner, live)
    await result_deliveries.record_unsent(
        db, teacher.id, owner, ended, result_deliveries.DETAIL_LINK
    )


@router.post("/mail/results")
@limiter.limit(_mail_requests_per_hour, key_func=account_key)
async def mail_results(
    request: Request, body: ResultMails, teacher: TeachingTeacher, db: DB
) -> ResultMailsSent:
    """Mail each student the link to their sealed result; the key or code only when the teacher put it in. Only a student with a live link is mailed, and each mail handed out counts towards the account's daily quota."""
    owner = _mail_owner(body)
    if (body.kind == "sheet") != (owner.exam_id is None):
        raise _bad_request("Result mails name their exam; sheet mails their course and sheet.")
    _check_links(body.recipients)
    _require_mail()
    await result_deliveries.require_own(db, teacher.id, owner)
    tracked = body.kind != "review_reply"
    keys = [r.student_key for r in body.recipients]
    live = await result_shares.linked_students(db, owner, keys)
    unlinked = [index for index, key in enumerate(keys) if key not in live]
    if unlinked and not tracked:
        raise result_shares.not_found()
    # Reserved last, so a refused request never spends quota.
    reservation = await ephemeral_store.reserve_daily_quota(
        _MAIL_QUOTA_PREFIX,
        teacher.id,
        settings.RESULT_MAILS_PER_TEACHER_PER_DAY,
        len(keys) - len(unlinked),
    )
    if tracked:
        await result_deliveries.record_unsent(
            db, teacher.id, owner, (keys[i] for i in unlinked), result_deliveries.DETAIL_LINK
        )
    if reservation is None:
        if tracked:
            await result_deliveries.quota_reached(db, owner)
            # get_db rolls back on errors, so the statuses are committed before the refusal is raised.
            await db.commit()
        raise api_error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Daily quota for result mails reached.",
            "ERR_MAIL_QUOTA",
        )
    linked = [index for index, key in enumerate(keys) if key in live]
    refused, unclear = await _send_mails(db, teacher, owner, body, linked)
    # A mail the mail server did not take gives its share of the quota back.
    await reservation.release(len(refused))
    failed = sorted([*unlinked, *refused])
    return ResultMailsSent(
        sent=len(keys) - len(failed) - len(unclear),
        failed=failed,
        unlinked=unlinked,
        unclear=unclear,
    )
