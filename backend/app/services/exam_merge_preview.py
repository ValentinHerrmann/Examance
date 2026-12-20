"""Merge previews (issue #251): an update's or exam proposal's result as a printable exam, built in memory for the reviewer's compiled preview. Never writes."""
from __future__ import annotations

import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution
from app.schemas.exam import ExamMcGroupResponse, ExamVersionResponse
from app.schemas.exam_sharing import ExamMergePreview, MergePreviewExercise
from app.services import exam_resync as resync
from app.services import exam_sharing as sharing
from app.services.exam_copy import ExamStructure
from app.services.exam_merge import LOGO_FIELD, merge_fields
from app.services.exam_resync import ExamPlan

# "account": no exam logo of its own, so the viewer's account logo prints.
LogoSource = Literal["own_exam", "shared_exam", "contribution", "account"]


@dataclass
class PreviewRow:
    """What one structure key prints: a readable row or a proposal part, with an optional merged LaTeX body."""

    source: Exercise | ExerciseContribution
    latex: str | None = None

    @property
    def part_id(self) -> uuid.UUID | None:
        return self.source.id if isinstance(self.source, ExerciseContribution) else None


def _exercise(row: PreviewRow) -> dict[str, Any]:
    src = row.source
    return {
        "id": src.id,
        "exercise_group_id": getattr(src, "exercise_group_id", None),
        "name": src.name,
        "latex_body": row.latex if row.latex is not None else src.latex_body,
        "max_points": float(src.max_points or 0),
        "variant_key": src.variant_key,
        "question_type": src.question_type or "free_text",
        "correct_answers": src.correct_answers,
        "penalty": float(src.penalty or 0),
        "latex_title": bool(src.latex_title),
        "shared_by_email": "",
        "contribution_part_id": row.part_id,
    }


def build_preview(
    exam_id: uuid.UUID,
    fields: Mapping[str, Any],
    structure: ExamStructure,
    rows: Mapping[str, PreviewRow],
    *,
    logo_source: LogoSource,
    logo_id: uuid.UUID,
) -> ExamMergePreview:
    """The exam *structure* places, with each key's row from *rows* (keys without one are left out)."""
    versions = sorted(structure.versions, key=lambda v: (v.order_index, v.label))
    first = uuid.UUID(versions[0].key) if versions else exam_id
    out_id = {key: row.source.id for key, row in rows.items()}
    members: dict[str, list[tuple[int, uuid.UUID]]] = {}
    exercises: list[MergePreviewExercise] = []
    for link in structure.links:
        row = rows.get(link.exercise_key)
        if row is None:
            continue
        if link.group_key:
            members.setdefault(link.group_key, []).append((link.sub_index or 0, row.source.id))
        exercises.append(
            MergePreviewExercise(
                **_exercise(row),
                order_index=link.order_index,
                mc_group_id=uuid.UUID(link.group_key) if link.group_key else None,
                sub_index=link.sub_index,
                version_id=uuid.UUID(link.version_key) if link.version_key else first,
            )
        )
    groups = {g.key for g in structure.groups}
    return ExamMergePreview(
        id=exam_id,
        **fields,
        logo_source=logo_source,
        logo_id=logo_id,
        versions=[
            ExamVersionResponse(
                id=uuid.UUID(v.key),
                kind=v.kind,
                label=v.label,
                order_index=v.order_index,
                datum=v.datum,
                page_breaks=[
                    str(out_id[k]) if k in out_id else k for k in v.page_breaks or [] if k in out_id or k in groups
                ] or None,
            )
            for v in versions
        ],
        mc_groups=[
            ExamMcGroupResponse(
                id=uuid.UUID(g.key),
                exam_id=exam_id,
                version_id=uuid.UUID(g.version_key),
                title=g.title,
                scoring_text=g.scoring_text,
                order_index=g.order_index,
                member_ids=[mid for _, mid in sorted(members.get(g.key, []), key=lambda m: m[0])],
            )
            for g in structure.groups
        ],
        exercises=exercises,
    )


async def resync_preview(
    plan: ExamPlan,
    db: AsyncSession,
    *,
    take: set[uuid.UUID],
    overrides: Mapping[uuid.UUID, str],
    fields: Iterable[str],
    take_structure: bool,
    drop: set[uuid.UUID],
) -> ExamMergePreview:
    """The own fork as `exam_resync.apply_resync` would leave it with these choices (graded links as the server knows them)."""
    picked = list(fields)
    fork, source = plan.fork.exam, resync.require_source(plan).exam
    graded = {i.own.id for i in plan.items if i.graded and i.own is not None}
    structure = await resync.resync_structure(plan, db, take_structure=take_structure, take=take, drop=drop - graded)
    rows: dict[str, PreviewRow] = {}
    for item in plan.items:
        if item.source is not None and item.source.id in take and (item.own is None or item.own.id not in graded):
            rows[str(item.source.id)] = PreviewRow(item.source, overrides.get(item.source.id))
        elif item.source is not None and item.own is not None:
            rows[str(item.source.id)] = PreviewRow(item.own)
        elif item.own is not None:
            rows[str(item.own.id)] = PreviewRow(item.own)
    values = merge_fields(
        {n: getattr(fork, n) for n in sharing.EXAM_CONTENT_FIELDS},
        {n: getattr(source, n) for n in sharing.EXAM_CONTENT_FIELDS},
        picked,
    )
    logo: LogoSource = "own_exam"
    if LOGO_FIELD in picked:
        logo = "shared_exam" if plan.source and plan.source.logo is not None else "account"
    return build_preview(
        fork.id, values, structure, rows, logo_source=logo, logo_id=source.id if logo == "shared_exam" else fork.id
    )
