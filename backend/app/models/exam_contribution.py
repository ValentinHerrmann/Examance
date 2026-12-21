"""Proposals from an exam fork back to its parent exam (issue #251, docs/dev/exam_sharing.md)."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.exercise_contribution import CONTRIBUTION_STATUSES


class ExamContribution(Base):
    """An immutable snapshot of picked parts of a fork: title/header/layout with the structure, and exercise parts (rows of `exercise_contributions` pointing here). The owner applies it to the original or saves it as a new exam; the payload is cleared once decided."""

    __tablename__ = "exam_contributions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    contributor_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # NULL once the exam was erased for good: the proposal stays, closed, for its contributor (issue #475).
    source_exam_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exams.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # No FK: the fork may be deleted; the proposal must outlive that.
    from_exam_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    # The parent's exam fingerprint the contributor last synced with (stale warning).
    base_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    message: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    # Content fields when title/header/layout is proposed; None = not proposed.
    header: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # Versions, MC groups, links and page breaks by part key (`exam_copy.ExamStructure`); set with `header`.
    structure: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # The proposed exam logo override (with `header`): None = the account logo.
    logo_mode: Mapped[str | None] = mapped_column(String(10), nullable=True)
    logo_mime_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    logo_byte_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    logo_content: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)
    status: Mapped[str] = mapped_column(
        Enum(*CONTRIBUTION_STATUSES, name="contribution_status"),
        nullable=False,
        default="pending",
        index=True,
    )
    decision_note: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The exam the accepted proposal went into: the original, or the new exam saved from it.
    result_exam_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
