"""User management router — /api/v1/user for storage policy actions (purge) and account actions."""
from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import select, update

from app.config import settings
from app.dependencies import (
    DB,
    CurrentTeacher,
    TeachingTeacher,
    require_not_frozen,
)
from app.middleware.rate_limit import limiter
from app.models.exam import Exam
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.schemas.capabilities import (
    CapabilitiesOut,
    GradingControlsSideUpdate,
    GradingScratchOutUpdate,
    ModuleChoicesUpdate,
    ModuleState,
    PreviewDrawnPagesUpdate,
    ReviewMailUpdate,
    StorageModeUpdate,
)
from app.schemas.courses import RosterReminderUpdate
from app.schemas.user import AccountDeletionRequestIn
from app.services import account_mail, app_modules
from app.services import audit as audit_svc
from app.services.account_deletion import create_deletion_request, ensure_not_last_admin
from app.services.account_export import build_export
from app.services.capabilities import (
    capabilities_for,
)
from app.services.courses import purge_server_roster
from app.services.tokens import rowcount

router = APIRouter(prefix="/user", tags=["user"])


def _capabilities_out(teacher: Teacher) -> CapabilitiesOut:
    caps = capabilities_for(teacher)
    return CapabilitiesOut(
        account_id=teacher.id,
        storage_mode=teacher.storage_mode,  # type: ignore[arg-type]  # constrained by ck_teachers_storage_mode
        allowed_storage_modes=list(caps.allowed_storage_modes),  # type: ignore[arg-type]
        features=caps.features,
        sharing_paused=teacher.sharing_paused,
        share_new_exercises=teacher.share_new_exercises,
        share_new_exams=teacher.share_new_exams,
        review_mail=teacher.review_mail,
        grading_controls_side="right" if teacher.grading_controls_side == "right" else "left",
        grading_scratch_out=teacher.grading_scratch_out is not False,
        preview_drawn_pages=teacher.preview_drawn_pages is not False,
        roster_reminder_months=teacher.roster_reminder_months,
        modules=[ModuleState.model_validate(state) for state in app_modules.module_states(teacher)],
        modules_question=app_modules.question_due(teacher),
        retention_min_days=caps.retention_min_days,
        retention_max_days=caps.retention_max_days,
    )


async def _saved(teacher: Teacher, db: DB) -> CapabilitiesOut:
    """The one ending of every account-preference setter: write, then answer with the capabilities."""
    await db.flush()
    return _capabilities_out(teacher)


@router.get("/capabilities")
async def get_capabilities(teacher: CurrentTeacher) -> CapabilitiesOut:
    """The account's storage mode (null until chosen) and what it may use."""
    return _capabilities_out(teacher)


@router.put(
    "/storage-mode",
    dependencies=[Depends(require_not_frozen)],
)
async def set_storage_mode(
    body: StorageModeUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """Records the account's storage mode, compare-and-set on `expected`. Moving the results between server and browser is the client's job and happens before this call; this only states where they now live."""
    if body.mode not in capabilities_for(teacher).allowed_storage_modes:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This storage mode is not enabled for your account.",
            headers={"code": "ERR_STORAGE_MODE_NOT_ALLOWED"},
        )
    # One conditional UPDATE, so two browsers sending the same `expected` cannot both win.
    result = await db.execute(
        update(Teacher)
        .where(Teacher.id == teacher.id, Teacher.storage_mode.is_not_distinct_from(body.expected))
        .values(storage_mode=body.mode)
        .execution_options(synchronize_session=False)
    )
    if rowcount(result) == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The storage mode was changed elsewhere.",
            headers={"code": "ERR_STORAGE_MODE_CHANGED"},
        )
    await db.refresh(teacher)
    return _capabilities_out(teacher)


@router.put("/review-mail")
async def set_review_mail(body: ReviewMailUpdate, teacher: TeachingTeacher, db: DB) -> CapabilitiesOut:
    """Switch the mail on a student's objection on or off (issue #226)."""
    teacher.review_mail = body.review_mail
    return await _saved(teacher, db)


