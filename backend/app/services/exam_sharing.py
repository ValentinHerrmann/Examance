"""Exam sharing and forks (issue #251, docs/dev/exam_sharing.md): who may read a foreign exam, its fingerprint, forking it and resyncing a fork. The only place that decides who reads a foreign exam. A foreign exam is only read; forking copies it, and its exercises, into own rows."""
from __future__ import annotations

import copy
import json
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, and_, false, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_version import ExamVersion
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.models.logo import ExamLogo
from app.models.teacher import Teacher
from app.services import exercise_sharing as ex_sharing
from app.services import fork_network
from app.services.exam_copy import (
    EXAM_HEADER_FIELDS,
    clone_exam_structure,
)
from app.services.exam_queries import (
    ExerciseRow,
    fetch_exercises_for_exams,
    fetch_mc_groups_for_exams,
)
from app.services.exam_versions import fetch_versions_for_exams
from app.services.tokens import sha256_hex

# What a fork carries and the fingerprint covers besides the structure; every other `Exam` column is identity, results, share state, provenance or the owner's organisation (a test classifies each).
EXAM_CONTENT_FIELDS = ("title", *EXAM_HEADER_FIELDS, "extra_notes")

EXAM_NETWORK = fork_network.Columns(
    id=Exam.id, teacher_id=Exam.teacher_id, parent=Exam.copied_from_exam_id, root=Exam.network_root_id
)


def shared_with_clause(viewer: Teacher) -> ColumnElement[bool]:
    """Exams another account shared and *viewer* may see; same gates as exercises. Checked per query (fails closed)."""
    if not viewer.allow_exercise_sharing:
        return false()
    return and_(
        Exam.is_public.is_(True),
        Exam.deleted_at.is_(None),
        Exam.teacher_id != viewer.id,
        ex_sharing.owner_may_share(Exam.teacher_id),
        ~_holds_withheld_code(),
    )


def _holds_withheld_code() -> ColumnElement[bool]:
    """An exam holding an exercise whose code is withheld does not count as shared."""
    linked = select(ExamExercise.exercise_id).where(ExamExercise.exam_id == Exam.id).correlate(Exam)
    return (
        select(literal(1))
        .where(Exercise.code_withheld.is_(True), or_(Exercise.id.in_(linked), Exercise.exam_id == Exam.id))
        .correlate(Exam)
        .exists()
    )


def shared_exam_ids(viewer: Teacher) -> Any:
    """Subquery of the exam ids shared with *viewer*; read-only use (exercise_sharing.readable_clause)."""
    return select(Exam.id).where(shared_with_clause(viewer))


def not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, "Exam not found.", "ERR_EXAM_NOT_FOUND")


async def shared_exam(db: AsyncSession, viewer: Teacher, exam_id: uuid.UUID) -> Exam:
    """A foreign exam shared with *viewer*; 404 for anything else, existing or not."""
    row = await db.scalar(select(Exam).where(Exam.id == exam_id, shared_with_clause(viewer)))
    if row is None:
        raise not_found()
    return row


# --- Fingerprints ---------------------------------------------------------


@dataclass
class ExamParts:
    """An exam with its structure, loaded once for fingerprints, views and copies."""

    exam: Exam
    rows: list[ExerciseRow]
    groups: list[ExamMcGroup]
    versions: list[ExamVersion]
    logo: ExamLogo | None
    fingerprints: dict[uuid.UUID, str] = field(default_factory=dict)


async def load_parts(exams: Sequence[Exam], db: AsyncSession) -> dict[uuid.UUID, ExamParts]:
    """Every listed exam's structure and exercise fingerprints, one query per table. Reads only."""
    ids = [e.id for e in exams]
    rows = await fetch_exercises_for_exams(ids, db)
    groups = await fetch_mc_groups_for_exams(ids, db)
    versions = await fetch_versions_for_exams(ids, db)
    logos = {
        logo.exam_id: logo
        for logo in await db.scalars(select(ExamLogo).where(ExamLogo.exam_id.in_(ids)))
    } if ids else {}
    exercises = {row[0].id: row[0] for by_exam in rows.values() for row in by_exam}
    digests = await ex_sharing.resource_digests(exercises, db)
    fps = {eid: ex_sharing.content_fingerprint(ex, digests.get(eid, [])) for eid, ex in exercises.items()}
    return {
        e.id: ExamParts(e, rows[e.id], groups[e.id], versions[e.id], logos.get(e.id), fps)
        for e in exams
    }


