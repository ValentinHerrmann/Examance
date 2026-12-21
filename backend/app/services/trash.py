"""Trash (issue #125): every teacher delete first copies exactly the rows it removes, and a restore puts back only what is missing, never overwriting. Design and rules: docs/dev/trash.md."""
from __future__ import annotations

import json
import logging
import uuid
import zlib
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import (
    Table,
    UniqueConstraint,
    and_,
    delete,
    insert,
    literal,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.config import settings
from app.dependencies import get_teaching_teacher
from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.models.scan_submission import ScanSubmission
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem
from app.services import audit as audit_svc
from app.services import blob_store, exam_contributions, exam_statistics
from app.services.capabilities import require_server_results_writable
from app.services.tokens import rowcount
from app.services.trash_snapshots import (
    CHUNK,
    TABLE_ORDER,
    Snapshot,
    decode_doc,
    decode_row,
    pk_of,
    row_ref,
    table_of,
)

# Grading results: restoring them is a result write (server_results gate).
RESULT_TABLES = frozenset(
    {
        "student_identities",
        "scan_submissions",
        "exercise_scores",
        "grading_reviews",
        "roster_students",
        "course_enrolments",
        "grade_items",
        "grade_entries",
        "participation_notes",
    }
)

logger = logging.getLogger(__name__)


# --- capture -----------------------------------------------------------------------------------


@dataclass
class TrashScope:
    """The trash group of this request: one UI action may send several deletes under one `X-Trash-Group`."""

    request: Request
    teacher: Teacher
    group_id: uuid.UUID

    async def capture(
        self,
        db: AsyncSession,
        kind: str,
        snap: Snapshot,
        *,
        label: dict[str, Any] | None = None,
        exam_id: uuid.UUID | None = None,
    ) -> TrashItem | None:
        """Store *snap* in the trash, in the caller's transaction. Nothing is stored for an empty snapshot."""
        if snap.empty:
            return None
        now = datetime.now(UTC)
        item = TrashItem(
            id=uuid.uuid4(),
            teacher_id=self.teacher.id,
            group_id=self.group_id,
            kind=kind,
            exam_id=exam_id,
            label={**(label or {}), "counts": snap.counts()},
            payload=snap.encode(),
            blob_refs=snap.blob_refs(),
            deleted_at=now,
            purge_after=now + timedelta(days=settings.RETENTION_GRACE_DAYS),
        )
        db.add(item)
        await audit_svc.log(db, self.request, self.teacher, "TRASH_CAPTURED", item.id)
        return item


def _parse_group(raw: str | None) -> uuid.UUID:
    try:
        return uuid.UUID(raw) if raw else uuid.uuid4()
    except ValueError:
        return uuid.uuid4()


def trash_scope(
    request: Request,
    teacher: Teacher = Depends(get_teaching_teacher),
    x_trash_group: str | None = Header(default=None, include_in_schema=False),
) -> TrashScope:
    """Without a valid header every request is its own group."""
    return TrashScope(request=request, teacher=teacher, group_id=_parse_group(x_trash_group))


Trash = Annotated[TrashScope, Depends(trash_scope)]


# --- list, restore, purge ----------------------------------------------------------------------


def _not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, "Trash entry not found.", "ERR_TRASH_NOT_FOUND")


async def list_items(db: AsyncSession, teacher: Teacher) -> list[TrashItem]:
    now = datetime.now(UTC)
    rows = await db.scalars(
        select(TrashItem)
        .where(TrashItem.teacher_id == teacher.id, TrashItem.purge_after >= now)
        .order_by(TrashItem.deleted_at.desc())
    )
    return list(rows)


async def group_items(db: AsyncSession, teacher: Teacher, group_id: uuid.UUID) -> list[TrashItem]:
    """The teacher's entries of one group; a foreign or missing group is the same 404."""
    rows = list(
        await db.scalars(
            select(TrashItem)
            .where(TrashItem.teacher_id == teacher.id, TrashItem.group_id == group_id)
            .order_by(TrashItem.deleted_at)
        )
    )
    if not rows:
        raise _not_found()
    return rows


