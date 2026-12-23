"""Courses and persistent students — /api/v1/courses and /api/v1/roster (issue #374, docs/dev/courses.md). Pupil data is sealed and follows the results mode: writes carry the `server_results` gate, reads and deletes never do."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select, update

from app.dependencies import DB, TeachingTeacher, agent_scope_refused, get_teaching_teacher
from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.exam import Exam
from app.schemas.binary import encode_b64
from app.schemas.courses import (
    CourseCreate,
    CourseResponse,
    CourseUpdate,
    EnrolmentIn,
    EnrolmentResponse,
    RosterStudentIn,
    RosterStudentResponse,
    SealedIn,
    SealedOut,
)
from app.services import audit as audit_svc
from app.services import (
    erasures,
    result_deliveries,
    result_shares,
    sealed_rows,
    team_signups,
    trash,
    trash_snapshots,
)
from app.services.capabilities import require_module, require_server_results_writable
from app.services.overview_flags import archived_since

router = APIRouter(tags=["courses"], dependencies=[Depends(get_teaching_teacher)])

_Permanent = Annotated[
    bool, Query(description="GDPR Art. 17 erasure: skip the trash.")
]


def _sealed_out(ct: bytes | None, iv: bytes | None, key_id: bytes | None) -> SealedOut | None:
    if ct is None or iv is None or key_id is None:
        return None
    return SealedOut(
        payload_ciphertext_b64=encode_b64(ct),
        payload_iv_b64=encode_b64(iv),
        key_id_b64=encode_b64(key_id),
    )


def _course_out(course: Course) -> CourseResponse:
    return CourseResponse(
        id=course.id,
        title=course.title,
        archived_at=course.archived_at,
        details=_sealed_out(course.details_ciphertext, course.details_iv, course.details_key_id),
        created_at=course.created_at,
        updated_at=course.updated_at,
    )


def _student_out(row: RosterStudent) -> RosterStudentResponse:
    return RosterStudentResponse(**sealed_rows.sealed_fields(row))


def _enrolment_out(row: CourseEnrolment) -> EnrolmentResponse:
    return EnrolmentResponse(
        **sealed_rows.sealed_fields(row), course_id=row.course_id, student_id=row.student_id
    )


def _set_details(course: Course, details: SealedIn | None) -> None:
    if details is None:
        course.details_ciphertext = course.details_iv = course.details_key_id = None
        return
    sealed = sealed_rows.decode_sealed(details)
    course.details_ciphertext, course.details_iv, course.details_key_id = sealed


# --- courses -----------------------------------------------------------------------------------


@router.get("/courses")
async def list_courses(db: DB, teacher: TeachingTeacher) -> list[CourseResponse]:
    """The teacher's courses, archived ones included."""
    rows = await db.scalars(
        select(Course).where(Course.teacher_id == teacher.id).order_by(Course.created_at)
    )
    return [_course_out(c) for c in rows]


@router.post("/courses", status_code=status.HTTP_201_CREATED)
async def create_course(
    body: CourseCreate, request: Request, db: DB, teacher: TeachingTeacher
) -> CourseResponse:
    """Create-only: a known id answers 409 (the client then uses PATCH)."""
    if body.details is not None:
        await require_server_results_writable(request, teacher)
        await erasures.require_seen(db, request, teacher)
    taken = ("A course with this id already exists.", "ERR_COURSE_EXISTS")
    if await trash.id_reserved(db, teacher, "course", body.id):
        raise sealed_rows.conflict(*taken)
    course = Course(
        id=body.id,
        teacher_id=teacher.id,
        title=body.title.strip(),
        archived_at=sealed_rows.now() if body.archived else None,
    )
    if body.details is not None:
        _set_details(course, body.details)
    db.add(course)
    await sealed_rows.flush_or_conflict(db, *taken)
    await db.refresh(course)
    return _course_out(course)


