"""Trash snapshots (issue #125): the copied rows of one delete, their JSON encoding and the per-kind capture functions. Rules: docs/dev/trash.md."""
from __future__ import annotations

import json
import uuid
import zlib
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Date,
    DateTime,
    LargeBinary,
    Table,
    Uuid,
    delete,
    or_,
    select,
    tuple_,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import Base
from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.criterion_sheet import CriterionSheet
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.exercise_resource import ExerciseResource
from app.models.exercise_score import ExerciseScore
from app.models.gradebook import GradeEntry, GradeItem
from app.models.grading_review import GradingReview
from app.models.logo import ExamLogo, TeacherLogo
from app.models.omr_template_pin import OmrTemplatePin
from app.models.participation import ParticipationNote
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.schemas.binary import encode_b64, encode_b64_or_none, strict_b64decode

# Parents before children (exercises before their exam links): restore inserts in this order, delete runs it backwards.
TABLE_ORDER: tuple[str, ...] = (
    "courses",
    "exams",
    "exercises",
    "exercise_resources",
    "exam_versions",
    "exam_mc_groups",
    "exam_exercises",
    "exam_logos",
    "omr_template_pins",
    "student_identities",
    "scan_submissions",
    "exercise_scores",
    "grading_reviews",
    "teacher_logos",
    "exam_contributions",
    "exercise_contributions",
    "exercise_contribution_resources",
    "roster_students",
    "course_enrolments",
    "grade_items",
    "grade_entries",
    "participation_notes",
    "criterion_sheets",
)
CHUNK = 500


def table_of(name: str) -> Table:
    return Base.metadata.tables[name]


def _encode_value(value: Any) -> Any:
    if isinstance(value, bytes):
        return encode_b64(value)
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    return value


def encode_row(row: dict[str, Any]) -> dict[str, Any]:
    return {name: _encode_value(value) for name, value in row.items()}


def decode_row(table: Table, row: dict[str, Any]) -> dict[str, Any]:
    """Back to Python values by the column types, so a payload never needs type tags."""
    out = dict(row)
    for col in table.columns:
        value = out.get(col.name)
        if value is None:
            continue
        kind = col.type
        if isinstance(kind, LargeBinary):
            out[col.name] = strict_b64decode(value)
        elif isinstance(kind, DateTime):
            out[col.name] = datetime.fromisoformat(value)
        elif isinstance(kind, Date):
            out[col.name] = date.fromisoformat(value)
        elif isinstance(kind, Uuid):
            out[col.name] = uuid.UUID(value)
    return out


def pk_of(table: Table, row: dict[str, Any]) -> dict[str, Any]:
    return {col.name: row[col.name] for col in table.primary_key.columns}


def row_ref(table: Table, row: dict[str, Any]) -> str:
    return "/".join(str(v) for v in pk_of(table, row).values())


@dataclass
class Fill:
    """An in-place clear (grading, logo set to none, a closed proposal): restore refills *cols* only while the row still matches *null* and *equal*, and inserts the whole row when it is gone and *insert* allows."""

    table: str
    row: dict[str, Any]
    cols: list[str]
    null: list[str]
    equal: dict[str, Any] = field(default_factory=dict)
    insert: bool = False


