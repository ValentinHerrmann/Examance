"""Gradebook (issue #375): grade items and grade entries. Every field but the ids is client-sealed."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import ConfigDict

from app.schemas.courses import SealedIn, SealedOut


class GradeItemIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    course_id: uuid.UUID


class GradeItemResponse(SealedOut):
    id: uuid.UUID
    course_id: uuid.UUID
    updated_at: datetime


class GradeEntryIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    item_id: uuid.UUID
    student_id: uuid.UUID


class GradeEntryResponse(SealedOut):
    id: uuid.UUID
    item_id: uuid.UUID
    student_id: uuid.UUID
    updated_at: datetime