@router.patch("/courses/{course_id}")
async def update_course(
    course_id: uuid.UUID, body: CourseUpdate, request: Request, db: DB, teacher: TeachingTeacher
) -> CourseResponse:
    """Rename, archive or reseal; absent fields stay, `details: null` clears the sealed details; a stale `expected_updated_at` answers 412. An agent token only reseals the details, always with `expected_updated_at`."""
    if getattr(request.state, "agent_token", None) is not None and (
        body.title is not None
        or body.archived is not None
        or body.details is None
        or body.expected_updated_at is None
    ):
        raise agent_scope_refused(
            "An agent may only reseal a course's details, with expected_updated_at."
        )
    if body.details is not None:
        # Before the version check: a stale version must not hide the question.
        await erasures.require_seen(db, request, teacher)
    course = await sealed_rows.own_course(db, teacher, course_id)
    if body.expected_updated_at is not None:
        # Locked, so two writers that read the same version never both pass the check.
        await db.refresh(course, with_for_update=True)
        sealed_rows.require_unchanged(course.updated_at, body.expected_updated_at)
    if body.title is not None:
        course.title = body.title.strip()
    if body.archived is not None:
        course.archived_at = archived_since(course.archived_at, body.archived)
    if "details" in body.model_fields_set:
        if body.details is not None:
            await require_server_results_writable(request, teacher)
        _set_details(course, body.details)
    course.updated_at = sealed_rows.now()
    await db.flush()
    return _course_out(course)


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_course(
    course_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    """Delete a course with its enrolments; the students and the exams stay (exams lose the link)."""
    course = await sealed_rows.own_course(db, teacher, course_id)
    snap = await trash_snapshots.snapshot_course(db, course)
    if permanent:
        kinds = ("course", "enrolment", "grade_item", "grade_entry")
        await trash.purge_copies(db, teacher, kinds, course_id=course.id)
        await audit_svc.log(db, request, teacher, "DELETE", course.id)
    else:
        await trash_scope.capture(
            db, "course", snap, label={"course_id": str(course.id), "course_title": course.title}
        )
    # SQLite in tests ignores ON DELETE SET NULL; clear the links explicitly.
    await db.execute(update(Exam).where(Exam.course_id == course.id).values(course_id=None))
    # Sheet result links are never captured: a restored course must not revive them (issue #427).
    await result_shares.drop_courses(db, [course.id])
    await result_deliveries.drop_courses(db, [course.id])
    await team_signups.drop_courses(db, [course.id])
    await snap.delete(db)


# --- persistent students -----------------------------------------------------------------------


@router.get("/roster/students")
async def list_roster_students(db: DB, teacher: TeachingTeacher) -> list[RosterStudentResponse]:
    rows = await db.scalars(select(RosterStudent).where(RosterStudent.teacher_id == teacher.id))
    return [_student_out(r) for r in rows]


@router.put(
    "/roster/students/{student_id}",
    dependencies=[Depends(require_server_results_writable), Depends(require_module("courses"))],
)
async def put_roster_student(
    student_id: uuid.UUID, body: RosterStudentIn, request: Request, db: DB, teacher: TeachingTeacher
) -> RosterStudentResponse:
    """Upsert by the client-minted id; an id of another account answers 404."""
    await erasures.require_not_erased(db, request, teacher, erasures.roster_student(student_id))
    row = await sealed_rows.upsert_sealed(
        db,
        RosterStudent,
        student_id,
        teacher,
        body,
        {},
        ("Student", "ERR_ROSTER_STUDENT_NOT_FOUND"),
    )
    return _student_out(row)


@router.delete("/roster/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_roster_student(
    student_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    """Delete a persistent student with every enrolment; exam rows that copied them stay. A permanent delete also succeeds when only trash copies are left (results kept in the browser)."""
    if permanent:
        # First, so a restore still running finishes before the live rows are read.
        await trash.purge_roster_student(db, teacher, student_id)
        await erasures.begin(db, teacher)
        await erasures.record(
            db, request, teacher, erasures.roster_student(student_id), erasures.any_roster_student(teacher)
        )
        if await db.scalar(select(RosterStudent.id).where(RosterStudent.id == student_id)) is None:
            await audit_svc.log(db, request, teacher, "DELETE", student_id)
            return
    row = await sealed_rows.own_student(db, teacher, student_id)
    snap = await trash_snapshots.snapshot_roster_student(db, row.id)
    if permanent:
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        await trash_scope.capture(db, "roster_student", snap, label=sealed_rows.student_label(row))
    await snap.delete(db)


# --- enrolments --------------------------------------------------------------------------------


@router.get("/roster/enrolments")
async def list_enrolments(db: DB, teacher: TeachingTeacher) -> list[EnrolmentResponse]:
    rows = await db.scalars(
        select(CourseEnrolment).where(CourseEnrolment.teacher_id == teacher.id)
    )
    return [_enrolment_out(r) for r in rows]


@router.put(
    "/roster/enrolments/{enrolment_id}",
    dependencies=[Depends(require_server_results_writable), Depends(require_module("courses"))],
)
async def put_enrolment(
    enrolment_id: uuid.UUID, body: EnrolmentIn, db: DB, teacher: TeachingTeacher
) -> EnrolmentResponse:
    """Upsert by id; the course and the student must both be the teacher's, and never change on an existing row."""
    await sealed_rows.own_course(db, teacher, body.course_id)
    await sealed_rows.own_student(db, teacher, body.student_id)
    row = await sealed_rows.upsert_sealed(
        db,
        CourseEnrolment,
        enrolment_id,
        teacher,
        body,
        {"course_id": body.course_id, "student_id": body.student_id},
        ("Enrolment", "ERR_ENROLMENT_NOT_FOUND"),
        ("The student is already in this course.", "ERR_ENROLMENT_EXISTS"),
    )
    return _enrolment_out(row)


@router.delete("/roster/enrolments/{enrolment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_enrolment(
    enrolment_id: uuid.UUID,
    request: Request,
    trash_scope: trash.Trash,
    db: DB,
    teacher: TeachingTeacher,
    permanent: _Permanent = False,
) -> None:
    row = await db.scalar(
        select(CourseEnrolment).where(
            CourseEnrolment.id == enrolment_id, CourseEnrolment.teacher_id == teacher.id
        )
    )
    if row is None:
        raise sealed_rows.not_found("Enrolment", "ERR_ENROLMENT_NOT_FOUND")
    snap = await trash_snapshots.snapshot_enrolment(db, row.id)
    if permanent:
        await trash.purge_copies(db, teacher, ("enrolment",), course_id=row.course_id, student_id=row.student_id)
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        course = await db.get(Course, row.course_id)
        student = await db.get(RosterStudent, row.student_id)
        label = {**sealed_rows.student_label(student), "course_id": str(row.course_id)}
        if course is not None:
            label["course_title"] = course.title
        await trash_scope.capture(db, "enrolment", snap, label=label)
    await snap.delete(db)
