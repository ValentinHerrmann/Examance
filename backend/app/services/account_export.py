"""GDPR Art. 15/20 export: the machine-readable copy of what the server holds about a teacher. Only the account holder's own data: account fields, authored exams, courses, criterion sheets, audit trail. Student payloads are excluded (the server cannot read them); the client-side export covers them."""
from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import Base
from app.models.agent_token import AgentToken
from app.models.audit_log import AuditLog
from app.models.course import Course
from app.models.criterion_sheet import CriterionSheet
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exam_statistics import ExamStatistics
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution
from app.models.exercise_group import ExerciseGroup
from app.models.exercise_resource import ExerciseResource
from app.models.key_envelope import KeyEnvelope
from app.models.layout_report import LayoutReport, LayoutReportFile
from app.models.logo import ExamLogo
from app.models.mfa_credential import MfaBackupCode, MfaCredential
from app.models.refresh_token import RefreshToken
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.schemas.binary import encode_b64
from app.services.capabilities import account_features
from app.services.exam_versions import fetch_versions_for_exams
from app.services.logo import get_teacher_logo

# Columns the exports below leave out; every other column of the table is exported, so a new one never goes missing.
EXAM_NOT_EXPORTED = frozenset({"teacher_id", "synced_fingerprint", "network_root_id", "compilation_status"})
EXERCISE_NOT_EXPORTED = frozenset({"teacher_id", "synced_fingerprint"})
# Named by the exam version that holds the row.
_VERSION_KEYS = frozenset({"exam_id", "version_id"})


def _columns(row: Base, leave_out: frozenset[str]) -> dict[str, Any]:
    """A row's columns as plain JSON values."""
    out: dict[str, Any] = {}
    for attr in inspect(type(row)).column_attrs:
        if attr.key not in leave_out:
            out[attr.key] = _plain(getattr(row, attr.key))
    return out


def _plain(value: Any) -> Any:
    if isinstance(value, uuid.UUID):
        return str(value)
    return _iso(value) if isinstance(value, date) else value


def _iso(value: date | datetime | None) -> str | None:
    return value.isoformat() if value else None


def _logo_export(mime_type: str | None, content: bytes | None) -> dict[str, Any] | None:
    if not content:
        return None
    return {
        "mime_type": mime_type,
        "byte_size": len(content),
        "content_b64": encode_b64(content),
    }


def _exam_logo_export(row: ExamLogo | None) -> dict[str, Any]:
    if row is None:
        return {"mode": "account"}
    return {"mode": row.mode, "file": _logo_export(row.mime_type, row.content)}


async def _own_exercises(teacher: Teacher, db: AsyncSession) -> list[dict[str, Any]]:
    """Every own exercise in every version with its full LaTeX, plus the names of its files; `code_withheld` marks a copy whose author keeps the source."""
    files: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for exercise_id, filename, mime_type, byte_size in await db.execute(
        select(
            ExerciseResource.exercise_id,
            ExerciseResource.filename,
            ExerciseResource.mime_type,
            ExerciseResource.byte_size,
        )
        .join(Exercise, Exercise.id == ExerciseResource.exercise_id)
        .where(Exercise.teacher_id == teacher.id)
        .order_by(ExerciseResource.filename)
    ):
        files.setdefault(exercise_id, []).append(
            {"filename": filename, "mime_type": mime_type, "byte_size": byte_size}
        )
    rows = await db.execute(
        select(Exercise, ExerciseGroup.name)
        .outerjoin(ExerciseGroup, ExerciseGroup.id == Exercise.exercise_group_id)
        .where(Exercise.teacher_id == teacher.id)
        .order_by(Exercise.exercise_group_id, Exercise.variant_key, Exercise.version)
    )
    return [
        {**_columns(ex, EXERCISE_NOT_EXPORTED), "group_name": group_name, "files": files.get(ex.id, [])}
        for ex, group_name in rows
    ]