@dataclass
class RestoreReport:
    restored: dict[str, int] = field(default_factory=dict)
    skipped: list[dict[str, str | None]] = field(default_factory=list)

    def ok(self, table: str) -> None:
        self.restored[table] = self.restored.get(table, 0) + 1

    def skip(self, table: str, ref: str | None, reason: str) -> None:
        self.skipped.append({"table": table, "id": ref, "reason": reason})


async def _exists(db: AsyncSession, table: Table, values: dict[str, Any]) -> bool:
    where = [table.c[name] == value for name, value in values.items()]
    return await db.scalar(select(literal(1)).select_from(table).where(*where).limit(1)) is not None


async def _attach_parents(
    db: AsyncSession, table: Table, row: dict[str, Any], report: RestoreReport
) -> bool:
    """False when a required parent is gone; a nullable link to a gone parent is cleared and reported."""
    for fk in table.foreign_key_constraints:
        values = {el.parent.name: row.get(el.parent.name) for el in fk.elements}
        if any(v is None for v in values.values()):
            continue
        target = fk.referred_table
        where = and_(*(el.column == row[el.parent.name] for el in fk.elements))
        if await db.scalar(select(literal(1)).select_from(target).where(where).limit(1)) is not None:
            continue
        if all(table.c[name].nullable for name in values):
            for name in values:
                row[name] = None
            report.skip(table.name, row_ref(table, row), "detached")
            continue
        report.skip(table.name, row_ref(table, row), "parent_missing")
        return False
    return True


async def _taken(db: AsyncSession, table: Table, row: dict[str, Any]) -> bool:
    """The primary key or a unique key is already in use (re-created since, or never deleted)."""
    keys: list[list[str]] = [[c.name for c in table.primary_key.columns]]
    keys += [[c.name for c in con.columns] for con in table.constraints if isinstance(con, UniqueConstraint)]
    keys += [[c.name for c in idx.columns] for idx in table.indexes if idx.unique]
    for names in keys:
        values = {n: row.get(n) for n in names}
        if any(v is None for v in values.values()):
            continue
        if await _exists(db, table, values):
            return True
    return False


async def _current_rival(db: AsyncSession, row: dict[str, Any]) -> Exercise | None:
    """Another current row of the restored version's variant, read under the group lock."""
    group_id = row.get("exercise_group_id")
    if group_id is None or not row.get("is_current"):
        return None
    await db.execute(select(ExerciseGroup.id).where(ExerciseGroup.id == group_id).with_for_update())
    variant = row.get("variant_key")
    return await db.scalar(
        select(Exercise).where(
            Exercise.exercise_group_id == group_id,
            Exercise.variant_key.is_(None) if variant is None else Exercise.variant_key == variant,
            Exercise.is_current.is_(True),
            Exercise.id != row["id"],
        )
    )


async def _restore_row(
    db: AsyncSession,
    table: Table,
    row: dict[str, Any],
    meta: dict[str, Any],
    report: RestoreReport,
    versions: dict[uuid.UUID, int | None],
) -> None:
    ref = row_ref(table, row)
    if table.name in ("student_identities", "scan_submissions"):
        captured = meta.get("pseudonym_versions", {}).get(str(row["exam_id"]))
        if row["exam_id"] not in versions:
            versions[row["exam_id"]] = await db.scalar(
                select(Exam.pseudonym_version).where(Exam.id == row["exam_id"])
            )
        live = versions[row["exam_id"]]
        if captured is not None and live is not None and live != captured:
            report.skip(table.name, ref, "pseudonym_changed")
            return
    if await _taken(db, table, row):
        report.skip(table.name, ref, "already_exists")
        return
    if not await _attach_parents(db, table, row, report):
        return
    if table.name == "exercises":
        rival = await _current_rival(db, row)
        if rival is not None:
            if meta.get("promoted") == str(rival.id):
                # Undo exactly the promotion this delete made.
                rival.is_current = False
                await db.flush()
            else:
                row["is_current"] = False
                report.skip(table.name, ref, "older_version")
    await db.execute(insert(table).values(**row))
    report.ok(table.name)


