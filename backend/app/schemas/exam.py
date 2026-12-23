"""Pydantic schemas for Exam & Exercise endpoints."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Annotated, Any, Literal, Self

from pydantic import BaseModel, Field, field_validator, model_validator

from app.config import settings

if TYPE_CHECKING:
    from app.models.exercise import Exercise


def validate_retention_until(value: date | None) -> date | None:
    """Keep the retention date inside the configured window. The upper bound enforces Art. 5(1)(e) (nothing kept indefinitely); the lower bound is off by default (RETENTION_MIN_DAYS = 0) so drafts can be deleted at once, see config.py."""
    if value is None:
        return None
    today = date.today()
    earliest = today + timedelta(days=settings.RETENTION_MIN_DAYS)
    latest = today + timedelta(days=settings.RETENTION_MAX_DAYS)
    if value < earliest:
        raise ValueError(
            f"retention_until must be at least {settings.RETENTION_MIN_DAYS} days out "
            f"(earliest allowed: {earliest.isoformat()})."
        )
    if value > latest:
        raise ValueError(
            f"retention_until must be at most {settings.RETENTION_MAX_DAYS} days out "
            f"(latest allowed: {latest.isoformat()})."
        )
    return value


def normalize_topic(value: Any) -> Any:
    """Trim the optional exam topic; blank means none. Runs before max_length (padding is free)."""
    return (value.strip() or None) if isinstance(value, str) else value


class ExtraNotes(BaseModel):
    """The writing space's heading and note and the rest-of-page area (issues #156, #228); heights in cm, the layout fills the page within them."""

    title: str = Field(max_length=200)
    description: str = Field(default="", max_length=500)
    min_height_cm: float = Field(ge=1, le=25)
    max_height_cm: float = Field(ge=1, le=25)
    # False keeps only the heading for extra pages; older clients omit it and keep the area.
    fill: bool = True

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.min_height_cm > self.max_height_cm:
            raise ValueError("min_height_cm must not exceed max_height_cm.")
        return self


_MAX_PAGE_BREAKS = 500
_MAX_ITEM_ID_LEN = 64


def check_page_breaks(value: list[str] | None) -> list[str] | None:
    """Bound the break list; entries are exercise/MC-group ids and may refer to nothing yet."""
    if value is None:
        return None
    if len(value) > _MAX_PAGE_BREAKS:
        raise ValueError(f"at most {_MAX_PAGE_BREAKS} page breaks are allowed.")
    for item in value:
        if not item or len(item) > _MAX_ITEM_ID_LEN:
            raise ValueError(f"page break ids must be 1 to {_MAX_ITEM_ID_LEN} characters.")
    return list(dict.fromkeys(value))


# Request bounds mirror the model columns (String(n), the question_type enum), so an oversized value is a 422 instead of a database error. Positions are small ints, far below int4.
QuestionType = Literal["free_text", "mc", "sc", "tf"]
# 1 = SHA-256 of the raw pseudonym, 2 = keyed per-exam HMAC (issue #177).
PseudonymVersion = Literal[1, 2]
# Multi-sheet print layout (issue #220).
PrintLayout = Literal["duplex", "booklet"]
StickerSpots = Literal["cover", "sheet", "a3", "leaf"]
PrintMode = Literal["stickers", "copies"]
# Extra paper (issue #228).
PaperStyle = Literal["empty", "squared", "dotted", "lined"]
ExtraPages = Annotated[int, Field(ge=0, le=20)]
BookletOffset = Annotated[float, Field(ge=-10, le=10)]
# Base font size of the exam sheets in pt (issue #402).
FontSize = Literal[10, 11, 12]
_MAX_POSITION = 10_000


class ExerciseCreate(BaseModel):
    id: uuid.UUID | None = None
    name: str = Field(default="Exercise", max_length=200)
    topic_tag: str | None = Field(default=None, max_length=200)
    grade: str | None = Field(default=None, max_length=50)
    subject: str | None = Field(default=None, max_length=100)
    # None: the exercise's code was withheld (an exam imported from a results-only archive). The row keeps its name, points and answer key so scans and scores stay gradeable, but nothing can be compiled.
    latex_body: str | None = ""
    code_withheld: bool = False
    max_points: float = Field(default=0.0, allow_inf_nan=False)
    order_index: int = Field(default=1, ge=0, le=_MAX_POSITION)
    question_type: QuestionType = "free_text"
    correct_answers: dict[str, Any] | None = None
    penalty: float = Field(default=0.0, allow_inf_nan=False)
    # The title is printed as LaTeX (#470); off prints it as typed.
    latex_title: bool = False
    exercise_group_id: uuid.UUID | None = None
    variant_key: str | None = Field(default=None, max_length=100)
    mc_group_id: uuid.UUID | None = None
    sub_index: int | None = Field(default=None, ge=0, le=_MAX_POSITION)


