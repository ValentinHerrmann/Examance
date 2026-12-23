"""Gradebook (issue #375, docs/dev/gradebook.md): grade items of a course and one grade per item and persistent student; everything but the ids is client-sealed and follows the results mode."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, ForeignKey, LargeBinary, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

_TEACHERS_FK = "teachers.id"


def _now() -> datetime:
    return datetime.now(UTC)


class GradeItem(Base):
    """Something graded in a course (oral grade, presentation, quiz, an exam's settings, a term override); title, type, category, date, scale and teams are sealed."""

    __tablename__ = "grade_items"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(_TEACHERS_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    payload_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    payload_iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    key_id: Mapped[bytes] = mapped_column(LargeBinary(16), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"GradeItem(id={self.id!r})"


class GradeEntry(Base):
    """One student's grade on one item; value and note are sealed."""

    __tablename__ = "grade_entries"
    __table_args__ = (UniqueConstraint("item_id", "student_id", name="uq_grade_entries_pair"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(_TEACHERS_FK, ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("grade_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("roster_students.id", ondelete="CASCADE"), nullable=False, index=True
    )
    payload_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    payload_iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    key_id: Mapped[bytes] = mapped_column(LargeBinary(16), nullable=False)
    # When an agent token last wrote the grade; null = a signed-in session did, or the row is older than this column.
    agent_token_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"GradeEntry(id={self.id!r})"
