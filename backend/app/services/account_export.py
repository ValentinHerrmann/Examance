"""GDPR Art. 15/20 export: the machine-readable copy of what the server holds about a teacher. Only the account holder's own data: account fields, authored exams, courses, criterion sheets, audit trail. Student payloads are excluded (the server cannot read them); the client-side export covers them."""
from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.models.course import Course
from app.models.criterion_sheet import CriterionSheet
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exam_statistics import ExamStatistics
from app.models.exercise import Exercise
from app.models.exercise_contribution import ExerciseContribution
from app.models.logo import ExamLogo
from app.models.teacher import Teacher
from app.schemas.binary import encode_b64
from app.services.capabilities import account_features
from app.services.exam_versions import fetch_versions_for_exams
from app.services.logo import get_teacher_logo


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
        },
        "exams": [
            {
                "id": str(exam.id),
                "title": exam.title,
                "grade": exam.grade,
                "klasse": exam.klasse,
                "fach": exam.fach,
                "topic": exam.topic,
                "datum": exam.datum,
                "duration_minutes": exam.duration_minutes,
                "reading_minutes": exam.reading_minutes,
                "created_at": _iso(exam.created_at),
                "retention_until": _iso(exam.retention_until),
                "deleted_at": _iso(exam.deleted_at),
                "results_purged_at": _iso(exam.results_purged_at),
                # Shared exams disclose the account's e-mail to every other account (issue #251).
                "shared_at": _iso(exam.shared_at) if exam.is_public else None,
                "copied_from_exam_id": str(exam.copied_from_exam_id) if exam.copied_from_exam_id else None,
                # "account": prints the account's exam_logo; "none": no logo; "custom": own file.
                "logo": _exam_logo_export(exam_logos.get(exam.id)),
                # Printed versions (A/B groups, retakes) with their own page breaks and dates.
                "versions": [
                    {"label": v.label, "kind": v.kind, "datum": v.datum, "page_breaks": v.page_breaks}
                    for v in versions_by_exam.get(exam.id, [])
                ],
                "name_line": exam.name_line,
                "mc_correction_hint": exam.mc_correction_hint,
                "page_codes": exam.page_codes,
                "print_layout": exam.print_layout,
                "sticker_spots": exam.sticker_spots,
                "print_mode": exam.print_mode,
                "paper_style": exam.paper_style,
                "extra_pages": exam.extra_pages,
                "booklet_offset_mm": exam.booklet_offset_mm,
                "digital_grading": exam.digital_grading,
                "results_qr_box": exam.results_qr_box,
                "cut_corner": exam.cut_corner,
                "fold_strip": exam.fold_strip,
                "dotted_fields": exam.dotted_fields,
                "font_size": exam.font_size,
                "latex_titles": exam.latex_titles,
                "extra_notes": exam.extra_notes,
                "step_checks": exam.step_checks,
            }
            for exam in exams
        ],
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