@dataclass
class Snapshot:
    """What one delete removes: whole rows per table plus in-place fills."""

    rows: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    fills: list[Fill] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)

    async def add(self, db: AsyncSession, model: type[Base], *where: Any) -> list[dict[str, Any]]:
        """Copy the matching rows of *model*; Core select, so deferred columns are included."""
        table = table_of(model.__tablename__)
        result = await db.execute(select(table).where(*where))
        rows = [dict(r._mapping) for r in result]
        known = {row_ref(table, r) for r in self.rows.get(table.name, [])}
        fresh = [r for r in rows if row_ref(table, r) not in known]
        if fresh:
            self.rows.setdefault(table.name, []).extend(fresh)
        return rows

    def fill(self, model: type[Base], row: dict[str, Any], cols: Sequence[str], **kw: Any) -> None:
        if any(row.get(c) is not None for c in cols) or kw.get("insert"):
            self.fills.append(Fill(model.__tablename__, row, list(cols), **kw))

    @property
    def empty(self) -> bool:
        return not self.rows and not self.fills

    def counts(self) -> dict[str, int]:
        counts = {name: len(rows) for name, rows in self.rows.items()}
        for f in self.fills:
            counts[f.table] = counts.get(f.table, 0) + 1
        return counts

    def blob_refs(self) -> list[str]:
        subs = self.rows.get("scan_submissions", [])
        return sorted({r["scan_path"] for r in subs if r.get("scan_path")})

    def encode(self) -> bytes:
        doc = {
            "rows": {name: [encode_row(r) for r in rows] for name, rows in self.rows.items()},
            "fills": [
                {
                    "table": f.table,
                    "row": encode_row(f.row),
                    "cols": f.cols,
                    "null": f.null,
                    "equal": encode_row(f.equal),
                    "insert": f.insert,
                }
                for f in self.fills
            ],
            "meta": self.meta,
        }
        return zlib.compress(json.dumps(doc, separators=(",", ":")).encode())

    async def delete(self, db: AsyncSession) -> None:
        """Delete exactly the copied rows, children first (SQLite in tests enforces no cascades)."""
        await db.flush()
        for name in reversed(TABLE_ORDER):
            rows = self.rows.get(name)
            if not rows:
                continue
            table = table_of(name)
            pk_cols = list(table.primary_key.columns)
            for start in range(0, len(rows), CHUNK):
                chunk = rows[start : start + CHUNK]
                if len(pk_cols) == 1:
                    key = pk_cols[0]
                    where = key.in_([r[key.name] for r in chunk])
                else:
                    where = tuple_(*pk_cols).in_([tuple(r[c.name] for c in pk_cols) for r in chunk])
                await db.execute(delete(table).where(where))


def decode_doc(payload: bytes) -> dict[str, Any]:
    doc: dict[str, Any] = json.loads(zlib.decompress(payload))
    return doc


# --- snapshots per kind ----------------------------------------------------------------------


async def _scores_of(snap: Snapshot, db: AsyncSession, sub_ids: Iterable[uuid.UUID]) -> None:
    """The per-exercise scores and the grading review records, which follow their submissions."""
    ids = list(sub_ids)
    for start in range(0, len(ids), CHUNK):
        chunk = ids[start : start + CHUNK]
        await snap.add(db, ExerciseScore, ExerciseScore.submission_id.in_(chunk))
        await snap.add(db, GradingReview, GradingReview.submission_id.in_(chunk))


async def snapshot_exam(db: AsyncSession, exam: Exam) -> Snapshot:
    """The exam and everything its delete cascades to (links, MC groups, logo, OMR pins, proposals sent to it, results)."""
    await db.flush()
    snap = Snapshot(meta={"pseudonym_versions": {str(exam.id): exam.pseudonym_version}})
    await snap.add(db, Exam, Exam.id == exam.id)
    await snap.add(db, ExamVersion, ExamVersion.exam_id == exam.id)
    await snap.add(db, ExamMcGroup, ExamMcGroup.exam_id == exam.id)
    await snap.add(db, ExamExercise, ExamExercise.exam_id == exam.id)
    await snap.add(db, ExamLogo, ExamLogo.exam_id == exam.id)
    await snap.add(db, OmrTemplatePin, OmrTemplatePin.exam_id == exam.id)
    # Proposals sent to this exam (other teachers' work) cascade with it: keep them so a restore reopens them.
    proposals = select(ExamContribution.id).where(ExamContribution.source_exam_id == exam.id)
    parts = select(ExerciseContribution.id).where(ExerciseContribution.exam_contribution_id.in_(proposals))
    await snap.add(db, ExamContribution, ExamContribution.source_exam_id == exam.id)
    await snap.add(db, ExerciseContribution, ExerciseContribution.exam_contribution_id.in_(proposals))
    await snap.add(
        db, ExerciseContributionResource, ExerciseContributionResource.contribution_id.in_(parts)
    )
    await snap.add(db, StudentIdentity, StudentIdentity.exam_id == exam.id)
    subs = await snap.add(db, ScanSubmission, ScanSubmission.exam_id == exam.id)
    await _scores_of(snap, db, [s["id"] for s in subs])
    return snap


