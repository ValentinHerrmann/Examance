"""Exam proposals from a fork back to its parent (issue #251, docs/dev/exam_sharing.md): /exams/{id}/proposable, /exams/{id}/contributions and /exam-contributions/*. Only the owner and the contributor of a proposal ever see it; anyone else gets 404."""
from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import replace
from typing import Annotated, Any, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Query,
    Request,
    Response,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import DB, CurrentTeacher, get_exam_for_teacher, get_teaching_teacher
from app.errors import api_error
from app.middleware.rate_limit import limiter
from app.models.exam import Exam
from app.models.exam_contribution import ExamContribution
from app.models.exercise_contribution import ExerciseContribution, ExerciseContributionResource
from app.models.teacher import Teacher
from app.schemas.exam_contributions import (
    ExamContributionAccept,
    ExamContributionChoice,
    ExamContributionCount,
    ExamContributionDetail,
    ExamContributionPick,
    ExamContributionReject,
    ExamContributionSubmit,
    ExamContributionSummary,
    ExamProposable,
    ExamProposablePart,
    ExamRemovedExercise,
)
from app.schemas.exam_sharing import ExamMergePreview
from app.services import account_mail, trash, trash_snapshots
from app.services import audit as audit_svc
from app.services import contribution_views as views
from app.services import exam_contribution_accept as accepting
from app.services import exam_contributions as contrib
from app.services.capabilities import require_exercise_sharing
from app.services.exam_merge import LOGO_FIELD
from app.services.exercise_contributions import Staleness
from app.services.latex_resources import resource_response
from app.services.logo import logo_filename

router = APIRouter(tags=["exam-contributions"], dependencies=[Depends(get_teaching_teacher)])

SharingTeacher = Annotated[Teacher, Depends(require_exercise_sharing)]
OwnExam = Annotated[Exam, Depends(get_exam_for_teacher)]


def _proposes_exam(row: ExamContribution) -> bool:
    offered = contrib.proposed_of(row)
    return bool(offered.fields or offered.structure or offered.removed)


async def _pairs(db: AsyncSession, stmt: Any) -> dict[Any, Any]:
    return dict((await db.execute(stmt)).tuples().all())


async def _staleness(row: ExamContribution, incoming: bool, db: AsyncSession) -> Staleness:
    """Derived from the author's current exam, so only the author gets it; an exam erased for good shows as gone on both sides."""
    if row.source_exam_id is None:
        return Staleness(False, True)
    if incoming and row.status == "pending":
        return await contrib.staleness(row, db)
    return Staleness(False, False)


async def _summaries(
    rows: Sequence[ExamContribution], viewer: Teacher, db: AsyncSession
) -> list[ExamContributionSummary]:
    """Summaries as *viewer* sees them; titles and exam ids only of the viewer's own exams."""
    other_ids = {r.contributor_id if r.owner_id == viewer.id else r.owner_id for r in rows}
    emails = await _pairs(db, select(Teacher.id, Teacher.email).where(Teacher.id.in_(other_ids)))
    exam_ids = [r.source_exam_id if r.owner_id == viewer.id else r.from_exam_id for r in rows]
    titles = await _pairs(
        db, select(Exam.id, Exam.title).where(Exam.id.in_([e for e in exam_ids if e]), Exam.teacher_id == viewer.id)
    )
    counts = await _pairs(
        db,
        select(ExerciseContribution.exam_contribution_id, func.count())
        .where(ExerciseContribution.exam_contribution_id.in_([r.id for r in rows]))
        .group_by(ExerciseContribution.exam_contribution_id),
    )
    out: list[ExamContributionSummary] = []
    for row in rows:
        incoming = row.owner_id == viewer.id
        own_exam = row.source_exam_id if incoming else row.from_exam_id
        st = await _staleness(row, incoming, db)
        out.append(
            ExamContributionSummary(
                id=row.id,
                direction="incoming" if incoming else "outgoing",
                exam_title=titles.get(own_exam),
                own_exam_id=own_exam if own_exam in titles else None,
                message=row.message,
                status=row.status,  # type: ignore[arg-type]
                decision_note=row.decision_note,
                created_at=row.created_at,
                decided_at=row.decided_at,
                counterpart_email=emails.get(row.contributor_id if incoming else row.owner_id),
                header_proposed=_proposes_exam(row),
                part_count=counts.get(row.id, 0),
                stale=st.stale,
                target_gone=st.target_gone,
                result_exam_id=row.result_exam_id if incoming else None,
            )
        )
    return out


@router.get("/exams/{exam_id}/proposable")
async def exam_proposable(db: DB, exam: OwnExam, teacher: SharingTeacher) -> ExamProposable:
    """Which parts of an own fork could be proposed to its parent: changed fields, the structure, changed, added and removed exercises."""
    offer = await contrib.proposable(exam, teacher, db)
    return ExamProposable(
        exam_id=exam.id,
        source_available=offer.plan.source is not None,
        fields=offer.fields,
        structure=offer.structure,
        exercises=[
            ExamProposablePart(
                own_exercise_id=eid, kind=kind, source_exercise_id=src.id if src is not None else None
            )
            for eid, (kind, src) in offer.exercises.items()
        ],
        removed=[ExamRemovedExercise(source_exercise_id=sid, name=src.name) for sid, src in offer.removed.items()],
    )


