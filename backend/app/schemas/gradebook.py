"""Gradebook (issue #375) and participation notes (issue #389): grade items, grade entries and notes. Every field but the ids is client-sealed."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import ConfigDict

from app.schemas.courses import SealedIn, SealedOut


class GradeItemIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    course_id: uuid.UUID
    #: `updated_at` the writer read; a differing stored value answers 412 `ERR_SEALED_ROW_STALE`.
    expected_updated_at: datetime | None = None


class GradeItemResponse(SealedOut):
    id: uuid.UUID
    course_id: uuid.UUID
    updated_at: datetime


class GradeEntryIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    item_id: uuid.UUID
    student_id: uuid.UUID
    #: `updated_at` the writer read; a differing stored value answers 412 `ERR_SEALED_ROW_STALE`.
    expected_updated_at: datetime | None = None


class GradeEntryResponse(SealedOut):
    id: uuid.UUID
    item_id: uuid.UUID
    student_id: uuid.UUID
    updated_at: datetime
    #: When an agent token last wrote the grade; null when a signed-in session did, or for grades from before this was recorded.
    agent_token_at: datetime | None = None


class ParticipationNoteIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    course_id: uuid.UUID
    student_id: uuid.UUID
    #: `updated_at` the writer read; a differing stored value answers 412 `ERR_SEALED_ROW_STALE`.
    expected_updated_at: datetime | None = None


class ParticipationNoteResponse(SealedOut):
    id: uuid.UUID
    course_id: uuid.UUID
    student_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
