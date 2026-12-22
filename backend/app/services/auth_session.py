"""Sign-in session mechanics: auth cookies, session and pending-token issue, the sign-in decision (`advance_sign_in`). Shared by the auth, mfa and webauthn routers."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any, Literal, TypedDict

import jwt
from fastapi import Request, Response, status
from sqlalchemy import Select, delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.dependencies import PendingSession
from app.errors import api_error
from app.models.refresh_token import RefreshToken
from app.models.teacher import Teacher
from app.schemas.auth import AuthResponse
from app.services import agent_tokens, auth_policy, login_throttle, maintenance, pending_token
from app.services import audit as audit_svc
from app.services.jwt import (
    access_token_ttl_seconds,
    create_access_token,
    create_refresh_token,
    decode_token,
)
from app.services.tokens import aware

# Cookie names
ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"

# Scoped to /auth, not /auth/refresh, so sign-out receives the token and can revoke it (issue #287).
REFRESH_COOKIE_PATH = "/api/v1/auth"
# Where older sessions keep their cookie; deleted wherever a refresh cookie is set or cleared, so each session moves over on its next rotation.
_LEGACY_REFRESH_COOKIE_PATH = "/api/v1/auth/refresh"


class _CookieFlags(TypedDict):
    httponly: bool
    secure: bool
    samesite: Literal["lax", "strict", "none"]


# Strict, because the API is on the frontend's site (api.<host> or PUBLIC_API_URL, issue #198): no other site can make the browser send these cookies.
_COOKIE_KWARGS: _CookieFlags = {"httponly": True, "secure": True, "samesite": "strict"}


def _delete_refresh_cookies(response: Response) -> None:
    """Delete the refresh cookie on its current and its legacy path, with the attributes it was set with."""
    for path in (REFRESH_COOKIE_PATH, _LEGACY_REFRESH_COOKIE_PATH):
        response.delete_cookie(REFRESH_COOKIE, path=path, **_COOKIE_KWARGS)


def _set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str,
    refresh_max_age: int,
) -> None:
    response.set_cookie(
        ACCESS_COOKIE,
        access_token,
        max_age=access_token_ttl_seconds("full"),
        **_COOKIE_KWARGS,
    )
    response.delete_cookie(REFRESH_COOKIE, path=_LEGACY_REFRESH_COOKIE_PATH, **_COOKIE_KWARGS)
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        max_age=refresh_max_age,
        path=REFRESH_COOKIE_PATH,
        **_COOKIE_KWARGS,
    )


def _set_pending_cookie(response: Response, token: str, scope: str) -> None:
    """Set the short-lived cookie for a sign-in that is not finished. No refresh cookie is issued (a half-authenticated session must not be renewable), and any older refresh cookie is cleared so it cannot be used to skip the remaining factor."""
    response.set_cookie(
        ACCESS_COOKIE,
        token,
        max_age=access_token_ttl_seconds(scope),
        **_COOKIE_KWARGS,
    )
    _delete_refresh_cookies(response)


def clear_auth_cookies(response: Response) -> None:
    """Clear both auth cookies. The delete repeats the attributes the cookie was set with: a browser may refuse a delete whose attributes differ, silently leaving the access cookie in place."""
    response.delete_cookie(ACCESS_COOKIE, path="/", **_COOKIE_KWARGS)
    _delete_refresh_cookies(response)


def auth_response(
    teacher: Teacher,
    outcome: Literal["ok", "factor_required", "enroll_required", "approval_pending"],
    amr: list[str],
    available: list[str] | None = None,
    access_expires_at: datetime | None = None,
) -> AuthResponse:
    return AuthResponse(
        id=teacher.id,
        email=teacher.email,
        role=teacher.role,
        status=outcome,
        satisfied=amr,
        available=available or [],
        access_expires_at=access_expires_at,
    )


async def issue_pending(response: Response, teacher: Teacher, scope: str, amr: list[str]) -> None:
    """Hand out the single-use token of an unfinished sign-in (*scope*) as the access cookie."""
    token = create_access_token(teacher.id, teacher.email, teacher.role, scope=scope, amr=amr)
    await pending_token.register(decode_token(token).get("jti"))
    _set_pending_cookie(response, token, scope)


def now_seconds() -> int:
    return int(datetime.now(tz=UTC).timestamp())


def session_expired(auth_time: int, now: int) -> bool:
    """True once the last full sign-in is older than the absolute cap (SESSION_MAX_DAYS)."""
    return now - auth_time > settings.SESSION_MAX_DAYS * 86400


def issue_session(
    db: AsyncSession,
    response: Response,
    teacher: Teacher,
    amr: list[str],
    auth_time: int | None = None,
) -> datetime:
    """Start a full session: access + refresh token, the revocable refresh row, both cookies; returns when the access token expires. *auth_time* is the full sign-in the session descends from (None: now, a fresh sign-in or a token from before the cap)."""
    now = now_seconds()
    changed_at = teacher.password_changed_at
    if changed_at is not None and int(aware(changed_at).timestamp()) > now:
        # The clock was set back since the change: this session is newer all the same (`predates_password_change`).
        teacher.password_changed_at = datetime.fromtimestamp(now, tz=UTC)
    started = now if auth_time is None else auth_time
    # The refresh window slides, the cap does not: the last refresh token ends with the cap.
    refresh_ttl = max(
        0,
        min(
            settings.REFRESH_TOKEN_TTL_DAYS * 86400,
            started + settings.SESSION_MAX_DAYS * 86400 - now,
        ),
    )
    access_token = create_access_token(
        teacher.id, teacher.email, teacher.role, scope="full", amr=amr, auth_time=started
    )
    refresh_jwt, jti = create_refresh_token(
        teacher.id,
        teacher.email,
        teacher.role,
        amr=amr,
        auth_time=started,
        ttl_seconds=refresh_ttl,
    )
    db.add(
        RefreshToken(
            jti=jti,
            teacher_id=teacher.id,
            expires_at=datetime.fromtimestamp(decode_token(refresh_jwt)["exp"], tz=UTC),
        )
    )
    _set_auth_cookies(response, access_token, refresh_jwt, refresh_max_age=refresh_ttl)
    return datetime.fromtimestamp(decode_token(access_token)["exp"], tz=UTC)


def account_lock(teacher_id: uuid.UUID) -> Select[uuid.UUID]:
    """Row lock on the account that leaves inserts referencing it free (FOR NO KEY UPDATE)."""
    return select(Teacher.id).where(Teacher.id == teacher_id).with_for_update(key_share=True)


async def lock_account(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Serialise session rotation and ending access per account until the commit. Always taken before the other rows of the account, so two requests cannot wait for each other."""
    await db.execute(account_lock(teacher_id))