def _pick(body: ExamContributionSubmit | ExamContributionPick) -> contrib.Pick:
    return contrib.Pick(body.fields, body.structure, body.exercise_ids, body.removed_ids)


@router.post("/exams/{exam_id}/contributions/merge-preview")
async def exam_contribution_submit_preview(
    body: ExamContributionPick, db: DB, exam: OwnExam, teacher: SharingTeacher
) -> ExamMergePreview:
    """The original as its author would get it by taking every picked part, for the compiled preview; writes nothing."""
    return await contrib.submit_preview(teacher, exam, _pick(body), db)


@router.post("/exams/{exam_id}/contributions", status_code=status.HTTP_201_CREATED)
@limiter.limit("60/hour")
async def submit_exam_contribution(
    request: Request,
    body: ExamContributionSubmit,
    background_tasks: BackgroundTasks,
    db: DB,
    exam: OwnExam,
    teacher: SharingTeacher,
) -> ExamContributionSummary:
    """Propose picked parts of an own fork to its parent's author; a newer proposal from the same fork replaces the older. The author is notified and decides."""
    row = await contrib.submit(teacher, exam, _pick(body), message=body.message, db=db)
    await audit_svc.log(db, request, teacher, "EXAM_CONTRIBUTION_SUBMITTED", row.id)
    background_tasks.add_task(account_mail.send_all, await contrib.notice_mails(db, row.owner_id, row.id))
    (summary,) = await _summaries([row], teacher, db)
    return summary


@router.get("/exam-contributions")
async def list_exam_contributions(
    db: DB,
    teacher: CurrentTeacher,
    direction: Annotated[Literal["incoming", "outgoing"], Query()] = "incoming",
) -> list[ExamContributionSummary]:
    """Proposals to the caller's exams (incoming) or from the caller (outgoing)."""
    column = ExamContribution.owner_id if direction == "incoming" else ExamContribution.contributor_id
    rows = (
        await db.scalars(
            select(ExamContribution)
            .where(column == teacher.id)
            .order_by(ExamContribution.created_at.desc())
            .limit(200)
        )
    ).all()
    return await _summaries(rows, teacher, db)


@router.get("/exam-contributions/summary")
async def exam_contribution_count(db: DB, teacher: CurrentTeacher) -> ExamContributionCount:
    """Pending proposals: the incoming total (tab badge) and per own exam (card tag)."""
    pending = ExamContribution.status == "pending"
    incoming = (
        await db.execute(
            select(ExamContribution.source_exam_id, func.count())
            .where(ExamContribution.owner_id == teacher.id, pending)
            .group_by(ExamContribution.source_exam_id)
        )
    ).tuples().all()
    outgoing = (
        await db.execute(
            select(ExamContribution.from_exam_id, func.count())
            .join(Exam, Exam.id == ExamContribution.from_exam_id)
            .where(ExamContribution.contributor_id == teacher.id, Exam.teacher_id == teacher.id, pending)
            .group_by(ExamContribution.from_exam_id)
        )
    ).tuples().all()
    by_exam: dict[uuid.UUID, int] = {}
    for eid, n in [*incoming, *outgoing]:
        if eid is not None:
            by_exam[eid] = by_exam.get(eid, 0) + n
    return ExamContributionCount(incoming_pending=sum(n for _e, n in incoming), pending_by_exam=by_exam)


@router.get("/exam-contributions/{contribution_id}")
async def get_exam_contribution(contribution_id: uuid.UUID, db: DB, teacher: CurrentTeacher) -> ExamContributionDetail:
    """The snapshot with its exercise parts; the author also gets, per part, the current row it changes."""
    row = await contrib.load_for(teacher, contribution_id, db)
    (summary,) = await _summaries([row], teacher, db)
    parts = [await views.detail(p, teacher, db) for p in await contrib.parts_of(row, db)]
    offered = contrib.proposed_of(row)
    structure = {k: v for k, v in (row.structure or {}).items() if k != contrib.PROPOSED} or None
    return ExamContributionDetail(
        **summary.model_dump(),
        fields=offered.fields,
        header=row.header,
        logo_mode=row.logo_mode if LOGO_FIELD in offered.fields else None,
        proposes_structure=offered.structure,
        structure=structure,
        removed=[ExamRemovedExercise(source_exercise_id=sid, name=name) for sid, name in offered.removed.items()],
        parts=parts,
    )


@router.post("/exam-contributions/{contribution_id}/merge-preview")
async def exam_contribution_accept_preview(
    contribution_id: uuid.UUID, body: ExamContributionChoice, db: DB, teacher: SharingTeacher,
    mode: Annotated[Literal["in_place", "new_exam"], Query()] = "in_place",
) -> ExamMergePreview:
    """The author's exam as accepting with these choices would leave it, for the compiled preview; writes nothing."""
    return await accepting.accept_preview(teacher, contribution_id, _choice(body, mode), db)


