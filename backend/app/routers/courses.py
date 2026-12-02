"""Courses and persistent students — /api/v1/courses and /api/v1/roster (issue #374, docs/dev/courses.md). Pupil data is sealed and follows the results mode: writes carry the `server_results` gate, reads and deletes never do."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.dependencies import DB, TeachingTeacher, get_teaching_teacher
from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.exam import Exam
from app.models.teacher import Teacher
from app.schemas.binary import GCM_IV_BYTES, decode_b64, encode_b64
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
from app.services import trash
from app.services.capabilities import require_server_results_writable
from app.services.exam_queries import find_own_course
from app.services.overview_flags import archived_since

router = APIRouter(tags=["courses"], dependencies=[Depends(get_teaching_teacher)])

_KEY_ID_BYTES = 16
_Permanent = Annotated[
    bool, Query(description="GDPR Art. 17 erasure: skip the trash.")
]


def _now() -> datetime:
    return datetime.now(UTC)


def _sealed(body: SealedIn) -> tuple[bytes, bytes, bytes]:
    return (
        decode_b64(body.payload_ciphertext_b64, "payload_ciphertext_b64"),
        decode_b64(body.payload_iv_b64, "payload_iv_b64", expected_len=GCM_IV_BYTES),
        decode_b64(body.key_id_b64, "key_id_b64", expected_len=_KEY_ID_BYTES),
    )


def _sealed_out(ct: bytes | None, iv: bytes | None, key_id: bytes | None) -> SealedOut | None:
    if ct is None or iv is None or key_id is None:
        return None
    return SealedOut(
        payload_ciphertext_b64=encode_b64(ct),
        payload_iv_b64=encode_b64(iv),
        key_id_b64=encode_b64(key_id),
    )


def _not_found(what: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found.", headers={"code": code}
    )


async def _own_course(db: DB, teacher: Teacher, course_id: uuid.UUID) -> Course:
    course = await find_own_course(db, teacher.id, course_id)
    if course is None:
        raise _not_found("Course", "ERR_COURSE_NOT_FOUND")
    return course


async def _own_student(db: DB, teacher: Teacher, student_id: uuid.UUID) -> RosterStudent:
    student = await db.scalar(
        select(RosterStudent).where(
            RosterStudent.id == student_id, RosterStudent.teacher_id == teacher.id
        )
    )
    if student is None:
        raise _not_found("Student", "ERR_ROSTER_STUDENT_NOT_FOUND")
    return student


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
    return RosterStudentResponse(
        id=row.id,
        updated_at=row.updated_at,
        payload_ciphertext_b64=encode_b64(row.payload_ciphertext),
        payload_iv_b64=encode_b64(row.payload_iv),
        key_id_b64=encode_b64(row.key_id),
    )


def _enrolment_out(row: CourseEnrolment) -> EnrolmentResponse:
    return EnrolmentResponse(
        id=row.id,
        course_id=row.course_id,
        student_id=row.student_id,
        updated_at=row.updated_at,
        payload_ciphertext_b64=encode_b64(row.payload_ciphertext),
        payload_iv_b64=encode_b64(row.payload_iv),
        key_id_b64=encode_b64(row.key_id),
    )


def _set_details(course: Course, details: SealedIn | None) -> None:
    if details is None:
        course.details_ciphertext = course.details_iv = course.details_key_id = None
        return
    course.details_ciphertext, course.details_iv, course.details_key_id = _sealed(details)


def _student_label(row: RosterStudent | None) -> dict[str, Any]:
    """The sealed student, so the browser can show the name in the trash."""
    if row is None:
        return {}
    return {
        "student_id": str(row.id),
        "payload_ciphertext_b64": encode_b64(row.payload_ciphertext),
        "payload_iv_b64": encode_b64(row.payload_iv),
    }


# --- courses -----------------------------------------------------------------------------------


@router.get("/courses")
async def list_courses(db: DB, teacher: TeachingTeacher) -> list[CourseResponse]:
    """The teacher's courses, archived ones included."""
    rows = await db.scalars(
        select(Course).where(Course.teacher_id == teacher.id).order_by(Course.created_at)
    )
    return [_course_out(c) for c in rows]


@router.post("/courses", status_code=status.HTTP_201_CREATED)
async def create_course(body: CourseCreate, db: DB, teacher: TeachingTeacher) -> CourseResponse:
    """Create-only: a known id answers 409 (the client then uses PATCH)."""
    if body.details is not None:
        await require_server_results_writable(teacher)
    course = Course(
        id=body.id,
        teacher_id=teacher.id,
        title=body.title.strip(),
        archived_at=_now() if body.archived else None,
    )
    if body.details is not None:
        _set_details(course, body.details)
    db.add(course)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course with this id already exists.",
            headers={"code": "ERR_COURSE_EXISTS"},
        ) from None
    await db.refresh(course)
    return _course_out(course)