class ExerciseUpdate(BaseModel):
    """In PATCH, absent or null fields keep the stored value, an empty string clears topic, grade, subject or variant key, and correct_answers replaces the answer key as sent."""

    name: str | None = Field(default=None, max_length=200)
    topic_tag: str | None = Field(default=None, max_length=200)
    grade: str | None = Field(default=None, max_length=50)
    subject: str | None = Field(default=None, max_length=100)
    latex_body: str | None = None
    max_points: float | None = Field(default=None, allow_inf_nan=False)
    exercise_group_id: uuid.UUID | None = None
    variant_key: str | None = Field(default=None, max_length=100)
    question_type: QuestionType | None = None
    correct_answers: dict[str, Any] | None = None
    penalty: float | None = Field(default=None, allow_inf_nan=False)
    latex_title: bool | None = None


class ExerciseGroupUpdate(BaseModel):
    """Absent or null fields keep the stored value; an empty string clears topic, grade or subject of the group and every variant."""

    name: str | None = Field(default=None, max_length=200)
    topic_tag: str | None = Field(default=None, max_length=200)
    grade: str | None = Field(default=None, max_length=50)
    subject: str | None = Field(default=None, max_length=100)
    # Library flags (issue #252); absent keeps them.
    is_favorite: bool | None = None
    archived: bool | None = None


class ExerciseGroupResponse(BaseModel):
    id: uuid.UUID
    teacher_id: uuid.UUID
    name: str
    topic_tag: str | None = None
    grade: str | None = None
    subject: str | None = None
    created_at: datetime
    # The shared group this one was copied from; resync compares against it (issue #65).
    source_group_id: uuid.UUID | None = None
    is_favorite: bool = False
    archived_at: datetime | None = None


class ExerciseResponse(BaseModel):
    id: uuid.UUID
    teacher_id: uuid.UUID | None = None
    name: str | None = None
    topic_tag: str | None = None
    grade: str | None = None
    subject: str | None = None
    latex_body: str | None = None
    code_withheld: bool = False
    max_points: float = 0.0
    version: int = 1
    exercise_group_id: uuid.UUID | None = None
    variant_key: str | None = None
    is_current: bool = True
    order_index: int = 1
    question_type: str = "free_text"
    correct_answers: dict[str, Any] | None = None
    penalty: float = 0.0
    latex_title: bool = False
    mc_group_id: uuid.UUID | None = None
    sub_index: int | None = None
    # The exam version this link belongs to; only set inside an exam.
    version_id: uuid.UUID | None = None
    # Sharing (issue #65); only filled for the caller's own rows.
    is_shared: bool = False
    shared_at: datetime | None = None
    copied_from_exercise_id: uuid.UUID | None = None
    # The row's group is a fork of another account's group: it can be proposed back and shared again (issue #251).
    group_copied: bool = False
    # The row's group flags (issues #252, #263); filled by the library listing.
    group_favorite: bool = False
    group_archived_at: datetime | None = None
    group_share_asked: bool = False

    @classmethod
    def from_exercise(cls, ex: Exercise, **computed: Any) -> Self:
        """The library view of *ex*; *computed* sets what is no column (exam position, flags)."""
        return cls.model_validate(ex, from_attributes=True).model_copy(
            update={"is_shared": ex.is_public, **computed}
        )


VersionKind = Literal["group", "retake"]
# Groups A–D, retakes N, N2…N9 (issues #339, #348); the bounds keep the page-code QR small.
VersionLabel = Annotated[str, Field(pattern=r"^(?:[A-D]|N[2-9]?)$")]
MAX_GROUP_VERSIONS = 4
MAX_RETAKE_VERSIONS = 9


class ExamVersionIn(BaseModel):
    """One version of the exam; `PATCH` replaces the whole list. The id is the client's and kept."""

    id: uuid.UUID
    kind: VersionKind = "group"
    label: VersionLabel
    order_index: int = Field(default=0, ge=0, le=_MAX_POSITION)
    datum: str | None = Field(default=None, max_length=100)
    page_breaks: list[str] | None = None

    _check_page_breaks = field_validator("page_breaks")(check_page_breaks)

    @model_validator(mode="after")
    def _label_fits_kind(self) -> Self:
        if (self.kind == "retake") != self.label.startswith("N"):
            raise ValueError("retakes are labelled N, N2…; groups A to D.")
        return self


