"""Criterion sheets (issue #387, docs/dev/criterion_sheets.md): visibility, fingerprints, copies and resync. The only place that decides who may read a foreign sheet; shared sheets are gated by the `exercise_sharing` switch on both sides."""
from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, and_, false, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.criterion_sheet import CriterionSheet
from app.models.teacher import Teacher

_MISSING = ("Criterion sheet not found.", "ERR_CRITERION_SHEET_NOT_FOUND")


def not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND, detail=_MISSING[0], headers={"code": _MISSING[1]}
    )


def conflict() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="A criterion sheet with this id already exists.",
        headers={"code": "ERR_CRITERION_SHEET_EXISTS"},
    )


def copy_not_shareable() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="A copied criterion sheet cannot be shared as your own.",
        headers={"code": "ERR_CRITERION_SHEET_COPY_NOT_SHAREABLE"},
    )


def fingerprint(content: dict[str, Any]) -> str:
    """SHA-256 of the canonical JSON, so key order and spacing never count as a change."""
    canonical = json.dumps(content, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


def shared_with_clause(viewer: Teacher) -> ColumnElement[bool]:
    """Sheets another account shared that *viewer* may see: owner approved, switch on, not paused, never a copy. Checked per query (fails closed)."""
    if not viewer.allow_exercise_sharing:
        return false()
    owner_may_share = (
        select(Teacher.id)
        .where(
            Teacher.id == CriterionSheet.teacher_id,
            Teacher.allow_exercise_sharing.is_(True),
            Teacher.sharing_paused.is_(False),
            Teacher.approved_at.is_not(None),
        )
        .correlate(CriterionSheet)
        .exists()
    )
    return and_(
        CriterionSheet.is_public.is_(True),
        CriterionSheet.copied_from_id.is_(None),
        CriterionSheet.teacher_id != viewer.id,
        owner_may_share,
    )


async def own_sheet(db: AsyncSession, teacher: Teacher, sheet_id: uuid.UUID) -> CriterionSheet:
    row = await db.scalar(
        select(CriterionSheet).where(
            CriterionSheet.id == sheet_id, CriterionSheet.teacher_id == teacher.id
        )
    )
    if row is None:
        raise not_found()
    return row


async def shared_sheet(db: AsyncSession, viewer: Teacher, sheet_id: uuid.UUID) -> CriterionSheet:
    row = await db.scalar(
        select(CriterionSheet).where(CriterionSheet.id == sheet_id, shared_with_clause(viewer))
    )
    if row is None:
        raise not_found()
    return row


async def update_available(
    db: AsyncSession, viewer: Teacher, rows: list[CriterionSheet]
) -> dict[uuid.UUID, bool]:
    """Per own copy: whether its still-shared source changed since the last sync."""
    sources = {r.copied_from_id for r in rows if r.copied_from_id is not None}
    if not sources:
        return {}
    found = {
        s.id: fingerprint(s.content)
        for s in await db.scalars(
            select(CriterionSheet).where(
                CriterionSheet.id.in_(sources), shared_with_clause(viewer)
            )
        )
    }
    return {
        r.id: found[r.copied_from_id] != r.synced_fingerprint
        for r in rows
        if r.copied_from_id in found
    }


def copy_of(source: CriterionSheet, teacher: Teacher) -> CriterionSheet:
    """A new own sheet with the source's name and content, linked for resync."""
    now = datetime.now(UTC)
    return CriterionSheet(
        id=uuid.uuid4(),
        teacher_id=teacher.id,
        name=source.name,
        content=json.loads(json.dumps(source.content)),
        is_public=False,
        copied_from_id=source.id,
        synced_fingerprint=fingerprint(source.content),
        created_at=now,
        updated_at=now,
    )


def resync(copy: CriterionSheet, source: CriterionSheet, *, force: bool) -> None:
    """Take the source's content; a copy changed since its last sync needs *force*, else 409 so the teacher decides."""
    if not force and fingerprint(copy.content) != copy.synced_fingerprint:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The copy was changed since its last sync.",
            headers={"code": "ERR_CRITERION_SHEET_CHANGED"},
        )
    copy.content = json.loads(json.dumps(source.content))
    copy.synced_fingerprint = fingerprint(source.content)
    copy.updated_at = datetime.now(UTC)
