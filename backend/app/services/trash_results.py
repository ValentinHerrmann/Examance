"""Grading results waiting in the server trash of an account that keeps its results in the browser: read them so the browser can take them over, then erase what arrived (docs/dev/trash.md, "Moving to the browser")."""
from __future__ import annotations

import uuid
from collections.abc import Collection
from datetime import UTC, datetime
from typing import Any

from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.errors import api_error
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.schemas.trash import TrashResultsOut
from app.services import blob_store, trash
from app.services.trash_snapshots import CHUNK, decode_doc

# How the API names the payload of each sealed roster or gradebook row.
_SEALED = {"payload_ciphertext": "payload_ciphertext_b64", "payload_iv": "payload_iv_b64", "key_id": "key_id_b64"}
_BYTES = {
    "pii_ciphertext": "pii_ciphertext_b64",
    "iv": "iv_b64",
    "encryption_salt": "encryption_salt_b64",
    "annotation_ciphertext": "annotation_ciphertext_b64",
    "annotation_iv": "annotation_iv_b64",
    "scan_iv": "scan_iv_b64",
    **_SEALED,
}
_SCAN_COLUMNS = ("scan_ciphertext", "scan_path")


def _wire(row: dict[str, Any]) -> dict[str, Any]:
    """A stored row under the names the live endpoints use; bytes are base64 in the payload already."""
    out = {_BYTES.get(name, name): value for name, value in row.items() if name not in _SCAN_COLUMNS}
    if "annotation_ciphertext" in row:
        out["has_annotations"] = bool(row["annotation_ciphertext"])
    if "scan_iv" in row:
        out["has_scan"] = any(row.get(name) for name in _SCAN_COLUMNS)
    return out


def _is_details_fill(fill: dict[str, Any]) -> bool:
    return bool(fill["cols"] == list(trash.COURSE_DETAIL_COLUMNS))


def _course_details(doc: trash.Doc) -> list[dict[str, Any]]:
    """The sealed details of the courses in the entry, whether the course still waits with them or came back already."""
    rows = [*doc.get("rows", {}).get("courses", []), *(f["row"] for f in doc.get("fills", []) if _is_details_fill(f))]
    return [
        {
            "id": row["id"],
            "payload_ciphertext_b64": row["details_ciphertext"],
            "payload_iv_b64": row["details_iv"],
            "key_id_b64": row["details_key_id"],
        }
        for row in rows
        if row.get("details_ciphertext") is not None
    ]


def _holds_results(doc: trash.Doc) -> bool:
    if doc.get("meta", {}).get("linked_exams"):
        # Scores of a colleague's exam (`snapshot_exercise`) are not this account's to take: the entry waits out its days.
        return False
    rows = doc.get("rows", {})
    return (
        any(rows.get(name) for name in trash.RESULT_TABLES)
        or any(fill["table"] in trash.RESULT_TABLES for fill in doc.get("fills", []))
        or bool(_course_details(doc))
    )


async def _own_entry(db: AsyncSession, teacher: Teacher, entry_id: uuid.UUID) -> TrashItem:
    item = await db.scalar(select(TrashItem).where(TrashItem.id == entry_id, TrashItem.teacher_id == teacher.id))
    if item is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Trash entry not found.", "ERR_TRASH_NOT_FOUND")
    return item


async def entries_with_results(db: AsyncSession, teacher: Teacher) -> list[uuid.UUID]:
    """The teacher's entries, still within their days, that hold any result."""
    ids = await db.scalars(
        select(TrashItem.id).where(TrashItem.teacher_id == teacher.id, TrashItem.purge_after >= datetime.now(UTC))
    )
    found: list[uuid.UUID] = []
    # One payload at a time: an entry can carry every scan of an exam.
    for entry_id in ids.all():
        payload = await db.scalar(select(TrashItem.payload).where(TrashItem.id == entry_id))
        if payload is not None and _holds_results(decode_doc(payload)):
            found.append(entry_id)
    return found