async def end_all_access(
    db: AsyncSession,
    teacher: Teacher,
    request: Request | None = None,
    *,
    actor: Teacher | None = None,
) -> None:
    """End every session and AI-agent token of an account. The refresh rows are deleted, not marked revoked: a marked one counts as reuse when its device refreshes later, which would end the sessions started since. *actor* is the admin who did it for the account."""
    await lock_account(db, teacher.id)
    await db.execute(delete(RefreshToken).where(RefreshToken.teacher_id == teacher.id))
    if await agent_tokens.revoke(db, teacher.id):
        await audit_svc.write(
            db,
            teacher_id=(actor or teacher).id,
            teacher_email=(actor or teacher).email,
            action="AGENT_TOKEN_REVOKED",
            target_id=str(teacher.id) if actor else None,
            request_ip=audit_svc.client_ip(request) if request else None,
        )


async def restart_as_only_session(
    db: AsyncSession, request: Request, response: Response, session: PendingSession
) -> datetime:
    """`end_all_access`, then re-issue the caller's session: after a password or factor change no other device or agent keeps access, the caller does."""
    await end_all_access(db, session.teacher, request)
    return issue_session(db, response, session.teacher, session.amr, session.auth_time)


async def revoke_presented_refresh(db: AsyncSession, refresh_token: str | None) -> None:
    """Revoke the refresh token a request carries, if it is well-formed. Best effort: the revocation is authenticated by the token itself."""
    payload = refresh_claims(refresh_token)
    if payload is None:
        return
    await db.execute(
        update(RefreshToken).where(RefreshToken.jti == payload["jti"]).values(revoked=True)
    )