async def snapshot_student(db: AsyncSession, exam: Exam, pseudonym_hmac: str) -> Snapshot:
    """One student of an exam with all of their submissions and scores."""
    await db.flush()
    snap = Snapshot(meta={"pseudonym_versions": {str(exam.id): exam.pseudonym_version}})
    await snap.add(
        db,
        StudentIdentity,
        StudentIdentity.exam_id == exam.id,
        StudentIdentity.pseudonym_hmac == pseudonym_hmac,
    )
    subs = await snap.add(
        db,
        ScanSubmission,
        ScanSubmission.exam_id == exam.id,
        ScanSubmission.pseudonym_hmac == pseudonym_hmac,
    )
    await _scores_of(snap, db, [s["id"] for s in subs])
    return snap


async def snapshot_submission(db: AsyncSession, exam: Exam, sub_id: uuid.UUID) -> Snapshot:
    await db.flush()
    snap = Snapshot(meta={"pseudonym_versions": {str(exam.id): exam.pseudonym_version}})
    await snap.add(db, ScanSubmission, ScanSubmission.id == sub_id)
    await _scores_of(snap, db, [sub_id])
    return snap


async def snapshot_scores(
    db: AsyncSession, sub_id: uuid.UUID, exercise_id: uuid.UUID | None = None
) -> Snapshot:
    await db.flush()
    snap = Snapshot()
    where = [ExerciseScore.submission_id == sub_id]
    if exercise_id is not None:
        where.append(ExerciseScore.exercise_id == exercise_id)
    await snap.add(db, ExerciseScore, *where)
    return snap


_ANNOTATION = ["annotation_ciphertext", "annotation_iv", "annotation_agent_at"]


async def snapshot_grading(db: AsyncSession, sub_id: uuid.UUID, *, scores: bool = True) -> Snapshot:
    """The grading a clear blanks in place (annotations, total) and the per-exercise scores it deletes."""
    await db.flush()
    snap = Snapshot()
    row = (await db.execute(select(table_of("scan_submissions")).where(
        table_of("scan_submissions").c.id == sub_id
    ))).mappings().one_or_none()
    if row is not None:
        cols = [*_ANNOTATION, "total_score"] if scores else list(_ANNOTATION)
        keep = {c: row[c] for c in ("id", *cols)}
        snap.fill(ScanSubmission, keep, cols, null=cols)
    if scores:
        await _scores_of(snap, db, [sub_id])
    return snap


async def snapshot_exercise(
    db: AsyncSession, ex: Exercise, promoted: Exercise | None
) -> Snapshot:
    """One exercise version, its files, and the exam links and scores its delete cascades to."""
    await db.flush()
    # Exams of colleagues that link it (from before issue #65): the restore puts exactly their links and scores back.
    used_by = [
        select(ExamExercise.exam_id).where(ExamExercise.exercise_id == ex.id),
        select(ScanSubmission.exam_id)
        .join(ExerciseScore, ExerciseScore.submission_id == ScanSubmission.id)
        .where(ExerciseScore.exercise_id == ex.id),
    ]
    linked = await db.execute(
        select(Exam.id, Exam.teacher_id).where(
            or_(*(Exam.id.in_(q) for q in used_by)), Exam.teacher_id != ex.teacher_id
        )
    )
    snap = Snapshot(
        meta={
            "promoted": str(promoted.id) if promoted else None,
            "linked_exams": {str(exam_id): str(owner) for exam_id, owner in linked},
        }
    )
    await snap.add(db, Exercise, Exercise.id == ex.id)
    await snap.add(db, ExerciseResource, ExerciseResource.exercise_id == ex.id)
    await snap.add(db, ExamExercise, ExamExercise.exercise_id == ex.id)
    await snap.add(db, ExerciseScore, ExerciseScore.exercise_id == ex.id)
    return snap


