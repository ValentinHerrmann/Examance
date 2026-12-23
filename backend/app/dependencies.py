"""FastAPI dependencies — auth + ownership verification."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated

import jwt
from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import DbDep
from app.errors import api_error
from app.models.agent_token import AgentToken
from app.models.exam import Exam
from app.models.exercise import Exercise
from app.models.scan_submission import ScanSubmission
from app.models.teacher import Teacher
from app.services import maintenance
from app.services.exam_queries import find_own_exam, find_own_exercise
from app.services.exercise_sharing import readable_clause
from app.services.jwt import decode_token, session_ended

# One request session; see DbDep for why the scope is fixed.
DB = Annotated[AsyncSession, DbDep]


async def _decode_session(
    access_token: str | None, expected_account: str | None, db: AsyncSession
) -> tuple[Teacher, dict[str, object]]:
    """The approved account and claims of the access cookie (never an Authorization header), or 401. A tab that names the account it holds keys for (`X-Expected-Account`) gets 409 when the cookie now belongs to another one (S12): it must lock instead of writing into that account."""
    credentials_exc = api_error(
        status.HTTP_401_UNAUTHORIZED,
        "Not authenticated.",
        "ERR_UNAUTHORIZED",
        {"WWW-Authenticate": "Bearer"},
    )
    if not access_token:
        raise credentials_exc
    try:
        payload = decode_token(access_token)
    except jwt.ExpiredSignatureError:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "Session expired.",
            "ERR_UNAUTHORIZED",
            {"WWW-Authenticate": "Bearer"},
        ) from None
    except jwt.InvalidTokenError:
        raise credentials_exc from None
    if payload.get("type") != "access":
        raise credentials_exc
    try:
        teacher_id = uuid.UUID(str(payload.get("sub") or ""))
    except ValueError:
        raise credentials_exc from None

    result = await db.execute(select(Teacher).where(Teacher.id == teacher_id))
    teacher = result.scalar_one_or_none()
    # A pending account never receives a token (auth.advance_sign_in); refusing one here too keeps a token minted by any other path from reaching anything.
    if teacher is None or teacher.approved_at is None:
        raise credentials_exc
    # Ended access counts at once, on every device; the session that made the change is re-issued.
    if session_ended(payload, teacher.sessions_valid_from):
        raise credentials_exc
    if expected_account and expected_account != str(teacher.id):
        raise api_error(
            status.HTTP_409_CONFLICT,
            "This browser tab belongs to another account. Sign in again.",
            "ERR_ACCOUNT_MISMATCH",
        )
    return teacher, payload


@dataclass(frozen=True)
class AgentContext:
    """A verified agent request (services/agent_tokens.authenticate): the token, its account and the scopes that hold right now."""

    token: AgentToken
    teacher: Teacher
    scopes: tuple[str, ...]


def agent_write_time(request: Request) -> datetime | None:
    """What a write records as its agent time: now for an agent token, None for a signed-in session. Assigned on every score and grade write, so a row names its last writer (docs/dev/agent_bridge.md)."""
    return datetime.now(UTC) if getattr(request.state, "agent_token", None) is not None else None


def agent_lacks(request: Request, scope: str) -> bool:
    """True when the request carries an agent token whose effective scopes miss *scope*; a cookie session never lacks one."""
    if getattr(request.state, "agent_token", None) is None:
        return False
    return scope not in getattr(request.state, "agent_scopes", ())


def agent_scope_refused(detail: str, reason: str | None = None) -> HTTPException:
    extra = {"X-Agent-Scope-Reason": reason} if reason else None
    return api_error(status.HTTP_403_FORBIDDEN, detail, "ERR_AGENT_SCOPE", extra)


async def _authenticate_agent(
    request: Request, db: AsyncSession, raw: str, access_token: str | None
) -> AgentContext:
    """Verify an agent token; a request carrying a session cookie as well is refused, so one request never mixes the two credentials."""
    # Imported here: services.capabilities imports this module.
    from app.services import agent_tokens

    if access_token:
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "Send either a session cookie or an agent token, not both.",
            "ERR_AGENT_CREDENTIALS",
        )
    return await agent_tokens.authenticate(request, db, raw)


async def _agent_teacher(
    request: Request, db: AsyncSession, raw: str, access_token: str | None
) -> Teacher:
    """The account behind an agent token, only on a route the scope table lists for one of its effective scopes (default deny, services/agent_scopes.py)."""
    from app.services.agent_scopes import required_scopes
    from app.services.capabilities import agent_extra_scopes, agent_scope_allowed

    context = await _authenticate_agent(request, db, raw, access_token)
    required = required_scopes(request.method, request.scope.get("route"))
    if required is None:
        raise agent_scope_refused("Agent tokens cannot use this endpoint.")
    # Agents never erase for good; GDPR erasure stays a decision made in the app.
    if request.query_params.get("permanent", "").lower() not in ("", "false", "0"):
        raise agent_scope_refused("Agent tokens cannot delete permanently.")
    if not required & (set(context.scopes) | agent_extra_scopes(context.teacher, context.token.scopes)):
        held = sorted(required & set(context.token.scopes))
        reason = agent_scope_allowed(context.teacher, held[0]) if held else "missing_scope"
        raise agent_scope_refused(
            "This agent token lacks the permission for this endpoint.", reason
        )
    return context.teacher


async def get_current_teacher(
    request: Request,
    db: DB,
    access_token: str | None = Cookie(default=None),
    x_expected_account: str | None = Header(default=None, include_in_schema=False),
    authorization: str | None = Header(default=None, include_in_schema=False),
) -> Teacher:
    """The signed-in Teacher of a full session, or of an agent token on a route its scopes allow (issue #361); else 401/403."""
    from app.services.agent_tokens import bearer_agent_token

    raw_agent = bearer_agent_token(authorization)
    if raw_agent is not None:
        agent_teacher = await _agent_teacher(request, db, raw_agent, access_token)
        request.state.account_id = agent_teacher.id
        return agent_teacher
    teacher, payload = await _decode_session(access_token, x_expected_account, db)
    # Everything outside the login and enrollment endpoints needs a session that two distinct factors earned. A token minted halfway through a sign-in, or for an account that has not finished enrolling, reaches nothing else.
    scope = payload.get("scope", "full")
    if scope != "full":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Finish setting up your sign-in factors."
                if scope == "enroll"
                else "Another sign-in factor is required.",
            "ERR_MFA_ENROLLMENT_REQUIRED" if scope == "enroll" else "ERR_MFA_REQUIRED",
        )
    # Read by the per-account rate limits (`account_key`).
    request.state.account_id = teacher.id
    return teacher


