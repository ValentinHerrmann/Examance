"""Courses, persistent students and enrolments (issue #374). Every pupil field is client-sealed; the server sees ids, the course title and timestamps."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SealedIn(BaseModel):
    """A client-sealed payload: ciphertext, 12-byte IV and the 16-byte id of the data-key generation."""

    payload_ciphertext_b64: str = Field(min_length=1, max_length=200_000)
    payload_iv_b64: str
    key_id_b64: str


class SealedOut(BaseModel):
    payload_ciphertext_b64: str
    payload_iv_b64: str
    key_id_b64: str


class CourseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    title: str = Field(min_length=1, max_length=100)
    archived: bool = False
    # Present only in `all-server` mode; hybrid keeps the details in the browser.
    details: SealedIn | None = None


class CourseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=100)
    archived: bool | None = None
    # Absent keeps the stored details; null clears them (the move to hybrid).
    details: SealedIn | None = None
    #: `updated_at` the writer read; a differing stored value answers 412 `ERR_SEALED_ROW_STALE`. Agent tokens must send it.
    expected_updated_at: datetime | None = None


class CourseResponse(BaseModel):
    id: uuid.UUID
    title: str
    archived_at: datetime | None = None
    details: SealedOut | None = None
    created_at: datetime
    updated_at: datetime


class RosterStudentIn(SealedIn):
    model_config = ConfigDict(extra="forbid")


class RosterStudentResponse(SealedOut):
    id: uuid.UUID
    updated_at: datetime


class EnrolmentIn(SealedIn):
    model_config = ConfigDict(extra="forbid")

    course_id: uuid.UUID
    student_id: uuid.UUID


class EnrolmentResponse(SealedOut):
    id: uuid.UUID
    course_id: uuid.UUID
    student_id: uuid.UUID
    updated_at: datetime


class RosterReminderUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Null restores the default (24 months).
    roster_reminder_months: int | None = Field(default=None, ge=1, le=240)