async def _apply_fill(db: AsyncSession, fill: dict[str, Any], report: RestoreReport) -> None:
    table = table_of(fill["table"])
    row = decode_row(table, fill["row"])
    ref = row_ref(table, row)
    pk = pk_of(table, row)
    if not await _exists(db, table, pk):
        if not fill.get("insert"):
            report.skip(table.name, ref, "gone")
            return
        if not await _attach_parents(db, table, row, report):
            return
        await db.execute(insert(table).values(**row))
        report.ok(table.name)
        return
    equal = decode_row(table, fill.get("equal") or {})
    where = [table.c[k] == v for k, v in pk.items()]
    where += [table.c[c].is_(None) for c in fill["null"]]
    where += [table.c[k] == v for k, v in equal.items()]
    result = await db.execute(
        update(table).where(*where).values(**{c: row[c] for c in fill["cols"]})
    )
    if rowcount(result):
        report.ok(table.name)
    else:
        report.skip(table.name, ref, "changed_since")


# Skips a later restore of another group can still resolve.
_WAITS_FOR_PARENT = frozenset({"parent_missing", "gone"})


def _waits_for_parent(report: RestoreReport, seen: int) -> bool:
    return any(s["reason"] in _WAITS_FOR_PARENT for s in report.skipped[seen:])


def _keep_waiting(item: TrashItem, doc: dict[str, Any], left: dict[str, Any]) -> set[str]:
    """Shrink a kept entry to its waiting rows, so a later erase or restore never touches what is live again; returns the scan refs it lets go."""
    rows: dict[str, list[dict[str, Any]]] = left["rows"]
    fills: list[dict[str, Any]] = left["fills"]
    item.payload = zlib.compress(
        json.dumps({"rows": rows, "fills": fills, "meta": doc.get("meta", {})}, separators=(",", ":")).encode()
    )
    counts = {name: len(kept) for name, kept in rows.items()}
    for fill in fills:
        counts[fill["table"]] = counts.get(fill["table"], 0) + 1
    item.label = {**(item.label or {}), "counts": counts}
    before = set(item.blob_refs or [])
    item.blob_refs = sorted({r["scan_path"] for r in rows.get("scan_submissions", []) if r.get("scan_path")})
    return before - set(item.blob_refs)


def _restores_course_details(docs: list[dict[str, Any]]) -> bool:
    """True when a course row brings sealed details back (pupil data, gated like `PATCH /courses`)."""
    return any(
        course.get("details_ciphertext") is not None
        for doc in docs
        for course in doc.get("rows", {}).get("courses", [])
    )


async def restore(
    db: AsyncSession, request: Request, teacher: Teacher, group_id: uuid.UUID
) -> RestoreReport:
    """Put back the group's rows that are missing, parents first; never update a live row except to undo the delete's own in-place clear or version promotion."""
    items = await group_items(db, teacher, group_id)
    docs = [(decode_doc(item.payload)) for item in items]
    # Only tables that bring rows back: a stripped course keeps empty pupil lists and must stay restorable.
    tables = {name for doc in docs for name, rows in doc.get("rows", {}).items() if rows}
    tables |= {f["table"] for doc in docs for f in doc.get("fills", [])}
    if tables & RESULT_TABLES or _restores_course_details(docs):
        await require_server_results_writable(teacher)
    report = RestoreReport()
    versions: dict[uuid.UUID, int | None] = {}
    # Per entry, only what still waits for a parent: the rest is back or never can be.
    waiting: dict[int, dict[str, Any]] = {}
    for name in TABLE_ORDER:
        table = table_of(name)
        for index, doc in enumerate(docs):
            meta = doc.get("meta", {})
            for raw in doc.get("rows", {}).get(name, []):
                seen = len(report.skipped)
                row = decode_row(table, raw)
                await _restore_row(db, table, row, meta, report, versions)
                _warn_missing_scan(name, row)
                if _waits_for_parent(report, seen):
                    left = waiting.setdefault(index, {"rows": {}, "fills": []})
                    left["rows"].setdefault(name, []).append(raw)
    for index, doc in enumerate(docs):
        for fill in doc.get("fills", []):
            seen = len(report.skipped)
            await _apply_fill(db, fill, report)
            if _waits_for_parent(report, seen):
                waiting.setdefault(index, {"rows": {}, "fills": []})["fills"].append(fill)
    await db.flush()
    # An entry with rows still waiting for their parent stays until purge_after, holding only those rows (issue #475).
    released: set[str] = set()
    for index, left in waiting.items():
        released |= _keep_waiting(items[index], docs[index], left)
    erased = [item for index, item in enumerate(items) if index not in waiting]
    # Scans of rows that never come back (e.g. pseudonym_changed) go like an erased entry's, unless restored or kept elsewhere.
    released -= {ref for item in erased for ref in (item.blob_refs or [])}
    await _release_blobs(db, released, {item.id for item in erased})
    await purge(db, erased, restored=True)
    await audit_svc.log(db, request, teacher, "TRASH_RESTORED", group_id)
    return report