@router.put("/grading-controls-side")
async def set_grading_controls_side(
    body: GradingControlsSideUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """Put the grading view's controls on the left or the right (issue #328)."""
    teacher.grading_controls_side = body.grading_controls_side
    return await _saved(teacher, db)


@router.put("/grading-scratch-out")
async def set_grading_scratch_out(
    body: GradingScratchOutUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """Switch erasing pen marks and stamps by scribbling over them on or off (issue #330)."""
    teacher.grading_scratch_out = body.grading_scratch_out
    return await _saved(teacher, db)


@router.put("/preview-drawn-pages")
async def set_preview_drawn_pages(
    body: PreviewDrawnPagesUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """Choose drawn pages or the exact PDF for the exercise editor's live preview (issue #352)."""
    teacher.preview_drawn_pages = body.preview_drawn_pages
    return await _saved(teacher, db)


@router.put("/roster-reminder")
async def set_roster_reminder(
    body: RosterReminderUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """When former students are offered for deletion (issue #374); null restores 24 months."""
    teacher.roster_reminder_months = body.roster_reminder_months
    return await _saved(teacher, db)


@router.put("/modules")
async def set_module_choices(
    body: ModuleChoicesUpdate, teacher: TeachingTeacher, db: DB
) -> CapabilitiesOut:
    """Switch app modules on or off for this account (issue #219); parents and children follow. Answers the module question."""
    teacher.module_choices = app_modules.normalise_choices(teacher.module_choices or {}, body.choices)
    teacher.modules_snoozed_until = None
    return await _saved(teacher, db)


@router.post("/modules/snooze")
async def snooze_module_question(teacher: TeachingTeacher, db: DB) -> CapabilitiesOut:
    """"Ask me later": the module question waits two days (issue #219)."""
    teacher.modules_snoozed_until = app_modules.snooze_until()
    return await _saved(teacher, db)


@router.post(
    "/purge-server-student-data",
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_not_frozen)],
)
async def purge_server_student_data(
    request: Request,
    db: DB,
    teacher: TeachingTeacher,
) -> dict[str, Any]:
    """Soft-delete the teacher's student identities and scan submissions (hard delete after 7 days). LaTeX exercises, exam structures and their resource files stay (teacher-authored content). A file with personal data (e.g. a pupil photo) must be deleted with the exercise or itself."""
    now = datetime.now(UTC)
    retention_until = date.today() + timedelta(days=settings.RETENTION_GRACE_DAYS)

    # Get all exam IDs belonging to this teacher
    exam_ids_result = await db.execute(
        select(Exam.id).where(Exam.teacher_id == teacher.id)
    )
    exam_ids = exam_ids_result.scalars().all()

    # Persistent students, enrolments and sealed course details are pupil data too (issue #374).
    purged_roster = await purge_server_roster(db, teacher)

    if not exam_ids:
        return {
            "status": "ok",
            "purged_roster_students": purged_roster,
            "purged_student_identities": 0,
            "purged_submissions": 0,
            "retention_until": retention_until.isoformat(),
        }

    students_update = (
        update(StudentIdentity)
        .where(
            StudentIdentity.exam_id.in_(exam_ids),
            StudentIdentity.deleted_at.is_(None),
        )
        .values(deleted_at=now, retention_until=retention_until)
    )
    students_res = await db.execute(students_update)
    purged_students_count = rowcount(students_res)

    submissions_update = (
        update(ScanSubmission)
        .where(
            ScanSubmission.exam_id.in_(exam_ids),
            ScanSubmission.deleted_at.is_(None),
        )
        .values(deleted_at=now, retention_until=retention_until)
    )
    submissions_res = await db.execute(submissions_update)
    purged_submissions_count = rowcount(submissions_res)

    await audit_svc.log(db, request, teacher, "DELETE", teacher.id)

    return {
        "status": "ok",
        "purged_roster_students": purged_roster,
        "purged_student_identities": purged_students_count,
        "purged_submissions": purged_submissions_count,
        "retention_until": retention_until.isoformat(),
    }


@router.get("/me/export", status_code=status.HTTP_200_OK)
async def export_own_data(
    request: Request,
    db: DB,
    teacher: CurrentTeacher,
) -> dict[str, Any]:
    """GDPR Art. 15/20: machine-readable copy of the account holder's own data. Only what the server holds *about the teacher*: account fields, authored exams, audit trail. Student payloads are excluded (the server cannot read them); use the client-side export."""
    export = await build_export(teacher, db)
    await audit_svc.log(db, request, teacher, "EXPORT", teacher.id)
    return export


@router.post("/me/deletion-request", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("5/hour")
async def request_account_deletion(
    body: AccountDeletionRequestIn,
    request: Request,
    background_tasks: BackgroundTasks,
    db: DB,
    teacher: CurrentTeacher,
) -> dict[str, Any]:
    """GDPR Art. 17: ask to delete one's own account; mails a single-use confirmation link. The link leads to `POST /auth/account-deletion/confirm` (see `services/account_deletion.py`). A new request replaces an open one; the last admin account is refused up front."""
    await ensure_not_last_admin(db, teacher)
    mail = await create_deletion_request(db, teacher, keep_exercises=body.keep_exercises)
    await audit_svc.log(db, request, teacher, "DELETION_REQUESTED", teacher.id)
    await db.commit()
    background_tasks.add_task(account_mail.send_all, [mail])
    return {
        "status": "sent",
        "expires_in_minutes": settings.ACCOUNT_DELETION_TOKEN_TTL_MINUTES,
    }
