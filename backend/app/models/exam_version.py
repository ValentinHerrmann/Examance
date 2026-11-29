"""ExamVersion model: one printed variant of an exam, an A/B group or a retake (issues #339, #348)."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ExamVersion(Base):
    __tablename__ = "exam_versions"
    __table_args__ = (
        UniqueConstraint("exam_id", "label", name="uq_exam_versions_label"),
        CheckConstraint("kind IN ('group', 'retake')", name="ck_exam_versions_kind"),
    )

    # Chosen by the client and kept, like MC group ids, so local records never desync.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    exam_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(10), nullable=False, default="group")
    # A–D for groups, N, N2…N9 for retakes; never relabelled once given.
    label: Mapped[str] = mapped_column(String(4), nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Null prints the exam's own date.
    datum: Mapped[str | None] = mapped_column(String(100), nullable=True)
    page_breaks: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"ExamVersion(exam={self.exam_id!r}, label={self.label!r})"