async def snapshot_resource(db: AsyncSession, resource_id: uuid.UUID) -> Snapshot:
    await db.flush()
    snap = Snapshot()
    await snap.add(db, ExerciseResource, ExerciseResource.id == resource_id)
    return snap


_LOGO_COLS = ["mode", "mime_type", "byte_size", "content", "updated_at"]


async def snapshot_logo(db: AsyncSession, model: type[TeacherLogo] | type[ExamLogo], *where: Any) -> Snapshot:
    """A logo row about to be deleted or set to `none`: restore inserts it, or refills a row still at `none`."""
    await db.flush()
    snap = Snapshot()
    table = table_of(model.__tablename__)
    row = (await db.execute(select(table).where(*where))).mappings().one_or_none()
    if row is not None:
        snap.fill(model, dict(row), _LOGO_COLS, null=["content"], equal={"mode": "none"}, insert=True)
    return snap


async def snapshot_exam_links(
    db: AsyncSession,
    exam_id: uuid.UUID,
    *,
    kept_links: set[tuple[uuid.UUID, uuid.UUID]] | None,
    kept_groups: set[uuid.UUID] | None,
    kept_versions: set[uuid.UUID] | None = None,
) -> Snapshot:
    """The exercise links, MC groups and versions an exam edit drops (None: that set is not replaced); links are keyed (version_id, exercise_id)."""
    await db.flush()
    snap = Snapshot()
    if kept_versions is not None:
        await snap.add(db, ExamVersion, ExamVersion.exam_id == exam_id, ExamVersion.id.not_in(kept_versions))
    if kept_groups is not None:
        await snap.add(db, ExamMcGroup, ExamMcGroup.exam_id == exam_id, ExamMcGroup.id.not_in(kept_groups))
    if kept_links is not None:
        await snap.add(
            db,
            ExamExercise,
            ExamExercise.exam_id == exam_id,
            tuple_(ExamExercise.version_id, ExamExercise.exercise_id).not_in(list(kept_links)),
        )
    return snap


_CONTRIBUTION_COLS = ["latex_body", "correct_answers", "status", "decided_at", "decision_note"]


async def snapshot_contribution(db: AsyncSession, contribution_id: uuid.UUID, closed_as: str) -> Snapshot:
    """A pending proposal about to be rejected or withdrawn: restore reopens it while it is still closed and empty."""
    await db.flush()
    snap = Snapshot()
    table = table_of("exercise_contributions")
    row = (await db.execute(select(table).where(table.c.id == contribution_id))).mappings().one_or_none()
    if row is None or row["status"] != "pending":
        return snap
    keep = {c: row[c] for c in ("id", *_CONTRIBUTION_COLS)}
    snap.fill(ExerciseContribution, keep, _CONTRIBUTION_COLS, null=["latex_body"], equal={"status": closed_as})
    await snap.add(
        db,
        ExerciseContributionResource,
        ExerciseContributionResource.contribution_id == contribution_id,
    )
    return snap


_EXAM_CONTRIBUTION_COLS = ["header", "structure", "logo_content", "status", "decided_at", "decision_note"]


async def snapshot_exam_contribution(db: AsyncSession, contribution_id: uuid.UUID, closed_as: str) -> Snapshot:
    """A pending exam proposal about to be rejected or withdrawn, with its exercise parts: restore reopens them while they are still closed."""
    await db.flush()
    snap = Snapshot()
    table = table_of("exam_contributions")
    row = (await db.execute(select(table).where(table.c.id == contribution_id))).mappings().one_or_none()
    if row is None or row["status"] != "pending":
        return snap
    keep = {c: row[c] for c in ("id", *_EXAM_CONTRIBUTION_COLS)}
    snap.fill(ExamContribution, keep, _EXAM_CONTRIBUTION_COLS, null=["structure"], equal={"status": closed_as})
    parts = await db.scalars(
        select(ExerciseContribution.id).where(ExerciseContribution.exam_contribution_id == contribution_id)
    )
    for part_id in parts.all():
        part = await snapshot_contribution(db, part_id, closed_as)
        snap.fills.extend(part.fills)
        for name, rows in part.rows.items():
            snap.rows.setdefault(name, []).extend(rows)
    return snap


