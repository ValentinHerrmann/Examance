"""Schemas for /user/capabilities and /user/storage-mode."""
from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

StorageMode = Literal["all-server", "hybrid"]
ControlsSide = Literal["left", "right"]


class ModuleState(BaseModel):
    """One app module for this account (issue #219, app/services/app_modules.py)."""

    name: str
    # The module it sits under in the tree (its first need); null at a root.
    parent: str | None
    # Every module it needs directly; all must be on.
    needs: list[str] = Field(default_factory=list)
    # An admin blocked it (or a module it needs): shown, never switchable.
    blocked: bool
    # The teacher's own answer; null = never asked (reads as on).
    choice: bool | None
    # What the app shows: not blocked, not switched off, and everything it needs enabled.
    enabled: bool


class CapabilitiesOut(BaseModel):
    # The account the answer is about. A tab compares it with its own session: cookies are shared by every tab of a browser, so a sign-in elsewhere would otherwise answer for another account.
    account_id: uuid.UUID
    storage_mode: StorageMode | None
    allowed_storage_modes: list[StorageMode]
    features: dict[str, bool]
    # The teacher paused their own sharing (issue #65); shared exercises are hidden meanwhile.
    sharing_paused: bool = False
    # Remembered answer to the share question after saving (issue #263): null asks.
    share_new_exercises: bool | None = None
    # Remembered answer to the share question on exam creation (issue #251): null asks.
    share_new_exams: bool | None = None
    # Mail on a student's objection (issue #226): null and true send, false does not.
    review_mail: bool | None = None
    # Side of the grading view's controls (issue #328); a stored null reads as left.
    grading_controls_side: ControlsSide = "left"
    # Scribbling over pen marks and stamps erases them (issue #330); a stored null reads as on.
    grading_scratch_out: bool = True
    # The exercise editor's preview draws pages from the engine (issue #352); a stored null reads as on.
    preview_drawn_pages: bool = True
    # Months after which students without an active course are offered for deletion (issue #374); null = 24.
    roster_reminder_months: int | None = None
    # App modules in display order (issue #219); the frontend renders the toggles from this list.
    modules: list[ModuleState] = Field(default_factory=list)
    # Whether to ask the teacher about modules now: one they may use was never answered, and "ask me later" has run out.
    modules_question: bool = False
    # The server's retention window in days from today (RETENTION_MIN_DAYS/RETENTION_MAX_DAYS); a date outside answers 422.
    retention_min_days: int = 0
    retention_max_days: int = 3650


class StorageModeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: StorageMode
    # The mode the client believes is current (null for the first choice). A mismatch answers 409, so two browsers changing the mode at once cannot overwrite each other unnoticed.
    expected: StorageMode | None


class ReviewMailUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Null and true mail the teacher on a student's objection, false does not (issue #226).
    review_mail: bool | None


class GradingControlsSideUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    grading_controls_side: ControlsSide


class GradingScratchOutUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    grading_scratch_out: bool


class PreviewDrawnPagesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preview_drawn_pages: bool


class ModuleChoicesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # On/off per module name; omitted modules keep their answer, unknown names are ignored.
    choices: dict[str, bool] = Field(max_length=32)
