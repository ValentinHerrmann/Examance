"""Result share: one student's graded PDF, sealed in the teacher's browser with a key only the student's link (plus an optional code) yields (issue #207, docs/dev/result_sharing.md)."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.database import Base


class ResultShare(Base):
    """Read and written only by `app.services.result_shares`. The server holds ciphertext it can never open: no token, no code, no name."""

    __tablename__ = "result_shares"
    __table_args__ = (
        UniqueConstraint("exam_id", "student_key", name="uq_result_shares_student"),
        UniqueConstraint("course_id", "scope_key", "student_key", name="uq_result_shares_sheet_student"),
        CheckConstraint("(exam_id IS NULL) <> (course_id IS NULL)", name="ck_result_shares_owner"),
    )

    # Minted by the browser: it is part of the student's link and the AAD of the ciphertext.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # A criterion-sheet share (issue #427) belongs to a course and one sheet use instead of an exam.
    course_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # The sheet use's pseudonym (an HMAC under the account's data key), so the server cannot tell which grade items it covers.
    scope_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The student's version-2 pseudonym (`joinKey`), or for a sheet share the roster student's HMAC: opaque to the server.
    student_key: Mapped[str] = mapped_column(String(64), nullable=False)
    # SHA-256 hex of the lookup secret the link derives; the student proves the link by sending the secret.
    lookup_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # "none" (link only), "sticker" (personal key from the sticker sheet) or "code" (code from the slips).
    factor: Mapped[str] = mapped_column(String(16), nullable=False)
    kdf_salt: Mapped[bytes | None] = mapped_column(LargeBinary(16), nullable=True)
    iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    # Exactly one of the two holds the ciphertext, like scans (`blob_store` kind "shares").
    blob_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    ciphertext: Mapped[bytes | None] = deferred(mapped_column(LargeBinary, nullable=True))
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    # Content key and token wrapped for the teacher's account (issue #226); null = made before, not updatable.
    wrapped_key: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    content_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Objections are accepted until then; null = off.
    review_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # "de" or "en": the language of the last e-mail or Artemis message with this link, so the reply mail matches; null = none sent.
    language: Mapped[str | None] = mapped_column(String(2), nullable=True)

    def __repr__(self) -> str:
        return f"ResultShare(id={self.id!r}, exam={self.exam_id!r}, factor={self.factor!r})"


class ResultShareReview(Base):
    """A student's sealed objection and the teacher's sealed reply for one share (issue #226); dies with the share."""

    __tablename__ = "result_share_reviews"

    share_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("result_shares.id", ondelete="CASCADE"), primary_key=True
    )
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_key: Mapped[str] = mapped_column(String(64), nullable=False)
    objection_iv: Mapped[bytes | None] = mapped_column(LargeBinary(12), nullable=True)
    objection_ct: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reply_iv: Mapped[bytes | None] = mapped_column(LargeBinary(12), nullable=True)
    reply_ct: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The client's verdict that the reply answers every objected exercise (issue #280); null = sent before the flag, complete.
    reply_complete: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    def __repr__(self) -> str:
        return f"ResultShareReview(share={self.share_id!r})"