def _jsonable(value: object) -> object:
    if isinstance(value, float):
        return round(value, 6)
    return value


def exam_fingerprint(parts: ExamParts) -> str:
    """SHA-256 of what a fork carries: content fields, versions, MC groups, links by position, page breaks and the logo choice. Ids are left out, so an unchanged fork matches its parent."""
    exam = parts.exam
    first = parts.versions[0].label if parts.versions else "A"
    label = {v.id: v.label for v in parts.versions}
    group_key = {g.id: f"{label.get(g.version_id, first)}:{g.order_index}:{g.title}" for g in parts.groups}
    item_key = {**{str(k): f"g:{v}" for k, v in group_key.items()}}
    for ex, *_ in parts.rows:
        item_key[str(ex.id)] = f"x:{parts.fingerprints.get(ex.id, '')}"
    payload = {
        # latex_titles only when on, so fingerprints from before the switch (#470) stay valid.
        "fields": {
            name: _jsonable(getattr(exam, name))
            for name in EXAM_CONTENT_FIELDS
            if name != "latex_titles" or exam.latex_titles
        },
        "versions": sorted(
            [
                [v.kind, v.label, v.order_index, v.datum or "",
                 [item_key.get(item, item) for item in v.page_breaks or []]]
                for v in parts.versions
            ],
            key=lambda v: (v[2], v[1]),
        ),
        "groups": sorted([[k, g.scoring_text] for g, k in ((g, group_key[g.id]) for g in parts.groups)]),
        "links": sorted(
            [
                label.get(vid, first) if vid else first,
                order,
                sidx if sidx is not None else -1,
                group_key.get(gid, "") if gid else "",
                parts.fingerprints.get(ex.id, ""),
            ]
            for ex, order, gid, sidx, vid in parts.rows
        ),
        "logo": [parts.logo.mode, sha256_hex(parts.logo.content or b"")] if parts.logo else None,
    }
    data = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return sha256_hex(data)


async def fingerprints_of(exams: Sequence[Exam], db: AsyncSession) -> dict[uuid.UUID, str]:
    return {eid: exam_fingerprint(p) for eid, p in (await load_parts(exams, db)).items()}


# --- Sharing --------------------------------------------------------------


def withheld_exercises(parts: ExamParts) -> list[Exercise]:
    """Linked exercises whose code was withheld: there is nothing to share, so the exam cannot be."""
    seen: dict[uuid.UUID, Exercise] = {}
    for ex, *_ in parts.rows:
        if ex.code_withheld:
            seen[ex.id] = ex
    return list(seen.values())


def withheld_error(rows: Iterable[Exercise]) -> HTTPException:
    """400 naming the exercises as a list, so names with commas or colons reach the dialog intact."""
    return api_error(
        status.HTTP_400_BAD_REQUEST,
        {
            "message": "Exercises without code cannot be shared.",
            "exercises": sorted({r.name or "?" for r in rows}),
        },
        "ERR_EXAM_SHARE_WITHHELD",
    )


def own_library_groups(parts: ExamParts, teacher: Teacher) -> set[uuid.UUID]:
    """The teacher's own library groups the exam links; only these are shared with it."""
    return {
        ex.exercise_group_id
        for ex, *_ in parts.rows
        if ex.exercise_group_id is not None and ex.teacher_id == teacher.id and ex.exam_id is None
    }


def set_exam_shared(exam: Exam, shared: bool) -> bool:
    """Flip the share state; `shared_at` marks consent. Returns whether it changed."""
    if exam.is_public == shared:
        return False
    exam.is_public = shared
    exam.shared_at = datetime.now(UTC) if shared else None
    exam.share_asked_at = exam.share_asked_at or datetime.now(UTC)
    return True


# --- Forking --------------------------------------------------------------