def _warn_missing_scan(table: str, row: dict[str, Any]) -> None:
    # A restored submission whose file is gone comes back without a readable scan: say so loudly, ids only.
    ref = row.get("scan_path") if table == "scan_submissions" else None
    if ref and blob_store.configured() and not blob_store.exists_sync(ref):
        logger.error("trash restore: submission %s points at missing scan file %s", row.get("id"), ref)


async def _still_referenced(db: AsyncSession, refs: set[str], leaving: set[uuid.UUID]) -> set[str]:
    live = set(await db.scalars(select(ScanSubmission.scan_path).where(ScanSubmission.scan_path.in_(refs))))
    others = await db.scalars(
        select(TrashItem.blob_refs).where(TrashItem.id.not_in(leaving)) if leaving else select(TrashItem.blob_refs)
    )
    kept = {ref for refs_of in others for ref in (refs_of or [])}
    return {r for r in refs if r in live or r in kept}


async def _release_blobs(db: AsyncSession, refs: set[str], leaving: set[uuid.UUID]) -> None:
    """Delete *refs* after the commit unless a live row or an entry outside *leaving* still points at them."""
    if not refs:
        return
    await db.flush()
    for ref in refs - await _still_referenced(db, refs, leaving):
        blob_store.delete_after_commit(db, ref)


async def _captured(db: AsyncSession, items: Sequence[TrashItem], name: str) -> list[dict[str, Any]]:
    """The rows of table *name* the entries captured; callers load entries with the payload deferred."""
    table = table_of(name)
    rows: list[dict[str, Any]] = []
    for item in items:
        payload = await db.scalar(select(TrashItem.payload).where(TrashItem.id == item.id))
        if payload is not None:
            rows += [decode_row(table, raw) for raw in decode_doc(payload).get("rows", {}).get(name, [])]
    return rows


async def _insert_missing(db: AsyncSession, name: str, rows: Sequence[dict[str, Any]]) -> list[uuid.UUID]:
    """Insert the *rows* whose id is not taken; returns their ids."""
    table = table_of(name)
    added: list[uuid.UUID] = []
    for row in rows:
        if not await _exists(db, table, {"id": row["id"]}):
            await db.execute(insert(table).values(**row))
            added.append(row["id"])
    return added


async def _keep_proposal_records(db: AsyncSession, items: Sequence[TrashItem]) -> None:
    """Proposals a trashed exam took along come back closed as rejected, with their parts, when it is erased for good, so their contributors keep the record (issue #475)."""
    rows = await _captured(db, items, "exam_contributions")
    if not rows:
        return
    people = {r[k] for r in rows for k in ("owner_id", "contributor_id")}
    alive = set(await db.scalars(select(Teacher.id).where(Teacher.id.in_(people))))
    kept = await _insert_missing(
        db,
        "exam_contributions",
        [{**r, "source_exam_id": None} for r in rows if {r["owner_id"], r["contributor_id"]} <= alive],
    )
    if not kept:
        return
    # Exam parts need no library group; one deleted meanwhile must not block the record.
    parts = await _captured(db, items, "exercise_contributions")
    await _insert_missing(
        db,
        "exercise_contributions",
        [{**p, "source_group_id": None} for p in parts if p["exam_contribution_id"] in kept],
    )
    await exam_contributions.close_pending(
        db, (ExamContribution.id.in_(kept),), "rejected", decision_note=exam_contributions.EXAM_ERASED_NOTE
    )