def _choice(body: ExamContributionChoice, mode: Literal["in_place", "new_exam"]) -> accepting.AcceptChoice:
    return accepting.AcceptChoice(
        mode=mode,
        fields=list(dict.fromkeys(body.fields)),
        structure=body.structure,
        parts=set(body.part_ids),
        removed=set(body.removed_ids),
        merges={pid: o.latex_body for pid, o in body.merges.items()},
    )


@router.get("/exam-contributions/{contribution_id}/logo")
async def download_exam_contribution_logo(contribution_id: uuid.UUID, db: DB, teacher: CurrentTeacher) -> Response:
    """The proposed custom logo, for the owner and the contributor only."""
    row = await contrib.load_for(teacher, contribution_id, db)
    content = await accepting.logo_content(row, db) if row.logo_mode == "custom" else None
    if content is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Logo not found", "ERR_LOGO_NOT_FOUND")
    mime_type = row.logo_mime_type or "application/octet-stream"
    return resource_response(content, mime_type, logo_filename(mime_type), no_store=True)


@router.get("/exam-contributions/{contribution_id}/parts/{part_id}/resources/{resource_id}")
async def download_exam_contribution_resource(
    contribution_id: uuid.UUID, part_id: uuid.UUID, resource_id: uuid.UUID, db: DB, teacher: CurrentTeacher
) -> Response:
    """A proposed file of an exercise part, for the owner and the contributor only."""
    row = await contrib.load_for(teacher, contribution_id, db)
    part = await db.get(ExerciseContribution, part_id)
    file = await db.get(ExerciseContributionResource, resource_id)
    if part is None or part.exam_contribution_id != row.id or file is None or file.contribution_id != part.id:
        raise api_error(status.HTTP_404_NOT_FOUND, "Resource not found", "ERR_RESOURCE_NOT_FOUND")
    return resource_response(file.content, file.mime_type, file.filename)


@router.post("/exam-contributions/{contribution_id}/accept")
async def accept_exam_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    body: ExamContributionAccept,
    db: DB,
    teacher: SharingTeacher,
) -> ExamContributionSummary:
    """Adopt the taken parts in place on the original (graded exercises and versions with submissions stay) or as a new own exam; changed exercises become new versions, added ones new exercises. Parts not taken are declined."""
    await accepting.accept(
        teacher,
        contribution_id,
        replace(
            _choice(body, body.mode),
            keep_exercise_ids=set(body.keep_exercise_ids),
            keep_version_ids=set(body.keep_version_ids),
            retention_until=body.retention_until,
            pseudonym_version=body.pseudonym_version,
        ),
        db,
    )
    await audit_svc.log(db, request, teacher, "EXAM_CONTRIBUTION_ACCEPTED", contribution_id)
    row = await contrib.load_for(teacher, contribution_id, db, refresh=True)
    (summary,) = await _summaries([row], teacher, db)
    return summary


async def _trash_contribution(
    trash_scope: trash.TrashScope, snap: trash_snapshots.Snapshot, contribution_id: uuid.UUID, db: AsyncSession
) -> None:
    """Stored only after the decision went through, i.e. for the owner or contributor who made it."""
    row = await db.get(ExamContribution, contribution_id)
    exam_id = row.source_exam_id if row else None
    exam = await db.get(Exam, exam_id) if exam_id else None
    label = {"contribution_id": str(contribution_id), "exam_title": exam.title if exam else None}
    await trash_scope.capture(db, "exam_contribution", snap, label=label)


@router.post("/exam-contributions/{contribution_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_exam_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    body: ExamContributionReject,
    trash_scope: trash.Trash,
    db: DB,
    teacher: CurrentTeacher,
) -> None:
    """Decline a proposal (author); its content leaves for the trash. Never gated."""
    snap = await trash_snapshots.snapshot_exam_contribution(db, contribution_id, "rejected")
    await contrib.decide_without_merge(teacher, contribution_id, db, status="rejected", note=body.note)
    await _trash_contribution(trash_scope, snap, contribution_id, db)
    await audit_svc.log(db, request, teacher, "EXAM_CONTRIBUTION_REJECTED", contribution_id)


@router.post("/exam-contributions/{contribution_id}/withdraw", status_code=status.HTTP_204_NO_CONTENT)
async def withdraw_exam_contribution(
    request: Request,
    contribution_id: uuid.UUID,
    trash_scope: trash.Trash,
    db: DB,
    teacher: CurrentTeacher,
) -> None:
    """Take back an own pending proposal; its content leaves for the trash. Never gated."""
    snap = await trash_snapshots.snapshot_exam_contribution(db, contribution_id, "withdrawn")
    await contrib.decide_without_merge(teacher, contribution_id, db, status="withdrawn")
    await _trash_contribution(trash_scope, snap, contribution_id, db)
    await audit_svc.log(db, request, teacher, "EXAM_CONTRIBUTION_WITHDRAWN", contribution_id)