async def results_of(db: AsyncSession, teacher: Teacher, entry_id: uuid.UUID) -> TrashResultsOut:
    """One entry's results as the live endpoints would return them, scans left out."""
    item = await _own_entry(db, teacher, entry_id)
    doc = decode_doc(item.payload)
    label: dict[str, Any] = item.label or {}
    versions: dict[str, int] = doc.get("meta", {}).get("pseudonym_versions", {})
    version = versions.get(str(item.exam_id), label.get("pseudonym_version") or 1)

    def rows(table: str) -> list[dict[str, Any]]:
        keyed = {"pseudonym_version": version} if table in ("student_identities", "scan_submissions") else {}
        return [{**_wire(row), **keyed} for row in doc.get("rows", {}).get(table, [])]

    cleared = [
        {
            "total_score": None,
            **_wire(fill["row"]),
            "exam_id": item.exam_id,
            "pseudonym_hmac": label.get("pseudonym_hmac", ""),
            "pseudonym_version": version,
            "created_at": item.deleted_at,
        }
        for fill in doc.get("fills", [])
        if fill["table"] == "scan_submissions"
    ]
    return TrashResultsOut.model_validate(
        {
            "id": item.id,
            "group_id": item.group_id,
            "kind": item.kind,
            "exam_id": item.exam_id,
            "pseudonym_hmac": label.get("pseudonym_hmac"),
            "pseudonym_version": version,
            "course_title": label.get("course_title"),
            "exercise_name": label.get("exercise_name"),
            "deleted_at": item.deleted_at,
            "purge_after": item.purge_after,
            "students": rows("student_identities"),
            "submissions": rows("scan_submissions"),
            "scores": rows("exercise_scores"),
            "reviews": rows("grading_reviews"),
            "cleared": cleared,
            "course_details": _course_details(doc),
            "roster_students": rows("roster_students"),
            "enrolments": rows("course_enrolments"),
            "grade_items": rows("grade_items"),
            "grade_entries": rows("grade_entries"),
            "participation_notes": rows("participation_notes"),
        }
    )


async def scan_of(
    db: AsyncSession, teacher: Teacher, entry_id: uuid.UUID, submission_id: uuid.UUID
) -> tuple[bytes, bytes]:
    """The sealed scan (and its IV) of one paper in an entry."""
    item = await _own_entry(db, teacher, entry_id)
    for row in await trash.captured_rows(db, [item], "scan_submissions"):
        if row["id"] != submission_id:
            continue
        # As in `scan_storage.load_scan`: bytes in the row are newer than a file.
        data = row["scan_ciphertext"] or (await blob_store.get(row["scan_path"]) if row["scan_path"] else None)
        if data:
            return data, row["scan_iv"]
    raise api_error(status.HTTP_404_NOT_FOUND, "This submission has no scan.", "ERR_SUBMISSION_NO_SCAN")


def _drop_results(doc: trash.Doc) -> bool:
    """Take every result out; exams, exercises and course titles stay restorable."""
    if not _holds_results(doc):
        return False
    for name in trash.RESULT_TABLES:
        doc["rows"].pop(name, None)
    for course in doc["rows"].get("courses", []):
        course.update(dict.fromkeys(trash.COURSE_DETAIL_COLUMNS))
    doc["fills"] = [f for f in doc["fills"] if f["table"] not in trash.RESULT_TABLES and not _is_details_fill(f)]
    return True


async def erase_taken_over(db: AsyncSession, teacher: Teacher, entry_ids: Collection[uuid.UUID]) -> int:
    """Erase the results of exactly these entries, which the browser says it stored; ids of other accounts or of entries gone meanwhile are ignored. Returns how many it changed."""
    ids = sorted(set(entry_ids))
    done = 0
    for start in range(0, len(ids), CHUNK):
        items = await db.scalars(
            select(TrashItem)
            .where(TrashItem.teacher_id == teacher.id, TrashItem.id.in_(ids[start : start + CHUNK]))
            .order_by(TrashItem.id)
            .options(defer(TrashItem.payload))
            .with_for_update()
        )
        for item in items.all():
            await trash.rewrite_entry(db, item, _drop_results)
            done += 1
    return done
