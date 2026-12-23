"""Trash (issue #125): every teacher delete first copies exactly the rows it removes, and a restore puts back only what is missing, never overwriting. Design and rules: docs/dev/trash.md."""
from __future__ import annotations

import json
import logging
import uuid
import zlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import (
    ColumnElement,
    Table,
    UniqueConstraint,
    and_,
    delete,
    insert,
    literal,
    or_,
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
from app.services.capabilities import server_results_writable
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

# Grading results: they come back only where the account's results live on the server, else they stay in the trash.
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

# A course's sealed details are pupil data, gated like `PATCH /courses`.
COURSE_DETAIL_COLUMNS = ("details_ciphertext", "details_iv", "details_key_id")
_RESULTS_IN_BROWSER = "results_in_browser"

# Rows that tie an exercise to an exam.
_LINK_TABLES = ("exam_exercises", "exercise_scores")

logger = logging.getLogger(__name__)

# A decoded payload: {"rows": {table: [row]}, "fills": [...], "meta": {...}}.
Doc = dict[str, Any]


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
        # Always written, also empty: only an older entry lacks it.
        snap.meta["shared_exercises"] = await _shared_exercises(db, self.teacher, snap)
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


async def _shared_exercises(db: AsyncSession, teacher: Teacher, snap: Snapshot) -> list[str]:
    """Exercises the copied links and scores name that are not the teacher's own (linked before issue #65): a restore may link exactly these again."""
    used = {r["exercise_id"] for name in _LINK_TABLES for r in snap.rows.get(name, [])}
    if not used:
        return []
    own = set(await db.scalars(select(Exercise.id).where(Exercise.id.in_(used), Exercise.teacher_id == teacher.id)))
    return sorted(str(exercise_id) for exercise_id in used - own)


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


# Where an entry of a kind names the row it holds, for kinds whose ids the client may choose.
_ENTRY_ID: dict[str, ColumnElement[Any]] = {
    "exam": TrashItem.exam_id.expression,
    "exercise": TrashItem.label["exercise_id"].as_string(),
    "course": TrashItem.label["course_id"].as_string(),
    "criterion_sheet": TrashItem.label["sheet_id"].as_string(),
}


async def id_reserved(db: AsyncSession, teacher: Teacher, kind: str, row_id: uuid.UUID) -> bool:
    """Whether a trash entry outside *teacher*'s own keeps this id for its restore; a create then answers its usual 409."""
    value = row_id if kind == "exam" else str(row_id)
    return (
        await db.scalar(
            select(TrashItem.id)
            .where(TrashItem.kind == kind, TrashItem.teacher_id != teacher.id, _ENTRY_ID[kind] == value)
            .limit(1)
        )
        is not None
    )


async def group_items(db: AsyncSession, teacher: Teacher, group_id: uuid.UUID) -> list[TrashItem]:
    """The teacher's entries of one group; a foreign or missing group is the same 404."""
    rows = list(
        await db.scalars(
            select(TrashItem)
            .where(TrashItem.teacher_id == teacher.id, TrashItem.group_id == group_id)
            # A restore and an erasure of the same rows never overlap; every lock is taken in id order.
            .order_by(TrashItem.id)
            .with_for_update()
        )
    )
    if not rows:
        raise _not_found()
    return sorted(rows, key=lambda item: item.deleted_at)


@dataclass
class RestoreReport:
    restored: dict[str, int] = field(default_factory=dict)
    skipped: list[dict[str, str | None]] = field(default_factory=list)

    def ok(self, table: str) -> None:
        self.restored[table] = self.restored.get(table, 0) + 1

    def skip(self, table: str, ref: str | None, reason: str) -> None:
        self.skipped.append({"table": table, "id": ref, "reason": reason})


def _by_pk(table: Table, row: dict[str, Any]) -> ColumnElement[bool]:
    return and_(*(table.c[name] == value for name, value in pk_of(table, row).items()))


async def _exists(db: AsyncSession, table: Table, values: dict[str, Any]) -> bool:
    where = [table.c[name] == value for name, value in values.items()]
    return await db.scalar(select(literal(1)).select_from(table).where(*where).limit(1)) is not None


# Whose a live row is: the columns naming its account, or the parent it belongs to. Every table a restore writes to or links to is listed.
_OWNED_BY: dict[str, tuple[str, ...]] = {
    **dict.fromkeys(
        (
            "courses",
            "exams",
            "exercises",
            "exercise_groups",
            "teacher_logos",
            "roster_students",
            "course_enrolments",
            "grade_items",
            "grade_entries",
            "participation_notes",
            "criterion_sheets",
        ),
        ("teacher_id",),
    ),
    # Both sides of a proposal may restore it.
    "exam_contributions": ("owner_id", "contributor_id"),
    "exercise_contributions": ("owner_id", "contributor_id"),
}
_OWNED_THROUGH: dict[str, tuple[str, str]] = {
    **dict.fromkeys(
        (
            "exercises",
            "exam_versions",
            "exam_mc_groups",
            "exam_exercises",
            "exam_logos",
            "omr_template_pins",
            "student_identities",
            "scan_submissions",
            "grading_reviews",
        ),
        ("exam_id", "exams"),
    ),
    "exercise_scores": ("submission_id", "scan_submissions"),
    "exercise_resources": ("exercise_id", "exercises"),
    "exercise_contribution_resources": ("contribution_id", "exercise_contributions"),
}
# Nullable links a row never comes back without while their target still waits in the trash.
_KEPT_LINKS = frozenset(
    {("exam_contributions", "source_exam_id"), ("exercise_contributions", "exam_contribution_id")}
)


def _linked_exams(table: Table, meta: dict[str, Any]) -> dict[str, str]:
    """For an exam link or score: the exams (id to owner) the capture noted as using the deleted exercise (`snapshot_exercise`)."""
    return meta.get("linked_exams", {}) if table.name in _LINK_TABLES else {}


async def _is_own(
    db: AsyncSession,
    teacher: Teacher,
    table: Table,
    where: ColumnElement[bool],
    linked: dict[str, str] | None = None,
) -> bool | None:
    """Whether the live row *where* names belongs to *teacher*, or to an exam in *linked* that still has the noted owner; None when there is no such row."""
    if table.name == "teachers":
        found = await db.scalar(select(literal(1)).select_from(table).where(where).limit(1))
        return None if found is None else True
    direct = _OWNED_BY.get(table.name, ())
    through = _OWNED_THROUGH.get(table.name)
    names = [*direct, *(through[:1] if through else ())]
    row = (await db.execute(select(*(table.c[n] for n in names)).where(where).limit(1))).first()
    if row is None:
        return None
    owners = {value for value in row[: len(direct)] if value is not None}
    if owners:
        if teacher.id in owners or not linked or table.name != "exams":
            return teacher.id in owners
        found = (await db.execute(select(table.c.id).where(where))).scalar_one()
        return linked.get(str(found)) in {str(owner) for owner in owners}
    if through is None or row[-1] is None:
        return False
    parent = table_of(through[1])
    return bool(await _is_own(db, teacher, parent, parent.c.id == row[-1], linked))


@dataclass
class _RestoreRun:
    """One restore: whom for, what it reports, and the rows that stay in the trash."""

    db: AsyncSession
    teacher: Teacher
    report: RestoreReport = field(default_factory=RestoreReport)
    versions: dict[uuid.UUID, int | None] = field(default_factory=dict)
    waiting: set[tuple[str, str]] = field(default_factory=set)


@dataclass
class _Parent:
    """One link of a row to restore; *own* is None when its target is gone, *held* when the target itself stays in the trash."""

    columns: list[str]
    required: bool
    own: bool | None
    held: bool

    @property
    def missing(self) -> bool:
        return self.required and not self.own


def _links_again(meta: dict[str, Any], exercise_id: Any) -> bool:
    """Whether an exam link or score may name this exercise although it is not the teacher's own; an entry from before the note existed accepts it, its exam is checked like every parent."""
    shared = meta.get("shared_exercises")
    return shared is None or str(exercise_id) in shared


async def _parents_of(
    run: _RestoreRun, table: Table, row: dict[str, Any], meta: dict[str, Any]
) -> list[_Parent]:
    parents: list[_Parent] = []
    for fk in table.foreign_key_constraints:
        names = [el.parent.name for el in fk.elements]
        if any(row.get(name) is None for name in names):
            continue
        target = fk.referred_table
        values = {el.column.name: row[el.parent.name] for el in fk.elements}
        own = await _is_own(run.db, run.teacher, target, _by_pk(target, values), _linked_exams(table, meta))
        held = not own and (target.name, row_ref(target, values)) in run.waiting
        if own is False and not held and target.name == "exercises" and table.name in _LINK_TABLES:
            own = _links_again(meta, row[names[0]])
        kept = held and (table.name, names[0]) in _KEPT_LINKS
        parents.append(_Parent(names, kept or not all(table.c[n].nullable for n in names), own, held))
    return parents


def _wait(run: _RestoreRun, table: Table, row: dict[str, Any], reason: str, parents: Sequence[_Parent] = ()) -> bool:
    """The row stays in the trash; one whose parent stays there too is covered by the parent's line in the report."""
    if not any(p.missing and p.held for p in parents):
        run.report.skip(table.name, row_ref(table, row), reason)
    return True


def _detach(run: _RestoreRun, table: Table, row: dict[str, Any], parents: list[_Parent]) -> None:
    """Clear and report the nullable links whose target is gone or not the teacher's own."""
    for parent in parents:
        if parent.own:
            continue
        for name in parent.columns:
            row[name] = None
        run.report.skip(table.name, row_ref(table, row), "detached")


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


async def _pseudonym_changed(run: _RestoreRun, table: Table, row: dict[str, Any], meta: dict[str, Any]) -> bool:
    """The exam's pseudonyms were renamed since the capture, so this row would match nobody."""
    if table.name not in ("student_identities", "scan_submissions"):
        return False
    exam_id = row["exam_id"]
    captured = meta.get("pseudonym_versions", {}).get(str(exam_id))
    if exam_id not in run.versions:
        run.versions[exam_id] = await run.db.scalar(select(Exam.pseudonym_version).where(Exam.id == exam_id))
    live = run.versions[exam_id]
    return captured is not None and live is not None and live != captured


async def _settle_current(run: _RestoreRun, table: Table, row: dict[str, Any], meta: dict[str, Any]) -> None:
    """Undo exactly the promotion this delete made; behind any other current version the row comes back as an older one."""
    rival = await _current_rival(run.db, row)
    if rival is None:
        return
    if meta.get("promoted") == str(rival.id):
        rival.is_current = False
        await run.db.flush()
        return
    row["is_current"] = False
    run.report.skip(table.name, row_ref(table, row), "older_version")


async def _restore_row(run: _RestoreRun, table: Table, row: dict[str, Any], meta: dict[str, Any]) -> bool:
    """Insert the row unless something stands in the way; True when it stays in the trash."""
    # Whose the parents and the id are comes first: a row that has to wait must not be skipped for good below.
    parents = await _parents_of(run, table, row, meta)
    if any(p.missing and (p.held or p.own is False) for p in parents):
        return _wait(run, table, row, "parent_missing", parents)
    if await _is_own(run.db, run.teacher, table, _by_pk(table, row), _linked_exams(table, meta)) is False:
        return _wait(run, table, row, "waiting")
    if await _pseudonym_changed(run, table, row, meta):
        run.report.skip(table.name, row_ref(table, row), "pseudonym_changed")
        return False
    if await _taken(run.db, table, row):
        run.report.skip(table.name, row_ref(table, row), "already_exists")
        return False
    if any(p.missing for p in parents):
        return _wait(run, table, row, "parent_missing")
    _detach(run, table, row, parents)
    if table.name == "exercises":
        await _settle_current(run, table, row, meta)
    await run.db.execute(insert(table).values(**row))
    run.report.ok(table.name)
    return False


async def _insert_fill(run: _RestoreRun, table: Table, row: dict[str, Any]) -> bool:
    """A cleared row that is gone meanwhile comes back whole; True when it stays in the trash."""
    parents = await _parents_of(run, table, row, {})
    if any(p.missing for p in parents):
        return _wait(run, table, row, "parent_missing", parents)
    _detach(run, table, row, parents)
    await run.db.execute(insert(table).values(**row))
    run.report.ok(table.name)
    return False


async def _apply_fill(run: _RestoreRun, fill: dict[str, Any]) -> bool:
    """Refill what the delete cleared in place while it is still empty; True when it stays in the trash."""
    table = table_of(fill["table"])
    row = decode_row(table, fill["row"])
    own = await _is_own(run.db, run.teacher, table, _by_pk(table, row))
    if own is None:
        return await _insert_fill(run, table, row) if fill.get("insert") else _wait(run, table, row, "gone")
    if own is False:
        return _wait(run, table, row, "waiting")
    links = await _parents_of(run, table, {c: row[c] for c in fill["cols"]}, {})
    if any(link.held for link in links):
        return True
    if not all(link.own for link in links):
        return _wait(run, table, row, "parent_missing")
    equal = decode_row(table, fill.get("equal") or {})
    where = [_by_pk(table, row)]
    where += [table.c[c].is_(None) for c in fill["null"]]
    where += [table.c[k] == v for k, v in equal.items()]
    result = await run.db.execute(
        update(table).where(*where).values(**{c: row[c] for c in fill["cols"]})
    )
    if rowcount(result):
        run.report.ok(table.name)
    else:
        run.report.skip(table.name, row_ref(table, row), "changed_since")
    return False


def _store_doc(item: TrashItem, doc: dict[str, Any]) -> set[str]:
    """Write a kept entry's rows and fills back with fitting counts and scan refs; returns the scan refs it lets go."""
    rows: dict[str, list[dict[str, Any]]] = doc["rows"]
    item.payload = zlib.compress(json.dumps(doc, separators=(",", ":")).encode())
    counts = {name: len(kept) for name, kept in rows.items()}
    for fill in doc["fills"]:
        counts[fill["table"]] = counts.get(fill["table"], 0) + 1
    item.label = {**(item.label or {}), "counts": counts}
    before = set(item.blob_refs or [])
    item.blob_refs = sorted({r["scan_path"] for r in rows.get("scan_submissions", []) if r.get("scan_path")})
    return before - set(item.blob_refs)


def _keep_waiting(item: TrashItem, doc: dict[str, Any], left: dict[str, Any]) -> set[str]:
    """Shrink a kept entry to its waiting rows, so a later erase or restore never touches what is live again; returns the scan refs it lets go."""
    return _store_doc(item, {"rows": left["rows"], "fills": left["fills"], "meta": doc.get("meta", {})})


def _keep_results(run: _RestoreRun, doc: dict[str, Any]) -> dict[str, Any]:
    """Takes the result rows, fills and course details out of *doc* and reports them; returns them as what stays in the trash, so everything else of the group still comes back."""
    left: dict[str, Any] = {"rows": {}, "fills": []}
    rows: dict[str, list[dict[str, Any]]] = doc.get("rows", {})
    for name in [n for n in rows if n in RESULT_TABLES and rows[n]]:
        table = table_of(name)
        left["rows"][name] = rows.pop(name)
        for raw in left["rows"][name]:
            row = decode_row(table, raw)
            run.waiting.add((name, row_ref(table, row)))
            run.report.skip(name, row_ref(table, row), _RESULTS_IN_BROWSER)
    for raw in [c for c in rows.get("courses", []) if c.get("details_ciphertext") is not None]:
        left["fills"].append(
            {
                "table": "courses",
                "row": {"id": raw["id"], **{c: raw.get(c) for c in COURSE_DETAIL_COLUMNS}},
                "cols": list(COURSE_DETAIL_COLUMNS),
                "null": ["details_ciphertext"],
                "equal": {},
                "insert": False,
            }
        )
        raw.update(dict.fromkeys(COURSE_DETAIL_COLUMNS))
    fills = doc.get("fills", [])
    left["fills"] += [f for f in fills if f["table"] in RESULT_TABLES or f["cols"] == list(COURSE_DETAIL_COLUMNS)]
    doc["fills"] = [f for f in fills if f not in left["fills"]]
    for fill in left["fills"]:
        table = table_of(fill["table"])
        run.report.skip(table.name, row_ref(table, decode_row(table, fill["row"])), _RESULTS_IN_BROWSER)
    return left


async def restore(
    db: AsyncSession, request: Request, teacher: Teacher, group_id: uuid.UUID
) -> RestoreReport:
    """Put back the group's rows that are missing, parents first and only among the teacher's own rows (results only where the account keeps them on the server); never update a live row except to undo the delete's own in-place clear or version promotion."""
    items = await group_items(db, teacher, group_id)
    docs = [(decode_doc(item.payload)) for item in items]
    run = _RestoreRun(db, teacher)
    # Per entry, only what still waits: the rest is back or never can be.
    waiting: dict[int, dict[str, Any]] = {}
    if not server_results_writable(teacher):
        for index, doc in enumerate(docs):
            kept = _keep_results(run, doc)
            if kept["rows"] or kept["fills"]:
                waiting[index] = kept
    for name in TABLE_ORDER:
        table = table_of(name)
        for index, doc in enumerate(docs):
            for raw in doc.get("rows", {}).get(name, []):
                row = decode_row(table, raw)
                waits = await _restore_row(run, table, row, doc.get("meta", {}))
                _warn_missing_scan(name, row)
                if waits:
                    run.waiting.add((name, row_ref(table, row)))
                    left = waiting.setdefault(index, {"rows": {}, "fills": []})
                    left["rows"].setdefault(name, []).append(raw)
    for index, doc in enumerate(docs):
        for fill in doc.get("fills", []):
            if await _apply_fill(run, fill):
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
    return run.report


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


async def captured_rows(db: AsyncSession, items: Sequence[TrashItem], name: str) -> list[dict[str, Any]]:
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
    rows = await captured_rows(db, items, "exam_contributions")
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
    parts = await captured_rows(db, items, "exercise_contributions")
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
        exams = [i for i in items if i.kind == "exam" and i.exam_id is not None]
        # A teacher's exam that is live again (a kept entry after a partial restore) keeps its statistics.
        found = await db.execute(select(Exam.id, Exam.teacher_id).where(Exam.id.in_({i.exam_id for i in exams})))
        live = {(exam_id, owner) for exam_id, owner in found}
        exams = [i for i in exams if (i.exam_id, i.teacher_id) not in live]
        for owner in {i.teacher_id for i in exams}:
            gone = {i.exam_id for i in exams if i.teacher_id == owner and i.exam_id is not None}
            await exam_statistics.forget_exams(db, gone, owner)
        if keep_proposals:
            await _keep_proposal_records(db, exams)
    id_list = list(ids)
    for start in range(0, len(id_list), CHUNK):
        await db.execute(delete(TrashItem).where(TrashItem.id.in_(id_list[start : start + CHUNK])))


async def _entries_for_erasure(db: AsyncSession, teacher: Teacher, exam_id: uuid.UUID) -> list[TrashItem]:
    """The teacher's entries of one exam plus every deleted exercise that took scores along (they name no exam), locked against a concurrent restore; payloads load on demand."""
    took_scores = and_(
        TrashItem.kind == "exercise", TrashItem.label["counts"]["exercise_scores"].as_integer() > 0
    )
    return list(
        await db.scalars(
            select(TrashItem)
            .where(or_(and_(TrashItem.teacher_id == teacher.id, TrashItem.exam_id == exam_id), took_scores))
            .order_by(TrashItem.id)
            .options(defer(TrashItem.payload))
            .with_for_update()
        )
    )


# Entries that hold more than one student's results: an erasure takes the student out and keeps the rest.
_SHARED_RESULT_KINDS = ("exam", "exercise")


def _strip_results(doc: Doc, submissions: set[str], pseudonym: str | None, exercise_id: str | None = None) -> bool:
    """Take these submissions' results (with *exercise_id* only that exercise's scores) and this student's identity out of an entry."""
    rows: dict[str, list[dict[str, Any]]] = doc["rows"]

    def gone(table: str, row: dict[str, Any]) -> bool:
        if table == "exercise_scores":
            return row["submission_id"] in submissions and exercise_id in (None, row["exercise_id"])
        if exercise_id is not None:
            return False
        if table == "grading_reviews":
            return row["submission_id"] in submissions
        if table == "scan_submissions":
            return row["id"] in submissions
        return table == "student_identities" and row["pseudonym_hmac"] == pseudonym

    changed = False
    for table in ("student_identities", "scan_submissions", "exercise_scores", "grading_reviews"):
        kept = [row for row in rows.get(table, []) if not gone(table, row)]
        if len(kept) != len(rows.get(table, [])):
            rows[table] = kept
            changed = True
    fills = [f for f in doc["fills"] if not gone(f["table"], f["row"])]
    changed = changed or len(fills) != len(doc["fills"])
    doc["fills"] = fills
    return changed


async def _submissions_of(
    db: AsyncSession, items: Sequence[TrashItem], exam_id: uuid.UUID, pseudonym_hmac: str
) -> set[str]:
    """Ids of every paper of one student: the live ones and those the entries still know."""
    live = await db.scalars(
        select(ScanSubmission.id).where(
            ScanSubmission.exam_id == exam_id, ScanSubmission.pseudonym_hmac == pseudonym_hmac
        )
    )
    found = {str(sub_id) for sub_id in live}
    for item in items:
        label = item.label or {}
        if label.get("pseudonym_hmac") == pseudonym_hmac and label.get("submission_id"):
            found.add(label["submission_id"])
        if item.exam_id == exam_id and (label.get("counts") or {}).get("scan_submissions"):
            rows = await captured_rows(db, [item], "scan_submissions")
            found |= {str(row["id"]) for row in rows if row.get("pseudonym_hmac") == pseudonym_hmac}
    return found


async def purge_student(
    db: AsyncSession, teacher: Teacher, exam_id: uuid.UUID, pseudonym_hmac: str
) -> None:
    """GDPR erasure: erase the teacher's trash entries about this one student of this exam, and take the student out of entries that hold others too. Call before reading the live rows: it waits for a running restore."""
    items = await _entries_for_erasure(db, teacher, exam_id)
    submissions = await _submissions_of(db, items, exam_id, pseudonym_hmac)
    whole = [
        item
        for item in items
        if item.kind not in _SHARED_RESULT_KINDS and (item.label or {}).get("pseudonym_hmac") == pseudonym_hmac
    ]
    for item in items:
        if item not in whole:
            await rewrite_entry(db, item, lambda doc: _strip_results(doc, submissions, pseudonym_hmac))
    await purge(db, whole)


# Kinds whose snapshot also holds other students' rows: erasure strips one student out and keeps the entry.
_SHARED_STUDENT_KINDS = ("course", "grade_item")
_STUDENT_ROW_TABLES = ("grade_entries", "participation_notes", "course_enrolments")
_ROSTER_KINDS = ("roster_student", "enrolment", "grade_entry", *_SHARED_STUDENT_KINDS)


async def rewrite_entry(db: AsyncSession, item: TrashItem, edit: Callable[[Doc], bool]) -> None:
    """Rewrite a kept trash entry; *edit* changes its document in place and says whether it did. One left without rows and fills is erased, and scan files nobody names any more go after the commit."""
    payload = await db.scalar(select(TrashItem.payload).where(TrashItem.id == item.id))
    if payload is None:
        return
    doc = decode_doc(payload)
    doc.setdefault("rows", {})
    doc.setdefault("fills", [])
    if not edit(doc):
        return
    await _release_blobs(db, _store_doc(item, doc), set())
    if not doc["fills"] and not any(doc["rows"].values()):
        await purge(db, [item])


async def _strip_student_rows(db: AsyncSession, item: TrashItem, student_id: str) -> None:
    """Remove one student's enrolment and grade rows from a kept trash entry; it stays restorable without them."""

    def edit(doc: Doc) -> bool:
        rows, changed = doc["rows"], False
        for table in _STUDENT_ROW_TABLES:
            kept = [r for r in rows.get(table, []) if str(r.get("student_id")) != student_id]
            if len(kept) != len(rows.get(table, [])):
                rows[table] = kept
                changed = True
        return changed

    await rewrite_entry(db, item, edit)


async def purge_roster_student(db: AsyncSession, teacher: Teacher, student_id: uuid.UUID) -> None:
    """GDPR erasure: erase the teacher's trash entries about this persistent student and strip their rows from course and grade-item entries (issues #374, #375)."""
    items = list(
        await db.scalars(
            select(TrashItem)
            .where(
                TrashItem.teacher_id == teacher.id,
                TrashItem.kind.in_(_ROSTER_KINDS),
            )
            .order_by(TrashItem.id)
            .options(defer(TrashItem.payload))
            .with_for_update()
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
    exercise = None if exercise_id is None else str(exercise_id)
    picked: list[TrashItem] = []
    for item in await _entries_for_erasure(db, teacher, exam_id):
        if item.kind in _SHARED_RESULT_KINDS:
            await rewrite_entry(db, item, lambda doc: _strip_results(doc, {sub}, None, exercise))
        elif (item.label or {}).get("submission_id") == sub and (
            exercise is None or await _holds_exercise(db, item, exercise)
        ):
            picked.append(item)
    await purge(db, picked)


async def purge_copies(db: AsyncSession, teacher: Teacher, kinds: Sequence[str], **label: uuid.UUID) -> None:
    """A permanent delete of one course, grade or sheet row: erase its earlier trash copies, found by the ids in their label."""
    items = await db.scalars(
        select(TrashItem)
        .where(
            TrashItem.teacher_id == teacher.id,
            TrashItem.kind.in_(kinds),
            *(TrashItem.label[name].as_string() == str(value) for name, value in label.items()),
        )
        .order_by(TrashItem.id)
        .options(defer(TrashItem.payload))
        .with_for_update()
    )
    await purge(db, list(items))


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