@dataclass
class ExerciseForker:
    """Turns a parent's exercise into an own row of *viewer*: an unchanged own fork of the same row is reused, else a fork in a fork group per parent group."""

    viewer: Teacher
    db: AsyncSession
    fingerprints: dict[uuid.UUID, str]
    reusable: dict[uuid.UUID, Exercise] = field(default_factory=dict)
    groups: dict[uuid.UUID, ExerciseGroup] = field(default_factory=dict)
    group_nodes: dict[uuid.UUID, fork_network.Node] = field(default_factory=dict)
    # Parent row id -> the teacher's merged LaTeX; such a row is always forked, never reused.
    overrides: dict[uuid.UUID, str] = field(default_factory=dict)

    async def prepare(self, sources: Iterable[Exercise]) -> None:
        srcs = list(sources)
        ids = [s.id for s in srcs]
        if not ids:
            return
        own = list(
            await self.db.scalars(
                select(Exercise).where(
                    Exercise.teacher_id == self.viewer.id,
                    Exercise.is_current.is_(True),
                    Exercise.copied_from_exercise_id.in_(ids),
                )
            )
        )
        digests = await ex_sharing.resource_digests([r.id for r in own], self.db)
        for row in own:
            fp = ex_sharing.content_fingerprint(row, digests.get(row.id, []))
            src_fp = self.fingerprints.get(row.copied_from_exercise_id)  # type: ignore[arg-type]
            if fp == row.synced_fingerprint == src_fp and row.copied_from_exercise_id not in self.reusable:
                self.reusable[row.copied_from_exercise_id] = row  # type: ignore[index]
        self.group_nodes = await fork_network.load_nodes(
            self.db, ex_sharing.GROUP_NETWORK, {s.exercise_group_id for s in srcs if s.exercise_group_id}
        )

    async def __call__(self, src: Exercise) -> Exercise:
        if src.teacher_id == self.viewer.id and src.exam_id is None:
            return src
        reused = self.reusable.get(src.id)
        if reused is not None and src.id not in self.overrides:
            return reused
        return await self.fork(src)

    async def _group_for(self, src: Exercise) -> ExerciseGroup | None:
        if src.exercise_group_id is None or src.exam_id is not None:
            return None
        group = self.groups.get(src.exercise_group_id)
        if group is not None:
            return group
        parent = await self.db.get(ExerciseGroup, src.exercise_group_id)
        group = ExerciseGroup(
            teacher_id=self.viewer.id,
            name=(parent.name if parent else src.name) or "Untitled Group",
            topic_tag=parent.topic_tag if parent else src.topic_tag,
            grade=parent.grade if parent else src.grade,
            subject=parent.subject if parent else src.subject,
            source_group_id=src.exercise_group_id,
            network_root_group_id=fork_network.fork_root(src.exercise_group_id, self.group_nodes),
            copied_at=datetime.now(UTC),
        )
        self.db.add(group)
        await self.db.flush()
        self.groups[src.exercise_group_id] = group
        return group

    async def fork(self, src: Exercise) -> Exercise:
        group = await self._group_for(src)
        linked = group is not None and not src.code_withheld
        row = Exercise(
            teacher_id=self.viewer.id,
            name=group.name if group else src.name,
            topic_tag=group.topic_tag if group else src.topic_tag,
            grade=group.grade if group else src.grade,
            subject=group.subject if group else src.subject,
            version=1,
            exercise_group_id=group.id if group else None,
            variant_key=src.variant_key,
            is_current=True,
            code_withheld=src.code_withheld,
            copied_from_exercise_id=src.id if linked else None,
            synced_fingerprint=self.fingerprints.get(src.id) if linked else None,
            **ex_sharing.edited_content(ex_sharing.content_of(src), self.overrides.get(src.id)),
        )
        self.db.add(row)
        await self.db.flush()
        await ex_sharing.copy_resources(src.id, row.id, self.db)
        return row


async def fork_exam(
    source: Exam,
    viewer: Teacher,
    db: AsyncSession,
    retention_until: date,
    pseudonym_version: int,
) -> Exam:
    """A new own exam of *viewer* forked from *source* (title kept, no course), its exercises forked into the viewer's library."""
    parts = (await load_parts([source], db))[source.id]
    nodes = await fork_network.load_nodes(db, EXAM_NETWORK, [source.id])
    exam = Exam(
        teacher_id=viewer.id,
        retention_until=retention_until,
        pseudonym_version=pseudonym_version,
        copied_from_exam_id=source.id,
        network_root_id=fork_network.fork_root(source.id, nodes),
        synced_fingerprint=exam_fingerprint(parts),
        **{name: copy.deepcopy(getattr(source, name)) for name in EXAM_CONTENT_FIELDS},
    )
    db.add(exam)
    await db.flush()
    forker = ExerciseForker(viewer, db, parts.fingerprints)
    await forker.prepare(row[0] for row in parts.rows)
    await clone_exam_structure(source, exam, db, forker)
    return exam
