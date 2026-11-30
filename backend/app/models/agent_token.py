"""AgentToken — a personal token the local MCP bridge presents (issue #361, docs/dev/agent_bridge.md). Only a SHA-256 of the secret is stored; the key secret that opens the `agent` envelope never reaches the server."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, String, false, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AgentToken(Base):
    __tablename__ = "agent_tokens"

    # The public `<id>` of `exa_<id>.<secret>`; also the `credential_id` of the token's `agent` key envelope.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    # SHA-256 hex of the 32-byte secret: high entropy, so no Argon2 (services/agent_tokens.py).
    secret_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    scopes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    has_key_envelope: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Reported by the bridge in `X-Examance-Bridge`; the token list flags an outdated one.
    last_bridge_version: Mapped[str | None] = mapped_column(String(32), nullable=True)

    def __repr__(self) -> str:
        return f"AgentToken(id={self.id!r}, teacher_id={self.teacher_id!r})"
