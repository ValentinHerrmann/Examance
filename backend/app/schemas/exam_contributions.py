"""Schemas for exam proposals from a fork back to its parent (issue #251, docs/dev/exam_sharing.md)."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.exam import ExamContentFields, PseudonymVersion
from app.schemas.exercise_contributions import ContributionDetail
from app.schemas.exercise_sharing import ResyncOverride


class ExamProposablePart(BaseModel):
    own_exercise_id: uuid.UUID
    kind: Literal["version", "group"]
    # The parent's row a "version" part changes.
    source_exercise_id: uuid.UUID | None = None


class ExamProposable(BaseModel):
    """What an own fork could propose to its still-shared parent right now."""

    exam_id: uuid.UUID
    source_available: bool
    header: bool = Field(False, description="Title, header, layout or structure differ from the parent.")
    exercises: list[ExamProposablePart] = []


class ExamContributionSubmit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    header: bool = Field(False, description="Send title, header, layout and structure.")
    exercise_ids: list[uuid.UUID] = Field([], max_length=200, description="Own exercises of the fork to send.")
    message: str | None = Field(default=None, max_length=1000)


class ExamContributionSummary(BaseModel):
    id: uuid.UUID
    direction: Literal["incoming", "outgoing"]
    # Incoming: the original's title; outgoing: the fork's, while it is still the contributor's.
    exam_title: str | None = None
    # The viewer's own exam this proposal is about (author: the original; contributor: the fork). Never the other account's.
    own_exam_id: uuid.UUID | None = None
    message: str | None = None
    status: Literal["pending", "accepted", "rejected", "withdrawn"]
    decision_note: str | None = None
    created_at: datetime
    decided_at: datetime | None = None
    counterpart_email: str | None = None
    header_proposed: bool = False
    part_count: int = 0
    stale: bool = False
    target_gone: bool = False
    # Author only: the exam the accepted proposal went into.
    result_exam_id: uuid.UUID | None = None


class ExamContributionDetail(ExamContributionSummary):
    """The snapshot: proposed title/header/layout with the structure (keys: the original's exercise ids, or `p:<part id>` for an added exercise), and the exercise parts."""

    header: ExamContentFields | None = None
    # Proposed logo choice: "none", "custom" (download via the proposal) or null for the account logo.
    logo_mode: str | None = None
    structure: dict[str, Any] | None = None
    parts: list[ContributionDetail] = []


class ExamContributionAccept(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["in_place", "new_exam"] = Field(
        description="Apply to the original (graded exercises and versions with submissions stay) or save as a new exam."
    )
    header: bool = Field(False, description="Take the proposed title, header, layout and structure.")
    part_ids: list[uuid.UUID] = Field([], max_length=200, description="Exercise parts to take; the rest is declined.")
    merges: dict[uuid.UUID, ResyncOverride] = Field(default_factory=dict, description="Merged LaTeX by part id.")
    keep_exercise_ids: list[uuid.UUID] = Field([], max_length=2000, description="In place: own exercises with scores.")
    keep_version_ids: list[uuid.UUID] = Field([], max_length=200, description="In place: own versions with submissions.")
    retention_until: date | None = Field(None, description="New exam: its retention date.")
    pseudonym_version: PseudonymVersion = 1


class ExamContributionReject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=1000)


class ExamContributionCount(BaseModel):
    incoming_pending: int
    # Own exams with a pending proposal (incoming: originals; outgoing: forks), for the card tag.
    pending_by_exam: dict[uuid.UUID, int] = {}
