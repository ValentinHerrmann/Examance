"""Retention policy tests (GDPR Art. 5(1)(e), Art. 17).

Guards that expiring an exam also stamps its students and submissions with a grace deadline:
nothing else sets retention_until and nothing hard-deletes an Exam, so data would stay forever."""
from __future__ import annotations

import base64
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import settings
from app.models.audit_log import AuditLog
from app.models.exam import Exam
from app.models.exam_statistics import ExamStatistics
from app.models.password_reset_token import PasswordResetToken
from app.models.refresh_token import RefreshToken
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import blob_store, retention
from app.services.crypto import hash_password
from tests.factors import sign_in, unique_email


@pytest_asyncio.fixture
async def retention_db(engine, monkeypatch):
    """Point the retention service at the test engine and yield a session."""
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(retention, "AsyncSessionLocal", session_factory)
    async with session_factory() as session:
        yield session


async def _seed_exam(
    db: AsyncSession, *, retention_until: date, with_children: bool = True
) -> Exam:
    teacher = Teacher(
        email=f"retention-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=hash_password("twelve-chars-plus"),
        role="teacher",
        approved_at=datetime.now(UTC),
    )
    db.add(teacher)
    await db.flush()

    exam = Exam(
        teacher_id=teacher.id,
        title="Expiring exam",
        latex_template="",
        retention_until=retention_until,
    )
    db.add(exam)
    await db.flush()

    if with_children:
        pseudonym = uuid.uuid4().hex * 2  # 64 hex chars
        db.add(
            StudentIdentity(
                pseudonym_hmac=pseudonym[:64],
                exam_id=exam.id,
                pii_ciphertext=b"ciphertext",
                iv=b"\x00" * 12,
                encryption_salt=b"\x00" * 16,
            )
        )
        db.add(
            ScanSubmission(
                exam_id=exam.id,
                pseudonym_hmac=pseudonym[:64],
                scan_iv=b"\x00" * 12,
            )
        )
        await db.flush()

    await db.commit()
    return exam


@pytest.mark.asyncio
async def test_expired_exam_stamps_its_student_data_for_erasure(retention_db) -> None:
    exam = await _seed_exam(retention_db, retention_until=date.today() - timedelta(days=1))

    affected = await retention.run()
    assert affected >= 1

    refreshed = (
        await retention_db.execute(select(Exam).where(Exam.id == exam.id))
    ).scalar_one()
    assert refreshed.deleted_at is not None

    identity = (
        await retention_db.execute(
            select(StudentIdentity).where(StudentIdentity.exam_id == exam.id)
        )
    ).scalar_one()
    submission = (
        await retention_db.execute(
            select(ScanSubmission).where(ScanSubmission.exam_id == exam.id)
        )
    ).scalar_one()

    # This is the bug: both used to be left untouched forever.
    assert identity.deleted_at is not None
    assert identity.retention_until == date.today() + timedelta(
        days=settings.RETENTION_GRACE_DAYS
    )
    assert submission.deleted_at is not None
    assert submission.retention_until is not None


@pytest.mark.asyncio
async def test_data_survives_until_the_grace_period_elapses(retention_db) -> None:
    exam = await _seed_exam(retention_db, retention_until=date.today() - timedelta(days=1))
    await retention.run()
    await retention.run()  # idempotent; must not erase early

    identity = (
        await retention_db.execute(
            select(StudentIdentity).where(StudentIdentity.exam_id == exam.id)
        )
    ).scalar_one_or_none()
    assert identity is not None, "erased before the grace period elapsed"


@pytest.mark.asyncio
async def test_data_is_hard_deleted_once_the_grace_period_passes(retention_db) -> None:
    exam = await _seed_exam(retention_db, retention_until=date.today() - timedelta(days=1))
    await retention.run()

    # Wind the grace deadline into the past, as the passage of time would.
    past = date.today() - timedelta(days=1)
    for model in (StudentIdentity, ScanSubmission):
        rows = (
            await retention_db.execute(select(model).where(model.exam_id == exam.id))
        ).scalars().all()
        for row in rows:
            row.retention_until = past
    await retention_db.commit()

    await retention.run()

    identity = (
        await retention_db.execute(
            select(StudentIdentity).where(StudentIdentity.exam_id == exam.id)
        )
    ).scalar_one_or_none()
    submission = (
        await retention_db.execute(
            select(ScanSubmission).where(ScanSubmission.exam_id == exam.id)
        )
    ).scalar_one_or_none()
    assert identity is None
    assert submission is None


