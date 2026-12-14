"""Criterion sheets (issue #387, docs/dev/criterion_sheets.md): the account's library of rubrics for presentations and projects. Plaintext teaching material, no student data; a grade item keeps a sealed snapshot, so editing a sheet never changes grades given."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now() -> datetime:
    return datetime.now(UTC)


class CriterionSheet(Base):
    __tablename__ = "criterion_sheets"
    # Partial index on shared sheets (migration 0095); declared so autogenerate keeps it.
    __table_args__ = (
        Index(
            "ix_criterion_sheets_shared",
            "is_public",
            postgresql_where=text("is_public"),
            sqlite_where=text("is_public"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    teacher_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    is_public: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # Fork provenance: the direct parent, no FK on purpose (the source may go); a fork may be shared (#251).
    copied_from_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True, index=True)
    synced_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The network root at fork time (no FK); used only when the parent chain is cut (services/fork_network.py).
    network_root_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"CriterionSheet(id={self.id!r})"
