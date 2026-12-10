"""Where a shared item sits in its fork network (issue #251, docs/dev/exam_sharing.md); the same shape for exams, exercises and criterion sheets."""
from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class NetworkInfo(BaseModel):
    """Clients group a shared view by `root_id`; the head comes first, forks below it."""

    root_id: uuid.UUID
    role: Literal["head", "fork", "last_shared"] = Field(
        description="head: the original; fork: a shared fork with own changes; last_shared: offered while the original is gone and no fork changed."
    )
    head_state: Literal["shared", "own", "unavailable"] = Field(
        description="Whether the network's original is shared with the viewer, is the viewer's own, or is no longer shared."
    )
    unchanged_forks: int = Field(0, description="Shared forks without own changes, folded away.")
    forked_from_email: str | None = Field(
        None, description="The parent's sharer, only when the parent is itself shared with the viewer."
    )
