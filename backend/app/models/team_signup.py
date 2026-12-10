"""Team sign-up links (issue #434, docs/dev/team_signup.md): students form their own teams for a criterion-sheet use; the server holds ciphertext and opaque handles only."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class TeamSignupLink(Base):
    """One class-wide link per sheet use; read and written only by `app.services.team_signups`."""

    __tablename__ = "team_signup_links"
    __table_args__ = (UniqueConstraint("course_id", "scope_key", name="uq_team_signup_links_use"),)

    # Minted by the browser: part of the link and of every AAD.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # The sheet use's pseudonym, as for sheet result shares (issue #427).
    scope_key: Mapped[str] = mapped_column(String(64), nullable=False)
    # SHA-256 hex of the lookup secret the link derives.
    lookup_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # The link token wrapped for the teacher's account, so the link can be shown again.
    wrapped_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    # Free students, size limits, topic and question, sealed under the link's content key.
    header_iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    header_ct: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    min_size: Mapped[int] = mapped_column(Integer, nullable=False)
    max_size: Mapped[int] = mapped_column(Integer, nullable=False)
    # Every submission spends one of the teacher's one-time codes.
    codes_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    def __repr__(self) -> str:
        return f"TeamSignupLink(id={self.id!r}, course={self.course_id!r})"


class TeamSignupClaim(Base):
    """A student who is in a team: their opaque handle can never be submitted twice."""

    __tablename__ = "team_signup_claims"

    link_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("team_signup_links.id", ondelete="CASCADE"), primary_key=True
    )
    handle: Mapped[str] = mapped_column(String(64), primary_key=True)


class TeamSignupCode(Base):
    """An unspent one-time code (SHA-256 of link id and code); spending deletes it."""

    __tablename__ = "team_signup_codes"

    link_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("team_signup_links.id", ondelete="CASCADE"), primary_key=True
    )
    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)


class TeamSignupSubmission(Base):
    """One team's sealed submission, waiting until the teacher's browser adds it to the plan and deletes it."""

    __tablename__ = "team_signup_submissions"

    # Minted by the student's browser: the AAD of the ciphertext.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    link_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("team_signup_links.id", ondelete="CASCADE"), nullable=False, index=True
    )
    iv: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
