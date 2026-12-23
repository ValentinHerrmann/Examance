"""Criterion sheets (issue #387): the plaintext sheet content and the library's requests and responses. Content keys are camelCase, as the frontend's `RubricContent` (`lib/db/schema.ts`)."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, model_validator
from pydantic.alias_generators import to_camel

from app.schemas.fork_network import NetworkInfo

TeamMode = Literal["common", "individual", "commonDeviation"]
_ID = Field(min_length=1, max_length=64)
_TITLE = Field(max_length=300)
_TEXT = Field(default=None, max_length=4000)


class _Content(BaseModel):
    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, populate_by_name=True)


class RubricRow(_Content):
    id: str = _ID
    kind: Literal["criterion", "comment"]
    title: str = _TITLE
    description: str | None = _TEXT
    level_texts: list[str] | None = Field(default=None, max_length=12)
    factor: float | None = Field(default=None, ge=-100, le=100, allow_inf_nan=False)
    weight: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)
    scored: bool | None = None
    team_mode: TeamMode | None = None
    # Points mode: the level that counts as full marks; absent or not a level = the highest level with a text.
    max_level: float | None = Field(default=None, allow_inf_nan=False)


class RubricSection(_Content):
    id: str = _ID
    title: str = _TITLE
    team_mode: TeamMode | None = None
    rows: list[RubricRow] = Field(max_length=100)


class RubricGrade(_Content):
    id: str = _ID
    title: str = _TITLE
    sections: list[RubricSection] = Field(max_length=50)


class RubricContent(_Content):
    mode: Literal["points", "grades"]
    levels: list[FiniteFloat] | None = Field(default=None, max_length=12)
    intro: str | None = _TEXT
    # Absent = on: print a group/individual tag on criteria that are not the default mode.
    show_team_modes: bool | None = None
    grades: list[RubricGrade] = Field(min_length=1, max_length=10)

    @model_validator(mode="after")
    def _unique_ids(self) -> RubricContent:
        ids = [g.id for g in self.grades]
        ids += [s.id for g in self.grades for s in g.sections]
        ids += [r.id for g in self.grades for s in g.sections for r in s.rows]
        if len(ids) != len(set(ids)):
            raise ValueError("ids must be unique within a sheet")
        if self.levels and any(b <= a for a, b in zip(self.levels, self.levels[1:], strict=False)):
            raise ValueError("levels must ascend")
        return self


def _weights_positive(content: RubricContent | None) -> None:
    """Grades mode: a row weight of 0 would drop the row from the mean (#467); checked on edits only, so stored sheets still load and a backup with an old sheet still restores (POST)."""
    if content is None or content.mode != "grades":
        return
    if any(r.weight is not None and r.weight <= 0 for g in content.grades for s in g.sections for r in s.rows):
        raise ValueError("row weights must be greater than 0")


class CriterionSheetIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID | None = None
    name: str = Field(min_length=1, max_length=200)
    content: RubricContent


class CriterionSheetPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    content: RubricContent | None = None
    #: `updated_at` the writer read; a differing stored value answers 412 `ERR_SEALED_ROW_STALE` (the connector always sends it).
    expected_updated_at: datetime | None = None

    @model_validator(mode="after")
    def _positive_weights(self) -> CriterionSheetPatch:
        _weights_positive(self.content)
        return self


class CriterionSheetSharing(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shared: bool


class CriterionSheetResync(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Take the source's content even though the copy was changed since the last sync.
    force: bool = False
    source_fingerprint: str | None = Field(
        None, min_length=64, max_length=64, description="The source the teacher previewed (resync-preview); 409 `ERR_CRITERION_SHEET_SOURCE_CHANGED` when it changed since."
    )


class CriterionSheetResyncPreview(BaseModel):
    """What "Update" would take: the source's current content and its fingerprint to echo in the resync request."""

    source_name: str
    source_content: RubricContent
    source_fingerprint: str
    # The copy was changed since its last sync: taking the source overwrites those edits (needs force).
    locally_modified: bool


class CriterionSheetResponse(BaseModel):
    id: uuid.UUID
    name: str
    content: RubricContent
    is_public: bool
    copied_from_id: uuid.UUID | None
    # Own copies only: the source changed since the last sync (None = no reachable source).
    update_available: bool | None = None
    created_at: datetime
    updated_at: datetime


class SharedCriterionSheet(BaseModel):
    """A sheet another account shared: read-only, only ever copied; never names its owner."""

    id: uuid.UUID
    name: str
    content: RubricContent
    updated_at: datetime
    # Where it sits among the forks of one original (issue #251); never names anyone.
    network: NetworkInfo | None = None