@router.patch("/courses/{course_id}")
async def update_course(
    course_id: uuid.UUID, body: CourseUpdate, db: DB, teacher: TeachingTeacher
) -> CourseResponse:
    """Rename, archive or reseal; absent fields stay, `details: null` clears the sealed details."""
    course = await _own_course(db, teacher, course_id)
    if body.title is not None:
        course.title = body.title.strip()
    if body.archived is not None:
        course.archived_at = archived_since(course.archived_at, body.archived)
    if "details" in body.model_fields_set:
        if body.details is not None:
            await require_server_results_writable(teacher)
        _set_details(course, body.details)
    course.updated_at = _now()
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
    course = await _own_course(db, teacher, course_id)
    snap = await trash.snapshot_course(db, course)
    if permanent:
        await audit_svc.log(db, request, teacher, "DELETE", course.id)
    else:
        await trash_scope.capture(
            db, "course", snap, label={"course_id": str(course.id), "course_title": course.title}
        )
    # SQLite in tests ignores ON DELETE SET NULL; clear the links explicitly.
    await db.execute(update(Exam).where(Exam.course_id == course.id).values(course_id=None))
    await snap.delete(db)


# --- persistent students -----------------------------------------------------------------------


@router.get("/roster/students")
async def list_roster_students(db: DB, teacher: TeachingTeacher) -> list[RosterStudentResponse]:
    rows = await db.scalars(select(RosterStudent).where(RosterStudent.teacher_id == teacher.id))
    return [_student_out(r) for r in rows]


@router.put(
    "/roster/students/{student_id}",
    dependencies=[Depends(require_server_results_writable)],
)
async def put_roster_student(
    student_id: uuid.UUID, body: RosterStudentIn, db: DB, teacher: TeachingTeacher
) -> RosterStudentResponse:
    """Upsert by the client-minted id; an id of another account answers 404."""
    ct, iv, key_id = _sealed(body)
    row = await db.get(RosterStudent, student_id)
    if row is not None and row.teacher_id != teacher.id:
        raise _not_found("Student", "ERR_ROSTER_STUDENT_NOT_FOUND")
    if row is None:
        row = RosterStudent(id=student_id, teacher_id=teacher.id)
        db.add(row)
    row.payload_ciphertext, row.payload_iv, row.key_id = ct, iv, key_id
    row.updated_at = _now()
    await db.flush()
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
    """Delete a persistent student with every enrolment; exam rows that copied them stay."""
    row = await _own_student(db, teacher, student_id)
    snap = await trash.snapshot_roster_student(db, row.id)
    if permanent:
        await trash.purge_roster_student(db, teacher, row.id)
        await audit_svc.log(db, request, teacher, "DELETE", row.id)
    else:
        await trash_scope.capture(db, "roster_student", snap, label=_student_label(row))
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
    dependencies=[Depends(require_server_results_writable)],
)
async def put_enrolment(
    enrolment_id: uuid.UUID, body: EnrolmentIn, db: DB, teacher: TeachingTeacher
) -> EnrolmentResponse:
    """Upsert by id; the course and the student must both be the teacher's, and never change on an existing row."""
    await _own_course(db, teacher, body.course_id)
    await _own_student(db, teacher, body.student_id)
    ct, iv, key_id = _sealed(body)
    row = await db.get(CourseEnrolment, enrolment_id)
    if row is not None and (
        row.teacher_id != teacher.id
        or row.course_id != body.course_id
        or row.student_id != body.student_id
    ):
        raise _not_found("Enrolment", "ERR_ENROLMENT_NOT_FOUND")
    if row is None:
        row = CourseEnrolment(
            id=enrolment_id,
            teacher_id=teacher.id,
            course_id=body.course_id,
            student_id=body.student_id,
        )
        db.add(row)
    row.payload_ciphertext, row.payload_iv, row.key_id = ct, iv, key_id
    row.updated_at = _now()
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The student is already in this course.",
            headers={"code": "ERR_ENROLMENT_EXISTS"},
        ) from None
    return _enrolment_out(row)


@router.delete("/roster/enrolments/{enrolment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_enrolment(
    enrolment_id: uuid.UUID,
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
        raise _not_found("Enrolment", "ERR_ENROLMENT_NOT_FOUND")
    snap = await trash.snapshot_enrolment(db, row.id)
    if not permanent:
        course = await db.get(Course, row.course_id)
        student = await db.get(RosterStudent, row.student_id)
        label = {**_student_label(student), "course_id": str(row.course_id)}
        if course is not None:
            label["course_title"] = course.title
        await trash_scope.capture(db, "enrolment", snap, label=label)
    await snap.delete(db)
