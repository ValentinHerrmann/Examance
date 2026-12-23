"""Schemas for exam sharing, forking and resync (issue #251, docs/dev/exam_sharing.md)."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.exam import (
    ExamContentFields,
    ExamMcGroupResponse,
    ExamResponse,
    ExamVersionResponse,
    PseudonymVersion,
    validate_retention_until,
)
from app.schemas.exercise_sharing import ResyncOverride, SharedExerciseResponse
from app.schemas.fork_network import NetworkInfo


class SharedExamSummary(ExamContentFields):
    """Another account's shared exam in the shared view: no owner id, course or retention, only the sharer's e-mail, which they agreed to disclose."""

    id: uuid.UUID
    exercise_count: int = 0
    total_points: float = 0.0
    version_labels: list[str] = []
    shared_at: datetime | None = None
    shared_by_email: str
    network: NetworkInfo


class SharedExamExercise(SharedExerciseResponse):
    """An exercise as placed in a shared exam (read only; copying the exam forks it)."""

    code_withheld: bool = False
    order_index: int = 1
    mc_group_id: uuid.UUID | None = None
    sub_index: int | None = None
    version_id: uuid.UUID | None = None


class SharedExamDetail(ExamContentFields):
    """Everything a shared exam prints, for the preview and the resync diff."""

    id: uuid.UUID
    latex_template: str = ""
    shared_at: datetime | None = None
    shared_by_email: str
    fingerprint: str = Field(description="Echo it in a resync request: the content the teacher reviewed.")
    versions: list[ExamVersionResponse] = []
    mc_groups: list[ExamMcGroupResponse] = []
    exercises: list[SharedExamExercise] = []


class ExamSharingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shared: bool


class ExamSharingResult(BaseModel):
    exam: ExamResponse
    library_groups_shared: int = Field(
        0, description="Own exercise groups of the exam newly shared in the library with it."
    )


class ExamBulkSharingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    shared: bool


class ExamBulkSharingResult(BaseModel):
    exams: int
    library_groups_shared: int = 0
    skipped_withheld: list[uuid.UUID] = Field(
        [], description="Exams not shared because they hold exercises whose code is withheld."
    )


class ExamShareDefaultUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    share_new_exams: bool | None


class ExamCopyRequest(BaseModel):
    """Like a duplicate: the fork's own retention and pseudonym version."""

    model_config = ConfigDict(extra="forbid")

    retention_until: date
    pseudonym_version: PseudonymVersion = 1

    _check_retention = field_validator("retention_until")(validate_retention_until)


SyncState = Literal["up_to_date", "update_available", "source_unavailable"]


class ExamSyncStatusItem(BaseModel):
    exam_id: uuid.UUID
    state: SyncState
    locally_modified: bool
    proposable: bool = Field(
        False, description="The fork has own changes its still-shared parent lacks: changes can be proposed."
    )


class ExamResyncExercise(BaseModel):
    """How one exercise of the parent relates to the fork. `graded` is the server's view only: in hybrid mode the browser adds its own."""

    kind: Literal["new", "changed", "unchanged", "removed"]
    source_exercise_id: uuid.UUID | None = None
    own_exercise_id: uuid.UUID | None = None
    locally_modified: bool = False
    graded: bool = False
    droppable: bool = Field(False, description="Removed: the parent removed it, so the update offers to drop it.")


class ExamResyncPreview(BaseModel):
    exam_id: uuid.UUID
    state: SyncState
    locally_modified: bool
    changed_fields: list[str] = Field([], description="Content fields (and `logo`) that differ from the parent.")
    structure_changed: bool = Field(False, description="Order, versions, MC blocks or page breaks differ.")
    source: SharedExamDetail | None = None
    exercises: list[ExamResyncExercise] = []


class ExamResyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_fingerprint: str = Field(min_length=64, max_length=64)
    take_exercise_ids: list[uuid.UUID] = Field(
        [], max_length=500, description="Parent exercises to take over (new or changed)."
    )
    keep_exercise_ids: list[uuid.UUID] = Field(
        [], max_length=2000, description="Own exercises that have scores in this exam: their rows and links stay."
    )
    keep_version_ids: list[uuid.UUID] = Field(
        [], max_length=200, description="Own versions that hold submissions (read in the browser, so hybrid mode counts): never dropped."
    )
    overrides: dict[uuid.UUID, ResyncOverride] = Field(
        default_factory=dict, description="Merged LaTeX by parent exercise id, for taken exercises."
    )
    fields: list[str] = Field(
        [], max_length=64, description="Content fields (and `logo`) to take over from the parent."
    )
    structure: bool = Field(False, description="Take over the parent's order, versions, MC blocks and page breaks.")
    drop_exercise_ids: list[uuid.UUID] = Field(
        [], max_length=500, description="Own exercises the parent removed that leave the fork too."
    )
    force: bool = Field(False, description="Overwrite changes made to the fork since its last sync.")


class MergePreviewExercise(SharedExamExercise):
    """An exercise of a merge preview: a readable row, or an exam proposal's part (its files come from the proposal)."""

    contribution_part_id: uuid.UUID | None = None


class ExamMergePreview(ExamContentFields):
    """What an update or exam proposal would produce with the given choices, for its compiled preview (issue #251). A dry run: nothing is written."""

    id: uuid.UUID
    latex_template: str = ""
    # Where the printed logo comes from: an own exam, a shared exam, the exam proposal, or the viewer's account logo.
    logo_source: Literal["own_exam", "shared_exam", "contribution", "account"] = "own_exam"
    logo_id: uuid.UUID
    versions: list[ExamVersionResponse] = []
    mc_groups: list[ExamMcGroupResponse] = []
    exercises: list[MergePreviewExercise] = []


class ExamResyncPreviewRequest(BaseModel):
    """The choices of an update, without the safety fields of the real request."""

    model_config = ConfigDict(extra="forbid")

    take_exercise_ids: list[uuid.UUID] = Field([], max_length=500)
    overrides: dict[uuid.UUID, ResyncOverride] = Field(default_factory=dict)
    fields: list[str] = Field([], max_length=64)
    structure: bool = False
    drop_exercise_ids: list[uuid.UUID] = Field([], max_length=500)