@pytest.mark.asyncio
async def test_unexpired_exam_is_untouched(retention_db) -> None:
    exam = await _seed_exam(retention_db, retention_until=date.today() + timedelta(days=30))
    await retention.run()

    refreshed = (
        await retention_db.execute(select(Exam).where(Exam.id == exam.id))
    ).scalar_one()
    identity = (
        await retention_db.execute(
            select(StudentIdentity).where(StudentIdentity.exam_id == exam.id)
        )
    ).scalar_one()
    assert refreshed.deleted_at is None
    assert identity.deleted_at is None


@pytest.mark.asyncio
async def test_dry_run_writes_nothing(retention_db) -> None:
    exam = await _seed_exam(retention_db, retention_until=date.today() - timedelta(days=1))

    count = await retention.run(dry_run=True)
    assert count >= 1

    refreshed = (
        await retention_db.execute(select(Exam).where(Exam.id == exam.id))
    ).scalar_one()
    identity = (
        await retention_db.execute(
            select(StudentIdentity).where(StudentIdentity.exam_id == exam.id)
        )
    ).scalar_one()
    assert refreshed.deleted_at is None
    assert identity.deleted_at is None


@pytest.mark.asyncio
async def test_audit_entries_past_retention_are_removed(retention_db) -> None:
    stale = AuditLog(
        teacher_id=None,
        teacher_email="stale@example.com",
        action="LOGIN",
        created_at=datetime.now(tz=UTC)
        - timedelta(days=settings.AUDIT_LOG_RETENTION_DAYS + 1),
    )
    fresh = AuditLog(
        teacher_id=None,
        teacher_email="fresh@example.com",
        action="LOGIN",
        created_at=datetime.now(tz=UTC),
    )
    retention_db.add_all([stale, fresh])
    await retention_db.commit()

    await retention.run()

    remaining = (
        await retention_db.execute(
            select(AuditLog).where(AuditLog.teacher_email.in_(["stale@example.com", "fresh@example.com"]))
        )
    ).scalars().all()
    emails = {entry.teacher_email for entry in remaining}
    assert "stale@example.com" not in emails
    assert "fresh@example.com" in emails


async def _exam_with_results(client: AsyncClient) -> tuple[str, str, str]:
    """An exam with one student identity and one submission, created through the API."""
    exam = await client.post(
        "/api/v1/exams",
        json={
            "title": "Exam to delete",
            "retention_until": (date.today() + timedelta(days=365)).isoformat(),
        },
    )
    assert exam.status_code == 201, exam.text
    exam_id = exam.json()["id"]
    pseudonym = uuid.uuid4().hex * 2
    student = await client.post(
        f"/api/v1/exams/{exam_id}/students",
        json={
            "pseudonym_hmac": pseudonym,
            "pii_ciphertext_b64": base64.b64encode(b"PII").decode(),
            "iv_b64": base64.b64encode(b"\x01" * 12).decode(),
            "encryption_salt_b64": base64.b64encode(b"\x02" * 16).decode(),
        },
    )
    assert student.status_code == 201, student.text
    submission = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={"pseudonym_hmac": pseudonym, "total_score": 7.0},
    )
    assert submission.status_code == 201, submission.text
    return exam_id, pseudonym, submission.json()["id"]