def check_versions(value: list[ExamVersionIn] | None) -> list[ExamVersionIn] | None:
    """At least one version, unique ids and labels, at most 4 groups and 9 retakes."""
    if value is None:
        return None
    if not value:
        raise ValueError("an exam needs at least one version.")
    if len({v.id for v in value}) != len(value) or len({v.label for v in value}) != len(value):
        raise ValueError("version ids and labels must be unique.")
    if sum(v.kind == "group" for v in value) > MAX_GROUP_VERSIONS:
        raise ValueError(f"at most {MAX_GROUP_VERSIONS} groups are allowed.")
    if sum(v.kind == "retake" for v in value) > MAX_RETAKE_VERSIONS:
        raise ValueError(f"at most {MAX_RETAKE_VERSIONS} retakes are allowed.")
    return value


class ExamVersionResponse(BaseModel):
    id: uuid.UUID
    kind: str = "group"
    label: str
    order_index: int = 0
    datum: str | None = None
    page_breaks: list[str] | None = None


class ExamMcGroupCreate(BaseModel):
    id: uuid.UUID | None = None
    # Null means the exam's first version (older clients).
    version_id: uuid.UUID | None = None
    title: str = Field(default="Grundlagen", max_length=200)
    scoring_text: str = (
        "Für jedes korrekte Kreuz 1BE; für jedes falsche Kreuz -0,5BE. "
        "Pro Teilaufgabe aber immer $\\geq$0BE"
    )
    order_index: int = Field(default=1, ge=0, le=_MAX_POSITION)


class ExamMcGroupResponse(BaseModel):
    id: uuid.UUID
    exam_id: uuid.UUID
    version_id: uuid.UUID
    title: str
    scoring_text: str
    order_index: int
    member_ids: list[uuid.UUID] = []


class ExerciseLinkCreate(BaseModel):
    """Links an existing library exercise to an exam, with optional MC group membership."""
    exercise_id: uuid.UUID
    # Null means the exam's first version (older clients).
    version_id: uuid.UUID | None = None
    order_index: int = Field(default=1, ge=0, le=_MAX_POSITION)
    mc_group_id: uuid.UUID | None = None
    sub_index: int | None = Field(default=None, ge=0, le=_MAX_POSITION)


class ExamCreate(BaseModel):
    id: uuid.UUID | None = None
    title: str = Field(min_length=1, max_length=500)
    latex_template: str = ""
    retention_until: date
    testart: str | None = Field(default=None, max_length=100)
    grade: str | None = Field(default=None, max_length=50)
    klasse: str | None = Field(default=None, max_length=50)
    course: str | None = Field(default=None, max_length=50)
    # The teacher's course (issue #374); in an update null unlinks it, absent keeps it.
    course_id: uuid.UUID | None = None
    datum: str | None = Field(default=None, max_length=100)
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    reading_minutes: int | None = Field(default=None, ge=0, le=1440)
    nr: str | None = Field(default=None, max_length=10)
    fach: str | None = Field(default=None, max_length=100)
    topic: str | None = Field(default=None, max_length=200)
    lehrernachname: str | None = Field(default=None, max_length=100)
    info_text: str | None = None
    grading_key: dict[str, Any] | None = None
    # Older clients send the breaks here; they go to the first version.
    page_breaks: list[str] | None = None
    name_line: bool = False
    mc_correction_hint: bool = False
    # Multi-sheet layout (issue #220); older clients omit it and keep the old layout.
    page_codes: bool = False
    print_layout: PrintLayout = "duplex"
    sticker_spots: StickerSpots = "cover"
    print_mode: PrintMode = "stickers"
    paper_style: PaperStyle = "empty"
    extra_pages: ExtraPages = 0
    booklet_offset_mm: BookletOffset = 0
    digital_grading: bool = True
    results_qr_box: bool = False
    cut_corner: bool = True
    fold_strip: bool = True
    dotted_fields: bool = False
    font_size: FontSize = 10
    # Header fields, writing space texts and printed titles are LaTeX (#470); off prints them as typed.
    latex_titles: bool = False
    extra_notes: ExtraNotes | None = None
    step_checks: dict[str, Any] | None = None
    # 2 = keyed per-exam pseudonym HMAC (issue #177); older clients omit it and write SHA-256 values.
    pseudonym_version: PseudonymVersion = 1
    exercise_ids: list[uuid.UUID] = []
    exercise_links: list[ExerciseLinkCreate] = []
    exercises: list[ExerciseCreate] = []
    mc_groups: list[ExamMcGroupCreate] = []
    # Empty creates version A.
    versions: list[ExamVersionIn] = []

    _check_retention = field_validator("retention_until")(validate_retention_until)
    _normalize_topic = field_validator("topic", mode="before")(normalize_topic)
    _check_page_breaks = field_validator("page_breaks")(check_page_breaks)

    @field_validator("versions")
    @classmethod
    def _check_versions(cls, value: list[ExamVersionIn]) -> list[ExamVersionIn]:
        return (check_versions(value) or []) if value else []


