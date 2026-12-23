"""Schemas for /api/v1/trash (issue #125)."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.schemas.exercise_score import ExerciseScoreResponse
from app.schemas.grading_review import GradingReviewResponse
from app.schemas.student import StudentIdentityResponse
from app.schemas.submission import SubmissionResponse


class TrashEntryOut(BaseModel):
    """One delete inside a group. `label` holds ids, plaintext titles, row counts per table and, for results, the sealed student identity the browser decrypts."""

    id: uuid.UUID
    kind: str
    label: dict[str, Any]
    deleted_at: datetime
    purge_after: datetime


class TrashGroupOut(BaseModel):
    """Everything one UI action deleted; restored or erased as a whole."""

    group_id: uuid.UUID
    deleted_at: datetime
    purge_after: datetime
    entries: list[TrashEntryOut]


class TrashListOut(BaseModel):
    grace_days: int
    groups: list[TrashGroupOut]


class TrashSkippedOut(BaseModel):
    """A row that did not come back (`parent_missing`, `already_exists`, `changed_since`, `gone`, `waiting`, `results_in_browser`, `pseudonym_changed`) or came back changed (`detached`, `older_version`)."""

    table: str
    id: str | None
    reason: str


class TrashRestoreOut(BaseModel):
    restored: dict[str, int]
    skipped: list[TrashSkippedOut]


class TrashSealedRow(BaseModel):
    """A sealed roster or gradebook row as its live endpoint returns it; the links depend on the table."""

    id: uuid.UUID
    course_id: uuid.UUID | None = None
    student_id: uuid.UUID | None = None
    item_id: uuid.UUID | None = None
    payload_ciphertext_b64: str
    payload_iv_b64: str
    key_id_b64: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None
    agent_token_at: datetime | None = None


class TrashResultsOut(BaseModel):
    """The results one entry holds, sealed as they were stored. `cleared` are papers whose grading was cleared in place: only what the clear removed is set."""

    id: uuid.UUID
    group_id: uuid.UUID
    kind: str
    exam_id: uuid.UUID | None
    pseudonym_hmac: str | None
    pseudonym_version: int
    course_title: str | None
    exercise_name: str | None
    deleted_at: datetime
    purge_after: datetime
    students: list[StudentIdentityResponse]
    submissions: list[SubmissionResponse]
    scores: list[ExerciseScoreResponse]
    reviews: list[GradingReviewResponse]
    cleared: list[SubmissionResponse]
    course_details: list[TrashSealedRow]
    roster_students: list[TrashSealedRow]
    enrolments: list[TrashSealedRow]
    grade_items: list[TrashSealedRow]
    grade_entries: list[TrashSealedRow]
    participation_notes: list[TrashSealedRow]