@pytest.mark.asyncio
async def test_deleted_exam_leaves_the_trash_once_its_grace_period_passes(
    client: AsyncClient, retention_db
) -> None:
    """Issue #125: a deleted exam waits in the trash, then retention erases the entry."""
    await sign_in(client, retention_db, unique_email("delete-exam"))
    exam_id, _, _ = await _exam_with_results(client)

    deleted = await client.delete(f"/api/v1/exams/{exam_id}")
    assert deleted.status_code == 204

    exam_uuid = uuid.UUID(exam_id)
    retention_db.expire_all()
    for model in (StudentIdentity, ScanSubmission):
        rows = await retention_db.execute(select(model).where(model.exam_id == exam_uuid))
        assert rows.scalar_one_or_none() is None
    item = (
        await retention_db.execute(select(TrashItem).where(TrashItem.exam_id == exam_uuid))
    ).scalar_one()
    assert item.kind == "exam"
    # Read before expire_all(): touching an expired instance lazy-loads outside the async context.
    item_id = item.id

    await retention.run()
    retention_db.expire_all()
    assert await retention_db.get(TrashItem, item_id) is not None

    await retention_db.execute(
        update(TrashItem)
        .where(TrashItem.id == item_id)
        .values(purge_after=datetime.now(UTC) - timedelta(minutes=1))
    )
    await retention_db.commit()
    await retention.run()
    retention_db.expire_all()
    assert await retention_db.get(TrashItem, item_id) is None


async def _present(db: AsyncSession, *ids: uuid.UUID) -> set[uuid.UUID]:
    db.expire_all()
    return set(await db.scalars(select(Exam.id).where(Exam.id.in_(ids))))


