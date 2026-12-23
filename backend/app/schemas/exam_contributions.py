"""Schemas for exam proposals from a fork back to its parent (issue #251, docs/dev/exam_sharing.md)."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.exam import PseudonymVersion, validate_retention_until
from app.schemas.exercise_contributions import ContributionDetail
from app.schemas.exercise_sharing import ResyncOverride


class ExamProposablePart(BaseModel):
    own_exercise_id: uuid.UUID
    kind: Literal["version", "group"]
    # The parent's row a "version" part changes.
    source_exercise_id: uuid.UUID | None = None


class ExamRemovedExercise(BaseModel):
    """An exercise of the original that the fork no longer links."""

    source_exercise_id: uuid.UUID
    name: str | None = None


class ExamProposable(BaseModel):
    """What an own fork could propose to its still-shared parent right now."""

    exam_id: uuid.UUID
    source_available: bool
    fields: list[str] = Field([], description="Content fields (and `logo`) that differ from the parent.")
    structure: bool = Field(False, description="Order, versions, MC blocks or page breaks differ.")
    exercises: list[ExamProposablePart] = []
    removed: list[ExamRemovedExercise] = []


class ExamContributionSubmit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fields: list[str] = Field([], max_length=64, description="Content fields (and `logo`) to send.")
    structure: bool = Field(False, description="Send the order, versions, MC blocks and page breaks.")
    exercise_ids: list[uuid.UUID] = Field([], max_length=200, description="Own exercises of the fork to send.")
    removed_ids: list[uuid.UUID] = Field([], max_length=200, description="Exercises of the original to propose removing.")
    message: str | None = Field(default=None, max_length=1000)


class ExamContributionPick(BaseModel):
    """The parts a contributor is about to send, for the merge preview."""

    model_config = ConfigDict(extra="forbid")

    fields: list[str] = Field([], max_length=64)
    structure: bool = False
    exercise_ids: list[uuid.UUID] = Field([], max_length=200)
    removed_ids: list[uuid.UUID] = Field([], max_length=200)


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
    header_proposed: bool = Field(False, description="Any content field, the logo or the structure is proposed.")
    part_count: int = 0
    stale: bool = False
    target_gone: bool = False
    # Author only: the exam the accepted proposal went into.
    result_exam_id: uuid.UUID | None = None


class ExamContributionDetail(ExamContributionSummary):
    """The snapshot: proposed fields with their values, the structure (keys: the original's exercise ids, or `p:<part id>` for an added exercise), removals and the exercise parts."""

    fields: list[str] = Field([], description="Proposed content fields (and `logo`).")
    header: dict[str, Any] | None = Field(None, description="Proposed values of `fields` (snake_case, as the exam).")
    # Proposed logo choice: "none", "custom" (download via the proposal) or null for the account logo.
    logo_mode: str | None = None
    proposes_structure: bool = False
    structure: dict[str, Any] | None = None
    removed: list[ExamRemovedExercise] = []
    parts: list[ContributionDetail] = []


class ExamContributionChoice(BaseModel):
    """The parts an author takes, for the merge preview."""

    model_config = ConfigDict(extra="forbid")

    fields: list[str] = Field([], max_length=64, description="Proposed content fields (and `logo`) to take.")
    structure: bool = Field(False, description="Take the proposed order, versions, MC blocks and page breaks.")
    part_ids: list[uuid.UUID] = Field([], max_length=200, description="Exercise parts to take; the rest is declined.")
    removed_ids: list[uuid.UUID] = Field([], max_length=200, description="Proposed removals to take.")
    merges: dict[uuid.UUID, ResyncOverride] = Field(default_factory=dict, description="Merged LaTeX by part id.")


class ExamContributionAccept(ExamContributionChoice):
    mode: Literal["in_place", "new_exam"] = Field(
        description="Apply to the original (graded exercises and versions with submissions stay) or save as a new exam."
    )
    keep_exercise_ids: list[uuid.UUID] = Field([], max_length=2000, description="In place: own exercises with scores.")
    keep_version_ids: list[uuid.UUID] = Field([], max_length=200, description="In place: own versions with submissions.")
    retention_until: date | None = Field(None, description="New exam: its retention date.")
    pseudonym_version: PseudonymVersion = 1

    _check_retention = field_validator("retention_until")(validate_retention_until)


class ExamContributionReject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=1000)


class ExamContributionCount(BaseModel):
    incoming_pending: int
    # Own exams with a pending proposal (incoming: originals; outgoing: forks), for the card tag.
    pending_by_exam: dict[uuid.UUID, int] = {}
