"""Scan file partition (issue #114): guard, atomic writes, dual read, sweep."""
from __future__ import annotations

import base64
import os
import time
import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.scan_submission import ScanSubmission
from app.services import blob_store
from tests.test_api import _create_teacher_and_login


@pytest.fixture
def store(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(settings, "BLOB_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "BLOB_STORAGE_BACKEND", "fs")
    blob_store.init()
    return tmp_path


def test_unmarked_dir_is_refused(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "BLOB_STORAGE_DIR", str(tmp_path))
    with pytest.raises(blob_store.BlobStoreUnavailable):
        blob_store.put_sync("scans", "e", "s", b"data")
    assert list(tmp_path.iterdir()) == []


def test_foreign_stack_dir_is_refused(store: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://other.example")
    with pytest.raises(blob_store.BlobStoreUnavailable):
        blob_store.root()


def test_rebind_after_domain_move_only_from_the_named_address(store: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression: a domain move changed FRONTEND_URL and every scan read failed with 503."""
    old = settings.FRONTEND_URL.rstrip("/")
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://new.example")
    with pytest.raises(blob_store.BlobStoreUnavailable):
        blob_store.root()
    with pytest.raises(blob_store.BlobStoreUnavailable):
        blob_store.rebind("https://someone-else.example")
    assert blob_store.rebind(old + "/") == store
    assert blob_store.root() == store
    assert blob_store.rebind(old) == store  # idempotent once moved


def test_put_get_and_ref_escape(store: Path) -> None:
    ref = blob_store.put_sync("scans", "e", "s", b"data")
    assert blob_store.get_sync(ref) == b"data"
    assert ref != blob_store.put_sync("scans", "e", "s", b"data")  # fresh file per write
    with pytest.raises(ValueError):
        blob_store.get_sync("../outside")


def test_sweep_keeps_referenced_and_fresh_files(store: Path) -> None:
    kept = blob_store.put_sync("scans", "e", "kept", b"1")
    fresh = blob_store.put_sync("scans", "e", "fresh", b"2")
    stale = blob_store.put_sync("scans", "e", "stale", b"3")
    old = time.time() - 2 * blob_store.SWEEP_MIN_AGE_SECONDS
    for ref in (kept, stale):
        os.utime(store / ref, (old, old))
    assert blob_store.sweep_sync("scans", {kept}) == 1
    assert {ref for ref, _ in blob_store.iter_refs("scans")} == {kept, fresh}


@pytest.mark.asyncio
async def test_scan_round_trip_through_files(
    client: AsyncClient, db: AsyncSession, store: Path
) -> None:
    await _create_teacher_and_login(client, db, f"blob-{uuid.uuid4().hex[:8]}@example.com")
    exam = await client.post(
        "/api/v1/exams", json={"title": "Blob exam", "retention_until": "2027-12-31"}
    )
    exam_id = exam.json()["id"]
    sub_id = str(uuid.uuid4())
    payload = {
        "id": sub_id,
        "pseudonym_hmac": "c" * 64,
        "scan_ciphertext_b64": base64.b64encode(b"first").decode(),
        "scan_iv_b64": base64.b64encode(b"123456789012").decode(),
    }
    created = await client.post(f"/api/v1/exams/{exam_id}/submissions", json=payload)
    assert created.status_code == 201, created.text
    assert created.json()["has_scan"] is True

    payload["scan_ciphertext_b64"] = base64.b64encode(b"second").decode()
    replaced = await client.post(f"/api/v1/exams/{exam_id}/submissions", json=payload)
    assert replaced.status_code == 201, replaced.text

    row = (
        await db.execute(select(ScanSubmission).where(ScanSubmission.id == uuid.UUID(sub_id)))
    ).scalar_one()
    assert row.scan_path is not None
    assert not row.scan_in_db
    # The replaced file was dropped after the commit.
    assert [ref for ref, _ in blob_store.iter_refs("scans")] == [row.scan_path]

    fetched = await client.get(f"/api/v1/exams/{exam_id}/submissions/{sub_id}")
    assert base64.b64decode(fetched.json()["scan_ciphertext_b64"]) == b"second"
    listed = await client.get(f"/api/v1/exams/{exam_id}/submissions")
    assert listed.json()[0]["has_scan"] is True


@pytest.mark.asyncio
async def test_erasing_a_student_removes_the_scan_files_of_their_submissions(
    client: AsyncClient, db: AsyncSession, store: Path
) -> None:
    await _create_teacher_and_login(client, db, f"erase-{uuid.uuid4().hex[:8]}@example.com")
    exam = await client.post(
        "/api/v1/exams", json={"title": "Erase exam", "retention_until": "2027-12-31"}
    )
    exam_id = exam.json()["id"]
    for pseudonym in ("d" * 64, "e" * 64):
        sub = await client.post(
            f"/api/v1/exams/{exam_id}/submissions",
            json={
                "pseudonym_hmac": pseudonym,
                "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
                "scan_iv_b64": base64.b64encode(b"123456789012").decode(),
            },
        )
        assert sub.status_code == 201, sub.text
    assert len(list(blob_store.iter_refs("scans"))) == 2

    erased = await client.delete(
        f"/api/v1/exams/{exam_id}/students/{'d' * 64}", params={"permanent": "true"}
    )
    assert erased.status_code == 204, erased.text

    # The FK cascade drops the row, not the file: only the other student's scan may remain.
    remaining = await db.execute(
        select(ScanSubmission.scan_path).where(ScanSubmission.exam_id == uuid.UUID(exam_id))
    )
    assert [ref for ref, _ in blob_store.iter_refs("scans")] == list(remaining.scalars())


async def test_exam_cascade_drops_only_the_files_its_rows_name(
    client: AsyncClient, db: AsyncSession, store: Path
) -> None:
    from app.services import scan_storage

    await _create_teacher_and_login(client, db, f"blob-{uuid.uuid4().hex[:8]}@example.com")
    exam = await client.post(
        "/api/v1/exams", json={"title": "Cascade exam", "retention_until": "2027-12-31"}
    )
    exam_id = exam.json()["id"]
    await _upload(client, exam_id, "d")
    (named,) = [ref for ref, _ in blob_store.iter_refs("scans")]
    # Regression: the cascade removed the whole exam dir, so a file no row of the purged set names went too.
    stray = store / "scans" / exam_id / "other.bin"
    stray.write_bytes(b"keep")

    await scan_storage.forget_scans_of_exams(db, [uuid.UUID(exam_id)])
    await db.commit()

    assert not (store / named).exists()
    assert stray.exists()


async def _upload(client: AsyncClient, exam_id: str, hmac_char: str) -> str:
    sub_id = str(uuid.uuid4())
    created = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={
            "id": sub_id,
            "pseudonym_hmac": hmac_char * 64,
            "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
            "scan_iv_b64": base64.b64encode(b"123456789012").decode(),
        },
    )
    assert created.status_code == 201, created.text
    return sub_id


async def test_check_blobs_reports_and_forgets_only_missing_files(
    client: AsyncClient, db: AsyncSession, store: Path
) -> None:
    from datetime import UTC, datetime, timedelta

    from app.models.teacher import Teacher
    from app.models.trash_item import TrashItem
    from app.services import blob_audit

    email = f"audit-{uuid.uuid4().hex[:8]}@example.com"
    await _create_teacher_and_login(client, db, email)
    exam = await client.post(
        "/api/v1/exams", json={"title": "Audit exam", "retention_until": "2027-12-31"}
    )
    exam_id = exam.json()["id"]
    exam_uuid = uuid.UUID(exam_id)
    healthy = await _upload(client, exam_id, "e")
    lost = await _upload(client, exam_id, "f")
    lost_row = (
        await db.execute(select(ScanSubmission).where(ScanSubmission.id == uuid.UUID(lost)))
    ).scalar_one()
    assert lost_row.scan_path is not None
    # Regression: after a DB restore and storage move, rows named files the store never had.
    (store / lost_row.scan_path).unlink()
    (store / "scans" / exam_id / "stray.bin").write_bytes(b"x")
    kept_ref = f"scans/{exam_id}/trashed.bin"
    (store / kept_ref).write_bytes(b"y")
    teacher_id = await db.scalar(select(Teacher.id).where(Teacher.email == email))
    now = datetime.now(UTC)
    db.add(
        TrashItem(
            teacher_id=teacher_id, group_id=uuid.uuid4(), kind="submission", exam_id=None,
            label={}, payload=b"", blob_refs=[kept_ref], deleted_at=now,
            purge_after=now + timedelta(days=7),
        )
    )
    # Another exam's row whose file is elsewhere: the scoped audit must neither report nor clear it.
    other = await client.post(
        "/api/v1/exams", json={"title": "Other exam", "retention_until": "2027-12-31"}
    )
    other_exam = uuid.UUID(other.json()["id"])
    foreign = ScanSubmission(
        exam_id=other_exam, pseudonym_hmac="a" * 64, scan_iv=b"\x00" * 12,
        scan_path=f"scans/{other_exam}/elsewhere.bin",
    )
    db.add(foreign)
    await db.flush()

    # Unscoped, the other exam's row counts too (CI shares one database across tests).
    assert {uuid.UUID(lost), foreign.id} <= set((await blob_audit.audit(db)).missing_ids)
    report = await blob_audit.audit(db, exam_id=exam_uuid)
    assert report.missing_ids == [uuid.UUID(lost)]
    assert set(report.exams) == {exam_uuid}
    assert (report.held_by_trash, report.unreferenced) == (1, 1)
    assert report.broken

    assert await blob_audit.forget_missing(db, report) == 1
    await db.commit()
    paths = dict(
        (await db.execute(select(ScanSubmission.id, ScanSubmission.scan_path).where(
            ScanSubmission.id.in_([uuid.UUID(healthy), uuid.UUID(lost), foreign.id])
        ))).tuples().all()
    )
    assert paths[uuid.UUID(lost)] is None
    assert paths[uuid.UUID(healthy)] is not None
    assert paths[foreign.id] is not None
    assert not (await blob_audit.audit(db, exam_id=exam_uuid)).broken


async def test_savepoint_rollback_drops_only_its_own_blob_work(
    db: AsyncSession, store: Path
) -> None:
    """Regression (#479): a SAVEPOINT rollback deleted every file the session had written, though the outer commit still names them."""
    before = blob_store.put_sync("scans", "e", "before", b"1")
    blob_store.remember_written(db, before)
    old = blob_store.put_sync("scans", "e", "old", b"2")
    blob_store.delete_after_commit(db, old)
    kept_old = blob_store.put_sync("scans", "e", "kept-old", b"3")

    class Refused(Exception):
        pass

    written: list[str] = []

    async def refused_savepoint() -> None:
        async with db.begin_nested():
            written.append(blob_store.put_sync("scans", "e", "inside", b"4"))
            blob_store.remember_written(db, written[0])
            blob_store.delete_after_commit(db, kept_old)
            raise Refused

    with pytest.raises(Refused):
        await refused_savepoint()
    inside = written[0]
    assert (store / before).exists()
    assert not (store / inside).exists()

    await db.commit()
    assert (store / before).exists()
    assert not (store / old).exists()
    assert (store / kept_old).exists()


async def test_check_blobs_aborts_when_the_store_drops_mid_run(
    client: AsyncClient, db: AsyncSession, store: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Regression (#479): a mount that dropped after the audit started read every later file as missing, and `--forget-missing` cleared intact rows."""
    from app.services import blob_audit

    await _create_teacher_and_login(client, db, f"drop-{uuid.uuid4().hex[:8]}@example.com")
    exam = await client.post(
        "/api/v1/exams", json={"title": "Drop exam", "retention_until": "2027-12-31"}
    )
    exam_id = exam.json()["id"]
    await _upload(client, exam_id, "d")
    report = await blob_audit.audit(db, exam_id=uuid.UUID(exam_id))
    assert not report.broken

    def unavailable(ref: str) -> Path:
        raise blob_store.BlobStoreUnavailable("mount down")

    monkeypatch.setattr(blob_store, "_resolve", unavailable)
    with pytest.raises(blob_store.BlobStoreUnavailable):
        await blob_audit.audit(db, exam_id=uuid.UUID(exam_id))
    (store / blob_store.SENTINEL).unlink()
    with pytest.raises(blob_store.BlobStoreUnavailable):
        await blob_audit.forget_missing(db, report)