async def _exam_contents(exam_ids: list[uuid.UUID], db: AsyncSession) -> dict[uuid.UUID, dict[str, Any]]:
    """What each exam version contains, in print order: the ids of its exercises with their points, and its multiple-choice blocks. Names and LaTeX of own exercises are in `exercises`."""
    contents: dict[uuid.UUID, dict[str, Any]] = {}
    groups = await db.scalars(
        select(ExamMcGroup).where(ExamMcGroup.exam_id.in_(exam_ids)).order_by(ExamMcGroup.order_index, ExamMcGroup.id)
    )
    links = await db.execute(
        select(ExamExercise, Exercise.max_points)
        .join(Exercise, Exercise.id == ExamExercise.exercise_id)
        .where(ExamExercise.exam_id.in_(exam_ids))
        .order_by(ExamExercise.order_index, ExamExercise.sub_index, ExamExercise.exercise_id)
    )

    def of(version_id: uuid.UUID) -> dict[str, Any]:
        return contents.setdefault(version_id, {"exercises": [], "mc_groups": []})

    for group in groups:
        of(group.version_id)["mc_groups"].append(_columns(group, _VERSION_KEYS))
    for link, points in links:
        of(link.version_id)["exercises"].append({**_columns(link, _VERSION_KEYS), "max_points": points})
    return contents


async def _layout_reports(teacher: Teacher, db: AsyncSession) -> list[dict[str, Any]]:
    """The layout reports this account sent, with the names of the attached files."""
    files: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for report_id, filename, byte_size in await db.execute(
        select(LayoutReportFile.report_id, LayoutReportFile.filename, LayoutReportFile.byte_size)
        .join(LayoutReport, LayoutReport.id == LayoutReportFile.report_id)
        .where(LayoutReport.reporter_id == teacher.id)
    ):
        files.setdefault(report_id, []).append({"filename": filename, "byte_size": byte_size})
    reports = await db.scalars(
        select(LayoutReport).where(LayoutReport.reporter_id == teacher.id).order_by(LayoutReport.created_at)
    )
    return [{**_columns(r, frozenset({"reporter_id"})), "files": files.get(r.id, [])} for r in reports]


async def _sign_in(teacher: Teacher, db: AsyncSession) -> dict[str, Any]:
    """Names and dates of the account's sign-in factors, sessions and access tokens; field by field, so no key, hash or salt can slip in."""
    passkeys = await db.scalars(select(WebAuthnCredential).where(WebAuthnCredential.teacher_id == teacher.id))
    mfa = await db.scalar(select(MfaCredential).where(MfaCredential.teacher_id == teacher.id))
    codes = await db.scalars(select(MfaBackupCode).where(MfaBackupCode.teacher_id == teacher.id))
    envelopes = await db.scalars(select(KeyEnvelope).where(KeyEnvelope.teacher_id == teacher.id))
    sessions = await db.scalars(
        select(RefreshToken)
        .where(RefreshToken.teacher_id == teacher.id, RefreshToken.revoked.is_(False))
        .order_by(RefreshToken.created_at)
    )
    tokens = await db.scalars(select(AgentToken).where(AgentToken.teacher_id == teacher.id))
    return {
        "password_changed_at": _iso(teacher.password_changed_at),
        "password_last_used_at": _iso(teacher.password_last_used_at),
        "passkeys": [
            {
                "nickname": p.nickname,
                "site": p.rp_id,
                "created_at": _iso(p.created_at),
                "last_used_at": _iso(p.last_used_at),
            }
            for p in passkeys
        ],
        "authenticator": (
            {
                "created_at": _iso(mfa.created_at),
                "confirmed_at": _iso(mfa.confirmed_at),
                "last_used_at": _iso(mfa.last_used_at),
            }
            if mfa
            else None
        ),
        "backup_codes": [{"created_at": _iso(c.created_at), "used_at": _iso(c.used_at)} for c in codes],
        "key_envelopes": [{"kind": e.kind, "created_at": _iso(e.created_at)} for e in envelopes],
        "sessions": [{"created_at": _iso(s.created_at), "expires_at": _iso(s.expires_at)} for s in sessions],
        "agent_tokens": [
            {
                "name": a.name,
                "scopes": a.scopes,
                "created_at": _iso(a.created_at),
                "expires_at": _iso(a.expires_at),
                "last_used_at": _iso(a.last_used_at),
            }
            for a in tokens
        ],
    }