@dataclass(frozen=True)
class PendingSession:
    """A sign-in in progress: who, how far along, and which token said so."""

    teacher: Teacher
    scope: str
    amr: list[str]
    jti: str | None
    # Unix time of the full sign-in this session descends from; None on a token minted before the cap existed.
    auth_time: int | None = None


async def get_pending_teacher(
    db: DB,
    access_token: str | None = Cookie(default=None),
    x_expected_account: str | None = Header(default=None, include_in_schema=False),
) -> PendingSession:
    """Accept a half-finished sign-in (factor, enrollment and key-recovery endpoints only). Returns the account, token scope and factors already presented. The next factor is checked against the account named in the token, never an email the caller supplies."""
    teacher, payload = await _decode_session(access_token, x_expected_account, db)
    amr = payload.get("amr")
    jti = payload.get("jti")
    auth_time = payload.get("auth_time")
    return PendingSession(
        teacher=teacher,
        scope=str(payload.get("scope", "full")),
        amr=[str(f) for f in amr] if isinstance(amr, list) else [],
        jti=str(jti) if jti else None,
        auth_time=auth_time if isinstance(auth_time, int) else None,
    )


# Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
async def get_admin_teacher(  # NOSONAR(S7503)
    request: Request,
    teacher: Teacher = Depends(get_current_teacher),
) -> Teacher:
    """Require admin role, from a session cookie only: an agent token never reaches an admin endpoint."""
    if teacher.role != "admin" or getattr(request.state, "agent_token", None) is not None:
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Admin role required.",
            "ERR_ADMIN_ROLE_REQUIRED",
        )
    return teacher


async def get_teaching_teacher(
    db: DB,
    teacher: Teacher = Depends(get_current_teacher),
) -> Teacher:
    """Require a teacher account: admins manage users and the server only (issue #58). Gates every endpoint that reads or writes exams, exercises, results or their settings. An admin's legacy data is kept but unreachable until `cli.py set-role` makes it a teacher."""
    if teacher.role != "teacher":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Admin accounts manage users and the server; exams and exercises need a "
            "teacher account.",
            "ERR_TEACHER_ROLE_REQUIRED",
        )
    # Maintenance (issue #130): teaching data stays still while it is backed up or migrated.
    await maintenance.ensure_teaching_allowed(db)
    return teacher


