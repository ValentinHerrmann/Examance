"""Exercise model."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, DateTime, Enum, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.exercise_group import ExerciseGroup


class Exercise(Base):
    __tablename__ = "exercises"
    # Partial index on shared rows (migration 0030); declared here so autogenerate does not propose dropping it.
    __table_args__ = (
        Index(
            "ix_exercises_shared",
            "is_public",
            postgresql_where=text("is_public"),
            sqlite_where=text("is_public"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=True, index=True
    )
    exam_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), nullable=True, index=True
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    max_points: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    topic_tag: Mapped[str | None] = mapped_column(String(200), nullable=True)
    grade: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    subject: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    latex_body: Mapped[str | None] = mapped_column(Text, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    exercise_group_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exercise_groups.id", ondelete="SET NULL"), nullable=True, index=True
    )
    variant_key: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    group: Mapped[ExerciseGroup | None] = relationship("ExerciseGroup", back_populates="exercises")
    # Shared with every account of the installation (issue #65). Read it only through app/services/exercise_sharing.py; a foreign row is never linked into an exam, only copied.
    is_public: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Copy provenance for resync. No FK on purpose: the source's deletion never reaches a copy. `synced_fingerprint` is the content at the last sync, when source and copy were identical.
    copied_from_exercise_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True, index=True)
    synced_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The code was withheld: imported from another teacher's results-only archive. Name, points and answer key are present so scans and scores grade as usual; there is nothing to compile.
    code_withheld: Mapped[bool] = mapped_column(
        nullable=False, default=False, server_default="false"
    )
    is_current: Mapped[bool] = mapped_column(nullable=False, default=True)
    question_type: Mapped[str] = mapped_column(
        Enum("free_text", "mc", "sc", "tf", name="question_type"),
        nullable=False,
        default="free_text",
    )
    correct_answers: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    penalty: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    # The title is printed as LaTeX (#470); off prints it exactly as typed.
    latex_title: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")

    def __repr__(self) -> str:
        return f"Exercise(id={self.id!r}, name={self.name!r}, topic={self.topic_tag!r})"