async def advance_sign_in(
    db: AsyncSession,
    request: Request,
    response: Response,
    teacher: Teacher,
    factor: str,
    already_presented: list[str],
    *,
    flow: str = "auth_pending",
) -> AuthResponse:
    """Record that *factor* was proven and decide the session; the sign-in rule lives only here. Outcomes: `enroll` token (<2 factors enrolled); full session + refresh cookie + LOGIN audit (passkey or two distinct factors); else `auth_pending` plus the factors that may come next."""
    amr = sorted({*already_presented, factor})
    await lock_account(db, teacher.id)
    # A new sign-in replaces the session this browser may still hold: every outcome below drops its cookie, so its row must not stay valid either.
    await revoke_presented_refresh(db, request.cookies.get(REFRESH_COOKIE))

    # An account no admin has approved yet holds no token of any kind: not a session, not an enrollment token, not a reset. Answered only now that a factor was proven, so it tells nothing to someone who merely knows the address.
    if teacher.approved_at is None:
        clear_auth_cookies(response)
        return auth_response(teacher, "approval_pending", amr)

    # Factor activity for the security page, recorded here because every proven factor passes through; a passkey's own timestamp is written by the WebAuthn service (it knows *which* credential answered).
    if factor == "password":
        teacher.password_last_used_at = datetime.now(tz=UTC)

    if flow == "reset_pending":
        # A reset collects its factors and then sets a password. It must never hand out a session on the way: the account is mid-reset, and the teacher has not yet proven they can choose its new password.
        await issue_pending(response, teacher, "reset_pending", amr)
        return auth_response(
            teacher,
            "ok" if auth_policy.satisfies(amr) else "factor_required",
            amr,
            await auth_policy.remaining_factors(db, teacher, amr),
        )

    if not await auth_policy.is_enrollment_complete(db, teacher):
        await issue_pending(response, teacher, "enroll", amr)
        return auth_response(teacher, "enroll_required", amr)

    if not auth_policy.satisfies(amr):
        await issue_pending(response, teacher, "auth_pending", amr)
        return auth_response(
            teacher,
            "factor_required",
            amr,
            await auth_policy.remaining_factors(db, teacher, amr),
        )

    # Maintenance (issue #130): no new session after the second reminder; only here, after a proven factor, so it reveals nothing about the address. Admins pass to end the window.
    await maintenance.ensure_sign_in_allowed(db, teacher.role)
    await login_throttle.register_success(db, teacher.email, teacher, session_issued=True)

    access_expires_at = issue_session(db, response, teacher, amr)
    await audit_svc.log(db, request, teacher, "LOGIN")
    return auth_response(teacher, "ok", amr, access_expires_at=access_expires_at)


def refresh_claims(refresh_token: str | None) -> dict[str, Any] | None:
    """The claims of a well-formed, unexpired refresh token that names its `jti`, else None."""
    if not refresh_token:
        return None
    try:
        payload = decode_token(refresh_token)
    except jwt.InvalidTokenError:
        return None
    if payload.get("type") != "refresh" or not payload.get("jti"):
        return None
    return payload


async def require_pending(
    db: AsyncSession, session: PendingSession, *, allow_scopes: set[str]
) -> None:
    """Reject a pending token that is the wrong kind, or already spent. Consuming the token makes it single-use, so it happens here, but only *after* the scope check. The caller hands out a fresh one when the factor is wrong (`_reject_factor`)."""
    if session.scope not in allow_scopes:
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Start the sign-in again.",
            "ERR_FACTOR_REQUIRED",
        )
    if session.scope == "auth_pending":
        # Before consuming, so a teacher refused for maintenance keeps the step (issue #130).
        await maintenance.ensure_sign_in_allowed(db, session.teacher.role)
    if not await pending_token.consume(session.jti):
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "This sign-in step has expired. Start again.",
            "ERR_STEP_EXPIRED",
        )


async def reissue_pending_headers(session: PendingSession) -> dict[str, str]:
    """Headers that reissue an equivalent pending token after a rejected factor. A typo must cost an attempt, not the single-use step. Headers, not `Response` cookies, since FastAPI drops those on a raised `HTTPException`. Only the access cookie is reissued."""
    token = create_access_token(
        session.teacher.id,
        session.teacher.email,
        session.teacher.role,
        scope=session.scope,
        amr=session.amr,
    )
    await pending_token.register(decode_token(token).get("jti"))

    carrier = Response()
    carrier.set_cookie(
        ACCESS_COOKIE,
        token,
        max_age=access_token_ttl_seconds(session.scope),
        **_COOKIE_KWARGS,
    )
    return {"set-cookie": carrier.headers["set-cookie"]}
