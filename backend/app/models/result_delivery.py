"""Delivery status of one student's result message (issue #221, docs/dev/result_sharing.md): sent, failed, bounced or delayed, per exam (or criterion-sheet use), student and channel."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ResultDelivery(Base):
    """Read and written only by `app.services.result_deliveries`. Never holds an address, name or link: the student is only their pseudonym."""

    __tablename__ = "result_deliveries"
    __table_args__ = (
        UniqueConstraint("exam_id", "student_key", "channel", name="uq_result_deliveries_student"),
        UniqueConstraint(
            "course_id", "scope_key", "student_key", "channel", name="uq_result_deliveries_sheet_student"
        ),
        CheckConstraint("(exam_id IS NULL) <> (course_id IS NULL)", name="ck_result_deliveries_owner"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # Or a course and sheet use, as in `result_shares` (issue #427).
    course_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=True, index=True
    )
    scope_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The student's pseudonym, as in `result_shares`.
    student_key: Mapped[str] = mapped_column(String(64), nullable=False)
    # "email" or "artemis".
    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    # "waiting", "unclear", "sent", "failed", "bounced" or "delayed" (`DeliveryStatus`).
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    # Address-free reason: an SMTP enhanced status such as "5.1.1", or the Artemis relay's error text.
    detail: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Random token in the mail's Message-ID, which a bounce quotes back; e-mail only.
    mail_token: Mapped[str | None] = mapped_column(String(32), nullable=True, unique=True)
    # Until then the teacher's open dialog shows bounces; later ones are forwarded to the teacher by mail.
    watch_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    def __repr__(self) -> str:
        return f"ResultDelivery(exam={self.exam_id!r}, channel={self.channel!r}, status={self.status!r})"