async def build_export(teacher: Teacher, db: AsyncSession) -> dict[str, Any]:
    """Everything is read here, so the caller may add its own audit entry afterwards without that entry appearing in the export."""
    exams = list(
        (
            await db.execute(
                select(Exam).where(Exam.teacher_id == teacher.id).order_by(Exam.created_at.asc())
            )
        ).scalars()
    )
    logo = await get_teacher_logo(teacher.id, db)
    exam_logos = {
        row.exam_id: row
        for row in (
            await db.execute(select(ExamLogo).where(ExamLogo.exam_id.in_([e.id for e in exams])))
        ).scalars()
    }
    versions_by_exam = await fetch_versions_for_exams([e.id for e in exams], db)
    contents = await _exam_contents([e.id for e in exams], db)
    audit_entries = (
        await db.execute(
            select(AuditLog)
            .where(AuditLog.teacher_id == teacher.id)
            .order_by(AuditLog.created_at.asc())
        )
    ).scalars().all()
    statistics = (
        await db.execute(
            select(ExamStatistics)
            .where(ExamStatistics.teacher_id == teacher.id)
            .order_by(ExamStatistics.computed_at.asc())
        )
    ).scalars().all()
    # Shared rows disclose the account's e-mail to every other account (issue #65).
    shared = (
        await db.execute(
            select(Exercise)
            .where(Exercise.teacher_id == teacher.id, Exercise.is_public.is_(True))
            .order_by(Exercise.shared_at.asc())
        )
    ).scalars().all()
    submitted = (
        await db.execute(
            select(ExerciseContribution)
            .where(ExerciseContribution.contributor_id == teacher.id)
            .order_by(ExerciseContribution.created_at.asc())
        )
    ).scalars().all()

    exam_submitted = (
        await db.execute(
            select(ExamContribution)
            .where(ExamContribution.contributor_id == teacher.id)
            .order_by(ExamContribution.created_at.asc())
        )
    ).scalars().all()

    # Course titles are the teacher's own labels; the sealed details and the students are pupil data (client-side export).
    courses = (
        await db.execute(
            select(Course).where(Course.teacher_id == teacher.id).order_by(Course.created_at.asc())
        )
    ).scalars().all()

    # The account's own rubric library (issue #387): plaintext teaching material, shared ones visible to other accounts.
    criterion_sheets = (
        await db.execute(
            select(CriterionSheet)
            .where(CriterionSheet.teacher_id == teacher.id)
            .order_by(CriterionSheet.created_at.asc())
        )
    ).scalars().all()

    return {
        "generated_at": datetime.now(UTC).isoformat(),
        "courses": [
            {
                "id": str(c.id),
                "title": c.title,
                "archived_at": _iso(c.archived_at),
                "created_at": _iso(c.created_at),
            }
            for c in courses
        ],
        "account": {
            "id": str(teacher.id),
            "email": teacher.email,
            "role": teacher.role,
            "created_at": _iso(teacher.created_at),
            "approved_at": _iso(teacher.approved_at),
            "registration_note": teacher.registration_note,
            "storage_mode": teacher.storage_mode,
            "features": account_features(teacher),
            "sharing_paused": teacher.sharing_paused,
            "share_new_exercises": teacher.share_new_exercises,
            "share_new_exams": teacher.share_new_exams,
            "review_mail": teacher.review_mail,
            "grading_controls_side": teacher.grading_controls_side,
            "grading_scratch_out": teacher.grading_scratch_out,
            "preview_drawn_pages": teacher.preview_drawn_pages,
            "roster_reminder_months": teacher.roster_reminder_months,
            # The logo is printed on the exams, so the export carries the file itself. "default" prints the bundled default logo, which is not the teacher's data.
            "exam_logo": (
                {"mode": "default"}
                if logo is None
                else {"mode": logo.mode, "file": _logo_export(logo.mime_type, logo.content)}
            ),
            # Packages added to every exam document (issue #108); null means none.
            "latex_packages": teacher.latex_packages,
            "latex_all_subject_packages": teacher.latex_all_subject_packages,
            # The account's edited layout templates (issue #279); null means the built-in ones.
            "layout_templates": teacher.layout_templates,
            # Room layouts of the seating plans; null means none.
            "room_layouts": teacher.room_layouts,
            "blocked_modules": teacher.blocked_modules,
            "module_choices": teacher.module_choices,
        },
        "sign_in": await _sign_in(teacher, db),
        "exams": [
            {
                **_columns(exam, EXAM_NOT_EXPORTED),
                # Shared exams disclose the account's e-mail to every other account (issue #251).
                "shared_at": _iso(exam.shared_at) if exam.is_public else None,
                # "account": prints the account's exam_logo; "none": no logo; "custom": own file.
                "logo": _exam_logo_export(exam_logos.get(exam.id)),
                # Printed versions (A/B groups, retakes) with their own page breaks, dates and contents.
                "versions": [
                    {
                        "label": v.label,
                        "kind": v.kind,
                        "datum": v.datum,
                        "page_breaks": v.page_breaks,
                        **contents.get(v.id, {"exercises": [], "mc_groups": []}),
                    }
                    for v in versions_by_exam.get(exam.id, [])
                ],
            }
            for exam in exams
        ],
        "exercises": await _own_exercises(teacher, db),
        "layout_reports": await _layout_reports(teacher, db),
        "shared_exercises": [
            {
                "id": str(ex.id),
                "name": ex.name,
                "version": ex.version,
                "variant_key": ex.variant_key,
                "is_current": ex.is_current,
                "shared_at": _iso(ex.shared_at),
            }
            for ex in shared
        ],
        "criterion_sheets": [
            {
                "id": str(sheet.id),
                "name": sheet.name,
                "content": sheet.content,
                "is_public": sheet.is_public,
                "copied_from_id": str(sheet.copied_from_id) if sheet.copied_from_id else None,
                "created_at": _iso(sheet.created_at),
                "updated_at": _iso(sheet.updated_at),
            }
            for sheet in criterion_sheets
        ],
        # Proposals this account sent; content is kept only while undecided.
        "contributions_submitted": [
            {
                "id": str(c.id),
                "kind": c.kind,
                "variant_key": c.variant_key,
                "status": c.status,
                "message": c.message,
                "latex_body": c.latex_body,
                "created_at": _iso(c.created_at),
                "decided_at": _iso(c.decided_at),
            }
            for c in submitted
        ],
        # Exam proposals this account sent (issue #251); the snapshot is kept only while undecided.
        "exam_contributions_submitted": [
            {
                "id": str(c.id),
                "status": c.status,
                "message": c.message,
                "header": c.header,
                "created_at": _iso(c.created_at),
                "decided_at": _iso(c.decided_at),
            }
            for c in exam_submitted
        ],
        # Sealed client-side (issue #238); the client-side export carries the readable content.
        "exam_statistics": [
            {
                "exam_id": str(row.exam_id),
                "keep_after_exam_delete": row.keep_after_exam_delete,
                "computed_at": _iso(row.computed_at),
                "byte_size": row.byte_size,
            }
            for row in statistics
        ],
        "audit_log": [
            {
                "action": entry.action,
                "target_hash": entry.target_hash,
                "created_at": _iso(entry.created_at),
            }
            for entry in audit_entries
        ],
    }