class ExamDuplicate(BaseModel):
    """A duplicate gets its own retention window, like a new exam (issue #121)."""

    retention_until: date
    # Like ExamCreate: older clients omit it.
    pseudonym_version: PseudonymVersion = 1

    _check_retention = field_validator("retention_until")(validate_retention_until)


class ExamUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=500)
    latex_template: str | None = None
    retention_until: date | None = None
    testart: str | None = Field(default=None, max_length=100)
    grade: str | None = Field(default=None, max_length=50)
    klasse: str | None = Field(default=None, max_length=50)
    course: str | None = Field(default=None, max_length=50)
    # The teacher's course (issue #374); in an update null unlinks it, absent keeps it.
    course_id: uuid.UUID | None = None
    datum: str | None = Field(default=None, max_length=100)
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    reading_minutes: int | None = Field(default=None, ge=0, le=1440)
    nr: str | None = Field(default=None, max_length=10)
    fach: str | None = Field(default=None, max_length=100)
    # Absent keeps the stored topic; null or blank clears it (checked via model_fields_set).
    topic: str | None = Field(default=None, max_length=200)
    lehrernachname: str | None = Field(default=None, max_length=100)
    info_text: str | None = None
    grading_key: dict[str, Any] | None = None
    # Older clients: absent keeps the first version's breaks; null or [] clears them.
    page_breaks: list[str] | None = None
    name_line: bool | None = None
    mc_correction_hint: bool | None = None
    page_codes: bool | None = None
    print_layout: PrintLayout | None = None
    sticker_spots: StickerSpots | None = None
    print_mode: PrintMode | None = None
    paper_style: PaperStyle | None = None
    extra_pages: ExtraPages | None = None
    booklet_offset_mm: BookletOffset | None = None
    digital_grading: bool | None = None
    results_qr_box: bool | None = None
    cut_corner: bool | None = None
    fold_strip: bool | None = None
    dotted_fields: bool | None = None
    font_size: FontSize | None = None
    latex_titles: bool | None = None
    # Absent keeps the stored block; null switches it off.
    extra_notes: ExtraNotes | None = None
    # Absent keeps the stored ticks; null or {} clears them.
    step_checks: dict[str, Any] | None = None
    # Overview flags (issue #252); absent keeps them.
    is_favorite: bool | None = None
    archived: bool | None = None
    exercise_ids: list[uuid.UUID] | None = None
    exercise_links: list[ExerciseLinkCreate] | None = None
    mc_groups: list[ExamMcGroupCreate] | None = None
    # Absent keeps the versions; a list replaces them (a dropped version with results is refused).
    versions: list[ExamVersionIn] | None = None
    # The `updated_at` the writer read: an exam changed since answers 412 `ERR_SEALED_ROW_STALE` (#465); absent writes as before.
    expected_updated_at: datetime | None = None

    _check_retention = field_validator("retention_until")(validate_retention_until)
    _normalize_topic = field_validator("topic", mode="before")(normalize_topic)
    _check_page_breaks = field_validator("page_breaks")(check_page_breaks)
    _check_versions = field_validator("versions")(check_versions)


