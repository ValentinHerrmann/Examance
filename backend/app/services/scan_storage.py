"""Where a submission's scan lives: one of `scan_path` (file partition) or `scan_ciphertext` (DB). The only code that reads or writes those two columns; moves between them: `blob_migration`."""
from __future__ import annotations

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.scan_submission import ScanSubmission
from app.services import blob_store

KIND = "scans"
# AES-GCM ciphertext is incompressible: its own media type keeps GZipMiddleware off it (app/main.py), while plain octet-stream (TeX Live files) stays compressed.
SEALED_MEDIA_TYPE = "application/vnd.examance.sealed"
# Carries the scan's IV next to the raw bytes of GET .../scan; exposed to the SPA in middleware/cors.py.
SCAN_IV_HEADER = "X-Scan-Iv"


def has_scan(sub: ScanSubmission) -> bool:
    """Only for rows loaded from the DB (`scan_in_db` is a SQL expression, unset on new rows)."""
    return sub.scan_path is not None or bool(sub.scan_in_db)


async def load_scan(db: AsyncSession, sub: ScanSubmission) -> bytes | None:
    # Both set only if a pre-#114 backend rewrote a moved row mid-deploy: the DB copy is newer.
    if sub.scan_in_db:
        return await db.scalar(
            select(ScanSubmission.scan_ciphertext).where(ScanSubmission.id == sub.id)
        )
    if sub.scan_path is not None:
        return await blob_store.get(sub.scan_path)
    return None


async def store_scan(
    db: AsyncSession, sub: ScanSubmission, exam_id: uuid.UUID, sub_id: uuid.UUID, data: bytes
) -> None:
    """Put *data* where the configured backend says; the replaced file goes after the commit."""
    old_path = sub.scan_path
    if blob_store.writes_to_files():
        ref = await blob_store.put(KIND, str(exam_id), str(sub_id), data)
        blob_store.remember_written(db, ref)
        sub.scan_path, sub.scan_ciphertext = ref, None
    else:
        sub.scan_path, sub.scan_ciphertext = None, data
    if old_path is not None:
        blob_store.delete_after_commit(db, old_path)


def forget_scans(db: AsyncSession, subs: Iterable[ScanSubmission]) -> None:
    """For deleting single rows (directly or by a DB cascade): drop their files after the commit."""
    for sub in subs:
        if sub.scan_path is not None:
            blob_store.delete_after_commit(db, sub.scan_path)


async def forget_scans_of_exams(db: AsyncSession, exam_ids: list[uuid.UUID]) -> None:
    """For deletes that cascade in the DB (the ORM never sees the rows): drop exactly the files those rows name, never a whole dir (a dir delete once took the scans of a live exam); strays go to the sweep."""
    if not blob_store.configured() or not exam_ids:
        return
    paths = await db.scalars(
        select(ScanSubmission.scan_path).where(
            ScanSubmission.exam_id.in_(exam_ids), ScanSubmission.scan_path.isnot(None)
        )
    )
    for path in paths:
        if path is not None:
            blob_store.delete_after_commit(db, path)
