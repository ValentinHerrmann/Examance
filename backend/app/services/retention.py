"""Retention service — enforce GDPR Art. 5(1)(e) storage limitation."""
from __future__ import annotations

import hashlib
import logging
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.account_deletion_request import AccountDeletionRequest
from app.models.audit_log import AuditLog
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_contribution import (
    ExerciseContribution,
    ExerciseContributionResource,
)
from app.models.key_envelope import KeyEnvelope
from app.models.layout_report import LayoutReport, LayoutReportFile
from app.models.omr_training_sample import OmrTrainingSample
from app.models.password_reset_token import PasswordResetToken
from app.models.refresh_token import RefreshToken
from app.models.registration_request import RegistrationRequest
from app.models.result_share import ResultShare
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import (
    agent_tokens,
    blob_store,
    exam_statistics,
    result_deliveries,
    result_shares,
    scan_storage,
    team_signups,
    trash,
)

logger = logging.getLogger(__name__)


async def _count(db: AsyncSession, model: type[Any], where: ColumnElement[bool]) -> int:
    return await db.scalar(select(func.count()).select_from(model).where(where)) or 0


async def _sweep_orphan_scans(db: AsyncSession) -> int:
    """Delete scan files no row references (cascaded deletes, crashes, replaced scans)."""
    if not blob_store.configured():
        return 0
    paths = await db.scalars(
        select(ScanSubmission.scan_path).where(ScanSubmission.scan_path.isnot(None))
    )
    referenced = {path for path in paths if path is not None}
    # Files of deleted rows stay while their trash entry does (issue #125).
    referenced |= await trash.all_blob_refs(db)
    try:
        return blob_store.sweep_sync("scans", referenced)
    except blob_store.BlobStoreUnavailable as exc:
        logger.exception("scan sweep skipped: %s", exc.reason)
        return 0


async def _stamp_purged_results(
    db: AsyncSession,
    students: list[StudentIdentity],
    submissions: list[ScanSubmission],
    now: datetime,
) -> None:
    """A restore can no longer bring these rows back: stamp their live exams so it can say so (issue #181)."""
    exam_ids = {r.exam_id for r in students} | {r.exam_id for r in submissions}
    if exam_ids:
        await db.execute(
            update(Exam)
            .where(Exam.id.in_(exam_ids), Exam.deleted_at.is_(None))
            .values(results_purged_at=now)
        )