@pytest.mark.asyncio
async def test_soft_deleted_exam_is_hard_deleted_once_its_grace_period_passes(
    retention_db, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "BLOB_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "BLOB_STORAGE_BACKEND", "fs")
    blob_store.init()
    later = date.today() + timedelta(days=30)
    over = await _seed_exam(retention_db, retention_until=later, with_children=False)
    waiting = await _seed_exam(retention_db, retention_until=later, with_children=False)
    live = await _seed_exam(retention_db, retention_until=later, with_children=False)
    now = datetime.now(UTC)
    over.deleted_at = now - timedelta(days=settings.RETENTION_GRACE_DAYS + 2)
    waiting.deleted_at = now - timedelta(days=1)
    await retention_db.commit()
    # The cascade drops the files the purged exam's rows name (never a whole dir), so the row names its file.
    over_file = blob_store.put_sync("scans", str(over.id), "s", b"scan")
    retention_db.add(
        ScanSubmission(
            exam_id=over.id,
            pseudonym_hmac=uuid.uuid4().hex * 2,
            scan_iv=b"\x00" * 12,
            scan_path=over_file,
        )
    )
    await retention_db.commit()
    kept_file = blob_store.put_sync("scans", str(waiting.id), "s", b"scan")

    over_id, waiting_id, live_id = over.id, waiting.id, live.id

    await retention.run(dry_run=True)
    assert await _present(retention_db, over_id, waiting_id, live_id) == {
        over_id, waiting_id, live_id
    }

    await retention.run()
    # Only the exam past its grace period goes; its scan files go with it, not the others'.
    assert await _present(retention_db, over_id, waiting_id, live_id) == {waiting_id, live_id}
    assert [ref for ref, _ in blob_store.iter_refs("scans")] == [kept_file]


@pytest.mark.asyncio
async def test_unusable_session_and_reset_tokens_are_purged(retention_db) -> None:
    exam = await _seed_exam(
        retention_db, retention_until=date.today() + timedelta(days=30), with_children=False
    )
    teacher_id = exam.teacher_id
    now = datetime.now(UTC)
    day = timedelta(days=1)

    def refresh(*, expires: datetime, revoked: bool = False) -> RefreshToken:
        return RefreshToken(
            jti=str(uuid.uuid4()), teacher_id=teacher_id, expires_at=expires, revoked=revoked
        )

    def reset(*, expires: datetime, used: datetime | None = None) -> PasswordResetToken:
        return PasswordResetToken(
            teacher_id=teacher_id,
            token_hash=uuid.uuid4().hex * 2,
            expires_at=expires,
            used_at=used,
        )

    expired_refresh = refresh(expires=now - day)
    live_refresh = refresh(expires=now + day)
    # Revoked but unexpired stays: presenting it again is how a stolen cookie is detected.
    revoked_refresh = refresh(expires=now + day, revoked=True)
    expired_reset = reset(expires=now - day)
    used_reset = reset(expires=now + day, used=now)
    live_reset = reset(expires=now + day)
    retention_db.add_all(
        [expired_refresh, live_refresh, revoked_refresh, expired_reset, used_reset, live_reset]
    )
    await retention_db.commit()
    kept_refresh = {live_refresh.jti, revoked_refresh.jti}
    kept_reset = {live_reset.id}

    await retention.run()

    retention_db.expire_all()
    refresh_left = await retention_db.scalars(
        select(RefreshToken.jti).where(RefreshToken.teacher_id == teacher_id)
    )
    reset_left = await retention_db.scalars(
        select(PasswordResetToken.id).where(PasswordResetToken.teacher_id == teacher_id)
    )
    assert set(refresh_left) == kept_refresh
    assert set(reset_left) == kept_reset


async def _seed_statistics(db: AsyncSession, exam: Exam, *, keep: bool) -> uuid.UUID:
    row = ExamStatistics(
        teacher_id=exam.teacher_id,
        exam_id=exam.id,
        keep_after_exam_delete=keep,
        payload_ciphertext=b"sealed-statistics",
        payload_iv=b"\x00" * 12,
        byte_size=17,
        computed_at=datetime.now(UTC),
    )
    db.add(row)
    await db.commit()
    return row.id


async def _statistics_ids(db: AsyncSession) -> set[uuid.UUID]:
    return set(await db.scalars(select(ExamStatistics.id)))


@pytest.mark.asyncio
async def test_results_purge_keeps_the_statistics(retention_db) -> None:
    """Issue #238: the whole point of the record is to outlive the exam's results."""
    exam = await _seed_exam(retention_db, retention_until=date.today() - timedelta(days=1))
    stats_id = await _seed_statistics(retention_db, exam, keep=False)
    await retention.run()
    past = date.today() - timedelta(days=1)
    for model in (StudentIdentity, ScanSubmission):
        await retention_db.execute(
            update(model).where(model.exam_id == exam.id).values(retention_until=past)
        )
    await retention_db.commit()

    await retention.run()

    assert stats_id in await _statistics_ids(retention_db)


@pytest.mark.asyncio
async def test_hard_deleted_exam_keeps_only_kept_statistics(retention_db) -> None:
    later = date.today() + timedelta(days=30)
    kept_exam = await _seed_exam(retention_db, retention_until=later, with_children=False)
    dropped_exam = await _seed_exam(retention_db, retention_until=later, with_children=False)
    kept = await _seed_statistics(retention_db, kept_exam, keep=True)
    dropped = await _seed_statistics(retention_db, dropped_exam, keep=False)
    gone = datetime.now(UTC) - timedelta(days=settings.RETENTION_GRACE_DAYS + 2)
    kept_exam.deleted_at = gone
    dropped_exam.deleted_at = gone
    await retention_db.commit()

    await retention.run()

    remaining = await _statistics_ids(retention_db)
    assert kept in remaining
    assert dropped not in remaining


@pytest.mark.asyncio
async def test_an_erased_exam_closes_the_proposals_sent_to_it(retention_db) -> None:
    """Regression (#475): erasing an exam for good cascaded other teachers' pending proposals away without a word."""
    from app.models.exam_contribution import ExamContribution

    later = date.today() + timedelta(days=30)
    exam = await _seed_exam(retention_db, retention_until=later, with_children=False)
    exam.deleted_at = datetime.now(UTC) - timedelta(days=settings.RETENTION_GRACE_DAYS + 2)
    contributor = Teacher(email=unique_email("proposer"), role="teacher", approved_at=datetime.now(UTC))
    retention_db.add(contributor)
    await retention_db.flush()
    pending = ExamContribution(
        owner_id=exam.teacher_id, contributor_id=contributor.id, source_exam_id=exam.id,
        header={"topic": "x"}, structure={"items": []},
    )
    retention_db.add(pending)
    await retention_db.commit()
    pending_id, exam_id = pending.id, exam.id

    await retention.run()

    retention_db.expire_all()
    row = await retention_db.get(ExamContribution, pending_id)
    assert row is not None
    assert (row.status, row.source_exam_id, row.header, row.structure) == ("rejected", None, None, None)
    assert row.decision_note == "Closed automatically: the original exam was deleted for good."
    assert row.decided_at is not None
    assert await retention_db.get(Exam, exam_id) is None