class ExamContentFields(BaseModel):
    """What an exam prints besides its LaTeX template: shared with others and carried by forks (issue #251)."""

    title: str
    testart: str | None = None
    grade: str | None = None
    klasse: str | None = None
    course: str | None = None
    datum: str | None = None
    duration_minutes: int | None = None
    reading_minutes: int | None = None
    nr: str | None = None
    fach: str | None = None
    topic: str | None = None
    lehrernachname: str | None = None
    info_text: str | None = None
    grading_key: dict[str, Any] | None = None
    name_line: bool = False
    mc_correction_hint: bool = False
    page_codes: bool = False
    print_layout: PrintLayout = "duplex"
    sticker_spots: StickerSpots = "cover"
    print_mode: PrintMode = "stickers"
    paper_style: PaperStyle = "empty"
    extra_pages: ExtraPages = 0
    booklet_offset_mm: BookletOffset = 0
    digital_grading: bool = True
    results_qr_box: bool = False
    cut_corner: bool = True
    fold_strip: bool = True
    dotted_fields: bool = False
    font_size: FontSize = 10
    # Header fields, writing space texts and printed titles are LaTeX (#470); off prints them as typed.
    latex_titles: bool = False
    extra_notes: ExtraNotes | None = None


class ExamFields(ExamContentFields):
    """The exam's own columns and versions: shared by the full response and the dashboard summary."""

    id: uuid.UUID
    teacher_id: uuid.UUID
    compilation_status: str
    created_at: datetime
    # Send it back as `expected_updated_at` to update only the exam as read (#465).
    updated_at: datetime | None = None
    retention_until: date
    course_id: uuid.UUID | None = None
    step_checks: dict[str, Any] | None = None
    is_favorite: bool = False
    archived_at: datetime | None = None
    pseudonym_version: int = 1
    # Set once retention erased the exam's results; the client then never rebuilds its kept statistics (issue #238).
    results_purged_at: datetime | None = None
    # Sharing and fork provenance (issue #251): shared with every account; the direct parent this exam was forked from.
    is_public: bool = False
    shared_at: datetime | None = None
    share_asked_at: datetime | None = None
    copied_from_exam_id: uuid.UUID | None = None
    versions: list[ExamVersionResponse] = []


class ExamResponse(ExamFields):
    latex_template: str
    exercises: list[ExerciseResponse] = []
    mc_groups: list[ExamMcGroupResponse] = []


_HYBRID_NOTE = " Server rows only: in hybrid storage mode results live in the browser, so this may be 0."


class ExamSummaryResponse(ExamFields):
    """An exam for overviews (issue #414): no LaTeX, exercises or MC groups, plus the counts the dashboard shows."""

    exercise_count: int = Field(0, description="Exercises linked to the exam, each counted once across versions.")
    student_count: int = Field(0, description="Live student identities." + _HYBRID_NOTE)
    submission_count: int = Field(0, description="Live submissions." + _HYBRID_NOTE)
    graded_count: int = Field(0, description="Live submissions with a total score." + _HYBRID_NOTE)
    avg_score: float | None = Field(
        None, description="Mean total score of the graded live submissions, unrounded; null with none graded." + _HYBRID_NOTE
    )
    open_objection_count: int = Field(
        0, description="Students with an unanswered objection on a live result link (as the exam sidebar counts them)."
    )
    review_record_count: int = Field(
        0,
        description="Live submissions with a sealed grading-review record, which may keep an objection of an expired or"
        " revoked link; the browser opens them to count the unanswered ones." + _HYBRID_NOTE,
    )
    unflagged_reply_count: int = Field(
        0,
        description="Students whose objection on a live result link was replied to before replies carried"
        " `reply_complete`; the browser judges them by their sealed items.",
    )


class ExamUsageItem(BaseModel):
    id: uuid.UUID
    title: str
    datum: str | None = None


class ExerciseUsageResponse(BaseModel):
    exam_count: int
    exams: list[ExamUsageItem] = []


_HMAC_PATTERN = r"^[0-9a-f]{64}$"


class PseudonymList(BaseModel):
    """Every pseudonym value an exam holds, live and soft-deleted, for a client-side rekey (issue #177)."""

    pseudonym_version: int
    values: list[str]


class PseudonymPair(BaseModel):
    old: str = Field(min_length=64, max_length=64)
    new: str = Field(pattern=_HMAC_PATTERN)


class PseudonymRekey(BaseModel):
    """Renames an exam's pseudonyms from one version to the next; `pairs` must cover every value the exam holds."""

    from_version: PseudonymVersion
    to_version: PseudonymVersion
    pairs: list[PseudonymPair] = Field(max_length=100_000)


class PseudonymRekeyResult(BaseModel):
    #: False when the exam already was at `to_version` (a repeat, or another browser did it).
    changed: bool
    pseudonym_version: int
    renamed: int