async def run(*, dry_run: bool = False) -> int:
    """Apply the retention policy and return the number of affected rows. Idempotent. Steps are numbered inline. Step 1 must cascade a grace deadline onto the exam's student data; step 11 hard-deletes the exam itself once that grace period has passed."""
    today = date.today()
    now = datetime.now(tz=UTC)
    grace_deadline = today + timedelta(days=settings.RETENTION_GRACE_DAYS)
    audit_cutoff = now - timedelta(days=settings.AUDIT_LOG_RETENTION_DAYS)
    sample_cutoff = today - timedelta(days=settings.TRAINING_SAMPLE_RETENTION_DAYS)
    pending_cutoff = now - timedelta(days=settings.PENDING_ACCOUNT_RETENTION_DAYS)

    async with AsyncSessionLocal() as db:
        # 1. Exams whose retention period has elapsed.
        expired_exams_res = await db.execute(
            select(Exam).where(
                Exam.retention_until < today,
                Exam.deleted_at.is_(None),
            )
        )
        expired_exams = list(expired_exams_res.scalars().all())
        expired_exam_ids = [exam.id for exam in expired_exams]

        # 2. Child rows already past their grace deadline.
        expired_students_res = await db.execute(
            select(StudentIdentity).where(
                StudentIdentity.retention_until < today,
                StudentIdentity.deleted_at.isnot(None),
            )
        )
        expired_students = list(expired_students_res.scalars().all())

        expired_submissions_res = await db.execute(
            select(ScanSubmission).where(
                ScanSubmission.retention_until < today,
                ScanSubmission.deleted_at.isnot(None),
            )
        )
        expired_submissions = list(expired_submissions_res.scalars().all())

        # 3. Audit entries past their own retention period (counted, deleted in bulk below).
        expired_audit_filter = AuditLog.created_at < audit_cutoff
        expired_audit_count = await _count(db, AuditLog, expired_audit_filter)

        # 4. Anonymous training samples past their retention period. Counted, then
        # deleted by date below — never by an id list, which a backlog would push
        # past the driver's bind-parameter limit.
        expired_sample_filter = OmrTrainingSample.created_on < sample_cutoff
        expired_sample_count = await _count(db, OmrTrainingSample, expired_sample_filter)

        # 5. Registration links that expired unused.
        expired_requests_filter = RegistrationRequest.expires_at < now
        expired_request_count = await _count(db, RegistrationRequest, expired_requests_filter)

        # 7. Account-deletion links that expired unconfirmed.
        expired_deletions_filter = AccountDeletionRequest.expires_at < now
        expired_deletion_count = await _count(
            db, AccountDeletionRequest, expired_deletions_filter
        )

        # 6. Pending accounts nobody approved, holding no data.
        stale_pending_res = await db.execute(
            select(Teacher).where(
                Teacher.approved_at.is_(None),
                Teacher.role == "teacher",
                Teacher.created_at < pending_cutoff,
                ~select(Exam.id).where(Exam.teacher_id == Teacher.id).exists(),
                ~select(Exercise.id).where(Exercise.teacher_id == Teacher.id).exists(),
                ~select(KeyEnvelope.id).where(KeyEnvelope.teacher_id == Teacher.id).exists(),
            )
        )
        stale_pending = list(stale_pending_res.scalars().all())

        # 8. Exercise proposals: decided ones (payload cleared at decision) and stale pending ones.
        contribution_filter = or_(
            and_(
                ExerciseContribution.status != "pending",
                ExerciseContribution.decided_at < now - timedelta(
                    days=settings.CONTRIBUTION_RETENTION_DAYS
                ),
            ),
            and_(
                ExerciseContribution.status == "pending",
                ExerciseContribution.created_at < now - timedelta(
                    days=settings.CONTRIBUTION_PENDING_MAX_DAYS
                ),
            ),
        )
        expired_contribution_count = await _count(db, ExerciseContribution, contribution_filter)
        # 8b. Exam proposals (issue #251), by the same rule; their exercise parts go with them.
        exam_contribution_filter = or_(
            and_(
                ExamContribution.status != "pending",
                ExamContribution.decided_at < now - timedelta(
                    days=settings.CONTRIBUTION_RETENTION_DAYS
                ),
            ),
            and_(
                ExamContribution.status == "pending",
                ExamContribution.created_at < now - timedelta(
                    days=settings.CONTRIBUTION_PENDING_MAX_DAYS
                ),
            ),
        )
        expired_exam_contribution_count = await _count(db, ExamContribution, exam_contribution_filter)

        # 10. Layout reports (plaintext shared with the admins), resolved or not.
        report_filter = LayoutReport.created_at < now - timedelta(
            days=settings.LAYOUT_REPORT_RETENTION_DAYS
        )
        expired_report_count = await _count(db, LayoutReport, report_filter)

        # 11. Soft-deleted exams whose grace period is over, by the same day rule as their
        # students (`retention_until < today`), whichever path soft-deleted them.
        purge_before = datetime.combine(
            today - timedelta(days=settings.RETENTION_GRACE_DAYS), time.min, tzinfo=UTC
        )
        purge_exam_filter = and_(Exam.deleted_at.isnot(None), Exam.deleted_at < purge_before)
        purge_exam_ids = list(await db.scalars(select(Exam.id).where(purge_exam_filter)))

        # 12. Session and reset tokens that can no longer be presented: expired refresh tokens
        # (the JWT fails first), and expired or spent reset tokens (both read as "invalid").
        stale_refresh_filter = RefreshToken.expires_at < now
        stale_refresh_count = await _count(db, RefreshToken, stale_refresh_filter)
        stale_reset_filter = or_(
            PasswordResetToken.expires_at < now, PasswordResetToken.used_at.isnot(None)
        )
        stale_reset_count = await _count(db, PasswordResetToken, stale_reset_filter)
        # Expired agent tokens (issue #361) and their key copies: nothing can present them any more.
        expired_agent_count = await agent_tokens.purge_expired(db, now, dry_run=True)

        # 13. Trash entries past their grace period (issue #125); their scan files go with them.
        expired_trash = list(await db.scalars(select(TrashItem).where(TrashItem.purge_after < now)))
        # 14. Students' result links past their expiry (issue #207); their ciphertext goes with them.
        expired_share_count = await _count(db, ResultShare, ResultShare.expires_at <= now)
        # 14b. Team sign-up links past their deadline (issue #434), with their claims, codes and submissions.
        expired_signup_count = await team_signups.purge_expired(db, now, dry_run=True)
        # 15. Delivery statuses of result mails and Artemis messages (issue #221).
        delivery_cutoff = now - timedelta(days=settings.DELIVERY_STATUS_RETENTION_DAYS)
        stale_delivery_count = await result_deliveries.purge_older_than(
            db, delivery_cutoff, dry_run=True
        )

        total_affected = (
            len(expired_exams)
            + len(expired_students)
            + len(expired_submissions)
            + expired_audit_count
            + expired_sample_count
            + expired_request_count
            + len(stale_pending)
            + expired_deletion_count
            + expired_contribution_count
            + expired_exam_contribution_count
            + expired_report_count
            + len(purge_exam_ids)
            + stale_refresh_count
            + stale_reset_count
            + expired_agent_count
            + len(expired_trash)
            + expired_share_count
            + expired_signup_count
            + stale_delivery_count
        )

        if dry_run:
            return total_affected

        # Soft-delete the exams and cascade the deadline onto their child rows, so the next run (after the grace period) erases them for good.
        for exam in expired_exams:
            exam.deleted_at = now
        # An exam past its retention takes its students' links with it at once.
        await result_shares.drop_exams(db, list(expired_exam_ids))
        await result_shares.purge_expired(db, now)
        await team_signups.purge_expired(db, now)
        await result_deliveries.drop_exams(db, list(expired_exam_ids))
        await result_deliveries.purge_older_than(db, delivery_cutoff)

        if expired_exam_ids:
            await db.execute(
                update(StudentIdentity)
                .where(
                    StudentIdentity.exam_id.in_(expired_exam_ids),
                    StudentIdentity.deleted_at.is_(None),
                )
                .values(deleted_at=now, retention_until=grace_deadline)
            )
            await db.execute(
                update(ScanSubmission)
                .where(
                    ScanSubmission.exam_id.in_(expired_exam_ids),
                    ScanSubmission.deleted_at.is_(None),
                )
                .values(deleted_at=now, retention_until=grace_deadline)
            )

        for student in expired_students:
            await db.delete(student)

        scan_storage.forget_scans(db, expired_submissions)
        for submission in expired_submissions:
            await db.delete(submission)

        await _stamp_purged_results(db, expired_students, expired_submissions, now)

        if expired_audit_count:
            await db.execute(delete(AuditLog).where(expired_audit_filter))

        if expired_sample_count:
            await db.execute(delete(OmrTrainingSample).where(expired_sample_filter))

        if expired_request_count:
            await db.execute(delete(RegistrationRequest).where(expired_requests_filter))

        for account in stale_pending:
            await db.delete(account)

        if expired_deletion_count:
            await db.execute(delete(AccountDeletionRequest).where(expired_deletions_filter))

        if expired_contribution_count:
            # Files first: SQLite (tests) does not enforce the ON DELETE CASCADE.
            await db.execute(
                delete(ExerciseContributionResource).where(
                    ExerciseContributionResource.contribution_id.in_(
                        select(ExerciseContribution.id).where(contribution_filter)
                    )
                )
            )
            await db.execute(delete(ExerciseContribution).where(contribution_filter))

        if expired_exam_contribution_count:
            # Parts and their files first: SQLite (tests) does not enforce the ON DELETE CASCADE.
            parts = select(ExerciseContribution.id).where(
                ExerciseContribution.exam_contribution_id.in_(
                    select(ExamContribution.id).where(exam_contribution_filter)
                )
            )
            await db.execute(
                delete(ExerciseContributionResource).where(
                    ExerciseContributionResource.contribution_id.in_(parts)
                )
            )
            await db.execute(delete(ExerciseContribution).where(ExerciseContribution.id.in_(parts)))
            await db.execute(delete(ExamContribution).where(exam_contribution_filter))

        if expired_report_count:
            await db.execute(
                delete(LayoutReportFile).where(
                    LayoutReportFile.report_id.in_(select(LayoutReport.id).where(report_filter))
                )
            )
            await db.execute(delete(LayoutReport).where(report_filter))

        if purge_exam_ids:
            # The exam's rows cascade in the DB, so its scan files are dropped explicitly. Legacy exercises still name their exam (`exercises.exam_id`, ON DELETE CASCADE) and may be linked into other exams: detach them first, they stay in the library.
            await scan_storage.forget_scans_of_exams(db, purge_exam_ids)
            result_shares.forget_files(db, purge_exam_ids)
            await db.execute(
                update(Exercise).where(Exercise.exam_id.in_(purge_exam_ids)).values(exam_id=None)
            )
            await exam_statistics.forget_exams(db, purge_exam_ids)
            await db.execute(delete(Exam).where(purge_exam_filter))

        await trash.purge(db, expired_trash)

        if stale_refresh_count:
            await db.execute(delete(RefreshToken).where(stale_refresh_filter))

        if stale_reset_count:
            await db.execute(delete(PasswordResetToken).where(stale_reset_filter))

        await agent_tokens.purge_expired(db, now)

        # Audit the exam expiries. Deliberately no entry per erased student record: that would recreate, in the audit trail, the very identifiers the erasure is meant to remove.
        db.add_all(
            [
                AuditLog(
                    teacher_id=None,  # System actor
                    teacher_email="system:retention-cron",
                    action="DELETE",
                    target_hash=hashlib.sha256(str(exam.id).encode()).hexdigest(),
                    ip_hash=None,
                )
                for exam in expired_exams
            ]
            + [
                # Same for expired pending accounts: the id's hash, never the address.
                AuditLog(
                    teacher_id=None,
                    teacher_email="system:retention-cron",
                    action="USER_REJECTED",
                    target_hash=hashlib.sha256(str(account.id).encode()).hexdigest(),
                    ip_hash=None,
                )
                for account in stale_pending
            ]
        )
        await db.commit()

        # 9. Scan and share files no row references.
        total_affected += await _sweep_orphan_scans(db)
        total_affected += await result_shares.sweep_orphan_files(db)

    return total_affected
