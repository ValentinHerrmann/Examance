"""Always-allowed e-mail domains: self-registrations from these are approved automatically."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, String, false, func, true
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AllowedEmailDomain(Base):
    """An admin-maintained domain (exact match on the part after '@', lowercased). A verified registration from this domain is approved on the spot with the features stored here. Changing a row only affects future registrations, never existing accounts."""

    __tablename__ = "allowed_email_domains"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    domain: Mapped[str] = mapped_column(String(253), unique=True, index=True, nullable=False)
    allow_server_results: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    allow_server_latex: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    allow_exercise_sharing: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Sending graded results to students through Artemis / e-mail (issue #209); on like the other switches, an admin may turn it off.
    allow_result_delivery: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Students form their own teams through a class link (issue #434); on like the other switches, an admin may turn it off.
    allow_student_signup: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Agent tokens for the local MCP bridge, and student data through them (issue #361); off unless an admin allows them.
    allow_agent_access: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    allow_agent_student_data: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    # App modules blocked for accounts registering from this domain (issue #219); null = none.
    blocked_modules: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"AllowedEmailDomain(domain={self.domain!r})"
