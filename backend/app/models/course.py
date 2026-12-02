"""Courses and persistent students (issue #374, docs/dev/courses.md): the title is plain, everything about pupils is client-sealed and follows the results mode."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, ForeignKey, LargeBinary, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

_TEACHERS_FK = "teachers.id"


def _now() -> datetime:
    return datetime.now(UTC)


class Course(Base):
    """A teacher's course (class, year group). Only the title is plaintext; subject, school year, grade and notes are the sealed details, stored here only in `all-server` mode."""

    __tablename__ = "courses"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(_TEACHERS_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    details_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    details_iv: Mapped[bytes | None] = mapped_column(LargeBinary(12), nullable=True)
    # Which data-key generation sealed the details (like `encryption_salt` on student rows).
    details_key_id: Mapped[bytes | None] = mapped_column(LargeBinary(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"Course(id={self.id!r})"


class RosterStudent(Base):
    """A pupil across exams, courses and years; name, ids, e-mail and disadvantage compensation live only in the sealed payload."""

    __tablename__ = "roster_students"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(_TEACHERS_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    payload_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    payload_iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    key_id: Mapped[bytes] = mapped_column(LargeBinary(16), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"RosterStudent(id={self.id!r})"


class CourseEnrolment(Base):
    """A student's membership in a course; class number, join and leave dates are sealed."""

    __tablename__ = "course_enrolments"
    __table_args__ = (UniqueConstraint("course_id", "student_id", name="uq_course_enrolments_pair"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(_TEACHERS_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("roster_students.id", ondelete="CASCADE"), nullable=False, index=True
    )
    payload_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    payload_iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    key_id: Mapped[bytes] = mapped_column(LargeBinary(16), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"CourseEnrolment(id={self.id!r})"