async def purge(db: AsyncSession, items: Sequence[TrashItem], *, restored: bool = False, keep_proposals: bool = True) -> None:
    """Erase entries now; their scan files go after the commit unless a live row or another entry still points at them. Exams erased for good (not *restored*) take their unkept statistics along; *keep_proposals* False when the owner goes too (account deletion)."""
    if not items:
        return
    ids = {item.id for item in items}
    await _release_blobs(db, {ref for item in items for ref in (item.blob_refs or [])}, ids)
    if not restored:
        gone = {i.exam_id for i in items if i.kind == "exam" and i.exam_id is not None}
        # An exam that is live again (a kept entry after a partial restore) keeps its statistics.
        if gone:
            gone -= set(await db.scalars(select(Exam.id).where(Exam.id.in_(gone))))
        await exam_statistics.forget_exams(db, gone)
        if keep_proposals:
            await _keep_proposal_records(db, [i for i in items if i.kind == "exam" and i.exam_id in gone])
    id_list = list(ids)
    for start in range(0, len(id_list), CHUNK):
        await db.execute(delete(TrashItem).where(TrashItem.id.in_(id_list[start : start + CHUNK])))


async def _purge_matching(
    db: AsyncSession, teacher: Teacher, exam_id: uuid.UUID, matches: Callable[[TrashItem], bool | Awaitable[bool]]
) -> None:
    """GDPR erasure inside one exam: erase the teacher's entries *matches* picks (whole-exam entries hold other students and stay); payloads load only on demand."""
    items = await db.scalars(
        select(TrashItem)
        .where(
            TrashItem.teacher_id == teacher.id,
            TrashItem.exam_id == exam_id,
            TrashItem.kind != "exam",
        )
        .options(defer(TrashItem.payload))
    )
    picked: list[TrashItem] = []
    for item in items:
        result = matches(item)
        if result if isinstance(result, bool) else await result:
            picked.append(item)
    await purge(db, picked)


async def purge_student(
    db: AsyncSession, teacher: Teacher, exam_id: uuid.UUID, pseudonym_hmac: str
) -> None:
    """GDPR erasure: erase the teacher's trash entries about this one student of this exam."""

    def matches(item: TrashItem) -> bool:
        return bool((item.label or {}).get("pseudonym_hmac") == pseudonym_hmac)

    await _purge_matching(db, teacher, exam_id, matches)


# Kinds whose snapshot also holds other students' rows: erasure strips one student out and keeps the entry.
_SHARED_STUDENT_KINDS = ("course", "grade_item")
_STUDENT_ROW_TABLES = ("grade_entries", "participation_notes", "course_enrolments")
_ROSTER_KINDS = ("roster_student", "enrolment", "grade_entry", *_SHARED_STUDENT_KINDS)


async def _rewrite_rows(db: AsyncSession, item: TrashItem, edit: Callable[[dict[str, list[dict[str, Any]]]], set[str]]) -> None:
    """Rewrite a kept trash entry's rows; *edit* changes them in place and names the tables it changed, whose counts are updated (fills keep theirs)."""
    payload = await db.scalar(select(TrashItem.payload).where(TrashItem.id == item.id))
    if payload is None:
        return
    doc = decode_doc(payload)
    rows: dict[str, list[dict[str, Any]]] = doc.setdefault("rows", {})
    changed = edit(rows)
    if not changed:
        return
    item.payload = zlib.compress(json.dumps(doc, separators=(",", ":")).encode())
    counts = dict((item.label or {}).get("counts") or {})
    for table in changed:
        counts[table] = len(rows.get(table, []))
    item.label = {**(item.label or {}), "counts": counts}


async def _strip_student_rows(db: AsyncSession, item: TrashItem, student_id: str) -> None:
    """Remove one student's enrolment and grade rows from a kept trash entry; it stays restorable without them."""

    def edit(rows: dict[str, list[dict[str, Any]]]) -> set[str]:
        changed: set[str] = set()
        for table in _STUDENT_ROW_TABLES:
            kept = [r for r in rows.get(table, []) if str(r.get("student_id")) != student_id]
            if len(kept) != len(rows.get(table, [])):
                rows[table] = kept
                changed.add(table)
        return changed

    await _rewrite_rows(db, item, edit)


# A trashed course keeps its title row; its sealed details, enrolments and gradebook are pupil data.
_COURSE_PUPIL_TABLES = ("course_enrolments", "grade_items", "grade_entries", "participation_notes")
_COURSE_DETAIL_COLUMNS = ("details_ciphertext", "details_iv", "details_key_id")