async def get_exam_for_teacher(
    exam_id: uuid.UUID,
    db: DB,
    teacher: Teacher = Depends(get_teaching_teacher),
) -> Exam:
    """Return the exam if it belongs to *teacher* and is not soft-deleted. Missing, foreign and deleted all answer the same 404, so existence never leaks. Not 401: the client would refresh the session, and a queued write for a deleted exam would retry forever."""
    exam = await find_own_exam(db, teacher.id, exam_id)
    if exam is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Exam not found.", "ERR_EXAM_NOT_FOUND")
    return exam


async def get_exercise_for_teacher(
    exercise_id: uuid.UUID,
    db: DB,
    teacher: Teacher = Depends(get_teaching_teacher),
) -> Exercise:
    """Return the exercise only if it belongs to *teacher*; use for every write path. Shared (`is_public`) exercises are never writable by non-owners. Raises 404, not 403, so a non-owner cannot tell "someone else's" from "does not exist"."""
    exercise = await find_own_exercise(db, teacher.id, exercise_id)
    if exercise is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Exercise not found", "ERR_EXERCISE_NOT_FOUND")
    return exercise


async def get_readable_exercise(
    exercise_id: uuid.UUID,
    db: DB,
    teacher: Teacher = Depends(get_teaching_teacher),
) -> Exercise:
    """Return the exercise if *teacher* owns it or it is shared with them (issue #65). Read-only counterpart to `get_exercise_for_teacher`; never use it to write or to link an exercise into an exam (a shared row is only ever copied)."""
    result = await db.execute(
        select(Exercise).where(Exercise.id == exercise_id, readable_clause(teacher))
    )
    exercise = result.scalar_one_or_none()
    if exercise is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "Exercise not found", "ERR_EXERCISE_NOT_FOUND")
    return exercise


async def get_submission_for_teacher(
    submission_id: uuid.UUID,
    db: DB,
    exam: Exam = Depends(get_exam_for_teacher),
) -> ScanSubmission:
    """The live submission inside an exam the teacher owns (ownership via the exam)."""
    result = await db.execute(
        select(ScanSubmission).where(
            ScanSubmission.id == submission_id,
            ScanSubmission.exam_id == exam.id,
            ScanSubmission.deleted_at.is_(None),
        )
    )
    submission = result.scalar_one_or_none()
    if submission is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "Submission not found.",
            "ERR_SUBMISSION_NOT_FOUND",
        )
    return submission


async def require_not_frozen(
    db: DB,
    access_token: str | None = Cookie(default=None),
) -> None:
    """Credential and account writes also stop while maintenance is down, so the maintenance backup stays consistent (issue #130). The role claim only exempts admins; auth stays below."""
    role = None
    if access_token:
        try:
            role = decode_token(access_token).get("role")
        except jwt.InvalidTokenError:
            role = None
    if role != "admin":
        await maintenance.ensure_teaching_allowed(db, code="ERR_MAINTENANCE_ACCOUNT_PAUSED")


async def get_agent_context(
    request: Request,
    db: DB,
    access_token: str | None = Cookie(default=None),
    authorization: str | None = Header(default=None, include_in_schema=False),
) -> AgentContext:
    """An agent token's verified context, for the agent-only `/agent/*` endpoints; a cookie session gets 401 there."""
    from app.services.agent_tokens import bearer_agent_token

    raw_agent = bearer_agent_token(authorization)
    if raw_agent is None:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "An agent token is required.",
            "ERR_AGENT_TOKEN_INVALID",
            {"WWW-Authenticate": "Bearer"},
        )
    return await _authenticate_agent(request, db, raw_agent, access_token)


# FastAPI's recommended dependency form; new signatures use these instead of `= Depends(...)` defaults.
CurrentTeacher = Annotated[Teacher, Depends(get_current_teacher)]
AdminTeacher = Annotated[Teacher, Depends(get_admin_teacher)]
TeachingTeacher = Annotated[Teacher, Depends(get_teaching_teacher)]
PendingTeacher = Annotated[PendingSession, Depends(get_pending_teacher)]
AgentSession = Annotated[AgentContext, Depends(get_agent_context)]
