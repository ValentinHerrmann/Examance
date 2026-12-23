"""Pydantic schemas for ScanSubmission endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

# A count of scanned pages: like the 500 page breaks an exam may hold (schemas/exam.py), far above any real booklet and well inside the int column.
MAX_TILTED_PAGES = 500


class SubmissionCreate(BaseModel):
    id: uuid.UUID | None = None
    pseudonym_hmac: str = Field(min_length=64, max_length=64)
    scan_ciphertext_b64: str | None = None
    scan_iv_b64: str | None = None
    annotation_ciphertext_b64: str | None = None
    annotation_iv_b64: str | None = None
    # Only non-numbers are refused: a bound would turn away stored results on a move or an import.
    total_score: float | None = Field(default=None, allow_inf_nan=False)
    #: Omitting the annotation ciphertext keeps the stored layer; this deletes it.
    clear_annotations: bool = False
    #: The teacher looked through the marks an agent token wrote: ends `annotation_agent_at` of the layer sent along.
    annotations_checked: bool = False
    #: How `pseudonym_hmac` was derived (issue #177); omitted by older clients, which mean 1.
    pseudonym_version: int = Field(default=1, ge=1, le=2)
    #: The exam version the page codes named (issues #339, #348); absent keeps the stored one.
    version_id: uuid.UUID | None = None
    #: Annotation IV the writer started from (null = no layer); when sent, a differing stored layer answers 412 `ERR_ANNOTATIONS_CHANGED`.
    if_annotation_iv_b64: str | None = None
    #: Pages tilted by 1° or more; absent keeps the stored count, null clears it (not measured).
    tilted_pages: int | None = Field(default=None, ge=0, le=MAX_TILTED_PAGES)


class SubmissionAnnotationsUpdate(BaseModel):
    """Replaces the sealed annotation layer only if it is still the one the writer read (issue #361)."""

    annotation_ciphertext_b64: str = Field(min_length=1)
    annotation_iv_b64: str
    #: The IV of the layer the writer read; null when there was none. Required, so a writer cannot skip the check.
    if_annotation_iv_b64: str | None


class SubmissionScoreUpdate(BaseModel):
    """Schema for updating submission score."""
    total_score: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class SubmissionResponse(BaseModel):
    id: uuid.UUID
    exam_id: uuid.UUID
    pseudonym_hmac: str
    #: The exam's pseudonym version: how `pseudonym_hmac` was derived (issue #177).
    pseudonym_version: int = 1
    total_score: float | None
    version_id: uuid.UUID | None = None
    #: Pages tilted by 1° or more; null when not measured.
    tilted_pages: int | None = None
    scan_ciphertext_b64: str | None = None
    scan_iv_b64: str | None = None
    annotation_ciphertext_b64: str | None = None
    annotation_iv_b64: str | None = None
    #: When an agent token last wrote the annotation layer; null once the teacher looked through it, or when no such write is recorded.
    annotation_agent_at: datetime | None = None
    created_at: datetime
    # : Cheap presence flags so a light list (scan bytes omitted) can still show : "has a scan" / "has annotations" without paying for the ciphertext.
    has_scan: bool = False
    has_annotations: bool = False