def _strip_course_pupil_data(rows: dict[str, list[dict[str, Any]]]) -> set[str]:
    changed = {table for table in _COURSE_PUPIL_TABLES if rows.get(table)}
    for table in changed:
        rows[table] = []
    for course in rows.get("courses", []):
        for column in _COURSE_DETAIL_COLUMNS:
            if course.get(column) is not None:
                course[column] = None
                changed.add("courses")
    return changed


async def purge_roster_student(db: AsyncSession, teacher: Teacher, student_id: uuid.UUID) -> None:
    """GDPR erasure: erase the teacher's trash entries about this persistent student and strip their rows from course and grade-item entries (issues #374, #375)."""
    items = list(
        await db.scalars(
            select(TrashItem)
            .where(
                TrashItem.teacher_id == teacher.id,
                TrashItem.kind.in_(_ROSTER_KINDS),
            )
            .options(defer(TrashItem.payload))
        )
    )
    sid = str(student_id)
    for item in items:
        if item.kind in _SHARED_STUDENT_KINDS:
            await _strip_student_rows(db, item, sid)
    await purge(
        db,
        [
            i
            for i in items
            if i.kind not in _SHARED_STUDENT_KINDS and (i.label or {}).get("student_id") == sid
        ],
    )


async def purge_roster_trash(db: AsyncSession, teacher: Teacher) -> None:
    """The server-student-data purge for the teacher's trash: entries of students, enrolments, grade items and grades go; a trashed course stays restorable as its title, like the live course (issue #375)."""
    items = list(
        await db.scalars(
            select(TrashItem)
            .where(
                TrashItem.teacher_id == teacher.id,
                TrashItem.kind.in_(_ROSTER_KINDS),
            )
            .options(defer(TrashItem.payload))
        )
    )
    for item in items:
        if item.kind == "course":
            await _rewrite_rows(db, item, _strip_course_pupil_data)
    await purge(db, [i for i in items if i.kind != "course"])


async def _holds_exercise(db: AsyncSession, item: TrashItem, exercise_id: str) -> bool:
    """Whether a `scores` entry holds this exercise; entries from before issue #294 carry no `exercise_id` label, so their rows tell."""
    if item.kind != "scores":
        return False
    labelled = (item.label or {}).get("exercise_id")
    if labelled is not None:
        return bool(labelled == exercise_id)
    payload = await db.scalar(select(TrashItem.payload).where(TrashItem.id == item.id))
    if payload is None:
        return False
    rows = decode_doc(payload).get("rows", {}).get("exercise_scores", [])
    return any(str(row.get("exercise_id")) == exercise_id for row in rows)


async def purge_submission(
    db: AsyncSession,
    teacher: Teacher,
    exam_id: uuid.UUID,
    submission_id: uuid.UUID,
    exercise_id: uuid.UUID | None = None,
) -> None:
    """GDPR erasure of one submission (or one exercise's scores of it): erase its earlier trash copies too."""
    sub = str(submission_id)

    async def matches(item: TrashItem) -> bool:
        if (item.label or {}).get("submission_id") != sub:
            return False
        return exercise_id is None or await _holds_exercise(db, item, str(exercise_id))

    await _purge_matching(db, teacher, exam_id, matches)


async def all_blob_refs(db: AsyncSession) -> set[str]:
    """Every scan file the trash still points at (the blob sweep keeps them)."""
    return {ref for refs in await db.scalars(select(TrashItem.blob_refs)) for ref in (refs or [])}


async def trashed_submission_versions(db: AsyncSession, exam_id: uuid.UUID) -> set[uuid.UUID | None]:
    """The version ids of this exam's submissions waiting in the trash (student and submission deletes); None for a paper without one."""
    payloads = await db.scalars(
        select(TrashItem.payload).where(TrashItem.exam_id == exam_id, TrashItem.kind.in_(("student", "submission")))
    )
    out: set[uuid.UUID | None] = set()
    for payload in payloads:
        for row in decode_doc(payload).get("rows", {}).get("scan_submissions", []):
            raw = row.get("version_id")
            out.add(uuid.UUID(raw) if raw else None)
    return out
