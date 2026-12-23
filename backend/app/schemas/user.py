"""Schemas for /user/* account actions."""
from __future__ import annotations

import uuid

from pydantic import BaseModel, ConfigDict, Field


class AccountDeletionRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Keep the library exercises on the server without an owner (for future sharing).
    keep_exercises: bool = False


class ServerCopyPurgeIn(BaseModel):
    """Trash entries (`GET /trash/results`) whose results the browser has stored in its own trash; only these leave the server's trash, any other waits out its days."""

    trash_entries: list[uuid.UUID] = Field(default_factory=list, max_length=20_000)