async def snapshot_course(db: AsyncSession, course: Course) -> Snapshot:
    """A course with its enrolments and gradebook; its exams keep their link back through a fill (the FK clears it)."""
    await db.flush()
    snap = Snapshot()
    await snap.add(db, Course, Course.id == course.id)
    await snap.add(db, CourseEnrolment, CourseEnrolment.course_id == course.id)
    items = select(GradeItem.id).where(GradeItem.course_id == course.id)
    await snap.add(db, GradeItem, GradeItem.course_id == course.id)
    await snap.add(db, GradeEntry, GradeEntry.item_id.in_(items))
    await snap.add(db, ParticipationNote, ParticipationNote.course_id == course.id)
    linked = await db.execute(select(Exam.id).where(Exam.course_id == course.id))
    for (exam_id,) in linked:
        snap.fill(Exam, {"id": exam_id, "course_id": course.id}, ["course_id"], null=["course_id"])
    return snap


async def snapshot_roster_student(db: AsyncSession, student_id: uuid.UUID) -> Snapshot:
    """A persistent student with every enrolment and grade."""
    await db.flush()
    snap = Snapshot()
    await snap.add(db, RosterStudent, RosterStudent.id == student_id)
    await snap.add(db, CourseEnrolment, CourseEnrolment.student_id == student_id)
    await snap.add(db, GradeEntry, GradeEntry.student_id == student_id)
    await snap.add(db, ParticipationNote, ParticipationNote.student_id == student_id)
    return snap


async def snapshot_enrolment(db: AsyncSession, enrolment_id: uuid.UUID) -> Snapshot:
    await db.flush()
    snap = Snapshot()
    await snap.add(db, CourseEnrolment, CourseEnrolment.id == enrolment_id)
    return snap


async def snapshot_grade_item(db: AsyncSession, item_id: uuid.UUID) -> Snapshot:
    """A grade item with every grade on it (issue #375)."""
    await db.flush()
    snap = Snapshot()
    await snap.add(db, GradeItem, GradeItem.id == item_id)
    await snap.add(db, GradeEntry, GradeEntry.item_id == item_id)
    return snap


async def snapshot_criterion_sheet(db: AsyncSession, sheet_id: uuid.UUID) -> Snapshot:
    """One criterion sheet of the library (issue #387); grade items keep their own sealed copy."""
    await db.flush()
    snap = Snapshot()
    await snap.add(db, CriterionSheet, CriterionSheet.id == sheet_id)
    return snap


async def snapshot_grade_entry(db: AsyncSession, entry_id: uuid.UUID) -> Snapshot:
    await db.flush()
    snap = Snapshot()
    await snap.add(db, GradeEntry, GradeEntry.id == entry_id)
    return snap


# --- labels ------------------------------------------------------------------------------------


async def result_label(db: AsyncSession, exam: Exam, pseudonym_hmac: str | None) -> dict[str, Any]:
    """Exam title plus the sealed identity, so the browser can show the student's name."""
    label: dict[str, Any] = {"exam_id": str(exam.id), "exam_title": exam.title}
    if pseudonym_hmac is None:
        return label
    label["pseudonym_hmac"] = pseudonym_hmac
    label["pseudonym_version"] = exam.pseudonym_version
    identity = await db.get(StudentIdentity, (pseudonym_hmac, exam.id))
    if identity is not None:
        label["pii_ciphertext_b64"] = encode_b64_or_none(identity.pii_ciphertext)
        label["iv_b64"] = encode_b64_or_none(identity.iv)
        label["encryption_salt_b64"] = encode_b64_or_none(identity.encryption_salt)
    return label


def exam_label(exam: Exam) -> dict[str, Any]:
    return {"exam_id": str(exam.id), "exam_title": exam.title}


def exercise_label(ex: Exercise) -> dict[str, Any]:
    return {"exercise_id": str(ex.id), "exercise_name": ex.name, "version": ex.version}
