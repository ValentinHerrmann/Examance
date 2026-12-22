"""Signed-in session: factors, login, refresh, logout, change-password — /api/v1/auth/*"""
from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, NoReturn

from fastapi import (
    APIRouter,
    Cookie,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import (
    DB,
    PendingSession,
    PendingTeacher,
    require_not_frozen,
)
from app.errors import api_error
from app.middleware.rate_limit import limiter
from app.models.refresh_token import RefreshToken
from app.models.teacher import Teacher
from app.schemas.auth import (
    AuthResponse,
    BackupCodeRequest,
    ChangePasswordRequest,
    LoginRequest,
    PasswordFactorRequest,
    TotpFactorRequest,
)
from app.services import audit as audit_svc
from app.services import auth_policy, login_throttle
from app.services import mfa as mfa_svc
from app.services.account_lock import lock_account, lock_current
from app.services.auth_session import (
    advance_sign_in,
    auth_response,
    clear_auth_cookies,
    end_all_access,
    issue_pending,
    issue_session,
    now_seconds,
    refresh_claims,
    reissue_pending_headers,
    require_pending,
    restart_as_only_session,
    revoke_presented_refresh,
    session_expired,
)
from app.services.crypto import hash_password_async, needs_rehash, verify_password_async
from app.services.jwt import session_ended
from app.services.key_envelope import invalidate_password_wrap, replace_envelope_set
from app.services.password_reset import drop_unused_reset_links
from app.services.step_up import confirmation_required
from app.services.tokens import rowcount

router = APIRouter()

@router.post(
    "/change-password",
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("5/hour")
async def change_password(
    body: ChangePasswordRequest,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> dict[str, str]:
    """Change the password of a signed-in account, keeping the session. The client re-wraps the data key; wrap and password go in one transaction so they never diverge. The current password uses the `/auth/login` throttle, else this is a cooloff-free oracle."""
    if session.scope != "full":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "A full session is required.",
            "ERR_MFA_REQUIRED",
        )

    teacher = session.teacher
    normalized_email = teacher.email.strip().lower()
    await login_throttle.assert_not_locked(normalized_email, teacher)

    if not await verify_password_async(body.current_password, teacher.password_hash):
        await login_throttle.register_failure(db, normalized_email, teacher)
        await audit_svc.log(db, request, teacher, "LOGIN_FAILED")
        await db.commit()
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "That is not your current password.",
            "ERR_INVALID_CREDENTIALS",
        )

    await login_throttle.register_success(db, normalized_email, teacher)

    password_hash = await hash_password_async(body.new_password)
    await lock_current(db, teacher)
    teacher.password_hash = password_hash
    teacher.password_changed_at = datetime.now(tz=UTC)

    if body.envelope is not None:
        # The current password alone replaces only its own copy: the data key and the recovery code need `PUT /keys/envelopes`.
        await replace_envelope_set(
            db, teacher, body.envelope, before_key_change=_refuse_key_change
        )
    else:
        # No re-wrap arrived, so the stored wrap no longer opens under this password and the server has never seen the key. Marking it stale sends the teacher to the recovery code instead of a vault that silently reads as empty.
        await invalidate_password_wrap(db, teacher.id)

    await drop_unused_reset_links(db, teacher.id)
    # No token that predates the password change survives, the caller's included (it is re-issued).
    access_expires_at = await restart_as_only_session(db, request, response, session)
    await audit_svc.log(db, request, teacher, "PASSWORD_CHANGED")

    return {"message": "Password changed.", "access_expires_at": access_expires_at.isoformat()}


# Async without await on purpose: `replace_envelope_set` awaits its callback.
async def _refuse_key_change() -> NoReturn:  # NOSONAR(S7503)
    raise confirmation_required()


def _factor_already_presented() -> HTTPException:
    """Presenting a factor twice is a mistake to correct, not a sign-in to end."""
    return api_error(
        status.HTTP_400_BAD_REQUEST,
        "That factor has already been used for this sign-in.",
        "ERR_FACTOR_ALREADY_PRESENTED",
    )


async def _reject_factor(
    db: AsyncSession,
    request: Request,
    session: PendingSession,
    *,
    detail: str,
    code: str,
    second_factor: bool = False,
    count: bool = True,
    audit: bool = True,
) -> NoReturn:
    """401 for a refused factor, with a fresh pending token: a typo costs an attempt, not the step. Committed before the raise: `get_db` rolls back on an exception, taking the failure count and the audit row with it. *count*/*audit* off = not a guess (a replayed code) or not audited."""
    teacher = session.teacher
    if count:
        await login_throttle.register_failure(
            db, teacher.email, teacher, second_factor=second_factor
        )
    if audit:
        await audit_svc.log(db, request, teacher, "LOGIN_FAILED")
    retry_headers = await reissue_pending_headers(session)
    await db.commit()
    raise api_error(status.HTTP_401_UNAUTHORIZED, detail, code, retry_headers)


async def _upgrade_hash(db: DB, teacher: Teacher, stored_hash: str, password: str) -> None:
    """Store an accepted password under the current hash settings, unless it was changed or blocked meanwhile."""
    if not needs_rehash(stored_hash):
        return
    password_hash = await hash_password_async(password)
    await lock_current(db, teacher)
    teacher.password_hash = password_hash


@router.post("/factor/password")
@limiter.limit("10/minute;50/hour")
async def factor_password(
    body: PasswordFactorRequest,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> AuthResponse:
    """Present the password as the *second* factor (`/auth/login` can only open a sign-in). The account comes from the pending token; taking an email here would make the second step an account-existence probe. Not reachable in the reset flow (the emailed token stands in)."""
    # Scope before anything else, so the reset refusal is about the flow rather than about a reset token happening to carry `password` in its amr.
    if session.scope != "auth_pending":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "The password cannot be used as a factor here.",
            "ERR_FACTOR_REQUIRED",
        )
    # Checked before the token is consumed (see `_factor_already_presented`).
    if "password" in session.amr:
        raise _factor_already_presented()
    await require_pending(db, session, allow_scopes={"auth_pending"})

    teacher = session.teacher
    await login_throttle.assert_not_locked(teacher.email, teacher)

    stored_hash = teacher.password_hash
    if stored_hash is None or not await verify_password_async(body.password, stored_hash):
        await _reject_factor(
            db, request, session, detail="Invalid credentials.", code="ERR_INVALID_CREDENTIALS"
        )

    await login_throttle.register_success(db, teacher.email, teacher)
    await _upgrade_hash(db, teacher, stored_hash, body.password)

    return await advance_sign_in(
        db, request, response, teacher, "password", session.amr, flow=session.scope
    )


@router.post("/factor/totp")
@limiter.limit("10/minute;50/hour")
async def factor_totp(
    body: TotpFactorRequest,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> AuthResponse:
    """Present an authenticator code as the second factor. Second position only: a TOTP code does not identify an account, so accepting it first would need an email alongside it, a probe for which addresses have accounts."""
    if "totp" in session.amr:
        raise _factor_already_presented()
    await require_pending(db, session, allow_scopes={"auth_pending", "reset_pending"})

    teacher = session.teacher
    await login_throttle.assert_not_locked(teacher.email, teacher)

    outcome = await mfa_svc.verify_totp(db, teacher, body.code)

    if outcome == "replayed":
        # Genuine code whose window is already spent (e.g. right after a password reset took one). Not a guess: it costs no attempt and no audit row, only a wait.
        await _reject_factor(
            db,
            request,
            session,
            detail="That code has already been used. Wait for the next one.",
            code="ERR_MFA_CODE_ALREADY_USED",
            count=False,
            audit=False,
        )

    if outcome != "ok":
        await _reject_factor(
            db,
            request,
            session,
            detail="Invalid authentication code.",
            code="ERR_MFA_INVALID_CODE",
            second_factor=True,
        )

    return await advance_sign_in(
        db, request, response, teacher, "totp", session.amr, flow=session.scope
    )


@router.post("/factor/backup-code")
@limiter.limit("10/minute;50/hour")
async def factor_backup_code(
    body: BackupCodeRequest,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> AuthResponse:
    """Spend a backup code in place of the authenticator. It counts as the ``totp`` factor, so it cannot be paired with a TOTP code to make up two: it stands in for that factor rather than adding one."""
    if "totp" in session.amr:
        raise _factor_already_presented()
    await require_pending(db, session, allow_scopes={"auth_pending", "reset_pending"})

    teacher = session.teacher
    await login_throttle.assert_not_locked(teacher.email, teacher)

    if not await mfa_svc.consume_backup_code(db, teacher, body.code):
        await _reject_factor(
            db,
            request,
            session,
            detail="Invalid authentication code.",
            code="ERR_MFA_INVALID_CODE",
            second_factor=True,
            audit=False,
        )

    return await advance_sign_in(
        db, request, response, teacher, "totp", session.amr, flow=session.scope
    )


@router.post("/login")
@limiter.limit("10/minute;50/hour")
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    db: DB,
) -> AuthResponse:
    """Verify credentials, set httpOnly access + refresh cookies. Response body contains only { email, role } — never the token value."""
    normalized_email = body.email.strip().lower()
    result = await db.execute(select(Teacher).where(func.lower(Teacher.email) == normalized_email))
    teacher = result.scalar_one_or_none()

    # Rejects a locked account before any password work is done. Runs for unknown emails too, so a locked and an unknown account cost the same.
    await login_throttle.assert_not_locked(normalized_email, teacher)

    stored_hash = teacher.password_hash if teacher else None
    # Runs Argon2 for unknown accounts too (dummy hash), so both cost the same.
    password_ok = await verify_password_async(body.password, stored_hash)

    if not teacher or stored_hash is None or not password_ok:
        # An account without a password answers exactly like a wrong password: a distinct response would tell an unauthenticated caller which addresses have accounts (the "not set a password yet" hint belongs in the reset mail).
        cooloff = await login_throttle.register_failure(db, normalized_email, teacher)
        if teacher is not None:
            # Only for accounts that exist: audit_log.teacher_email is NOT NULL, and a row per attacker-supplied address makes the log unbounded.
            await audit_svc.log(db, request, teacher, "LOGIN_FAILED")
            if cooloff is not None:
                await audit_svc.log(db, request, teacher, "ACCOUNT_LOCKED")
        # get_db rolls back on an exception, so the lock mirror and the audit row have to be committed before the 401 is raised or neither survives.
        await db.commit()
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "Invalid credentials.",
            "ERR_INVALID_CREDENTIALS",
        )

    await login_throttle.register_success(db, normalized_email, teacher)

    await _upgrade_hash(db, teacher, stored_hash, body.password)

    return await advance_sign_in(db, request, response, teacher, "password", [])


@router.post("/refresh")
@limiter.limit("30/minute")
async def refresh(
    request: Request,  # Required by slowapi for rate limiting
    response: Response,
    db: DB,
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> AuthResponse:
    """Issue new access + refresh cookies, revoke the old refresh token. Detects concurrent use (token theft) if the token is already revoked."""
    credentials_exc = api_error(
        status.HTTP_401_UNAUTHORIZED,
        "Session expired. Please log in again.",
        "ERR_UNAUTHORIZED",
    )
    payload = refresh_claims(refresh_token)
    if payload is None:
        raise credentials_exc
    jti = payload["jti"]
    # A token from before the cap has no auth_time; its cap counts from now, so the deploy signs nobody out.
    claimed_auth_time = payload.get("auth_time")
    auth_time = claimed_auth_time if isinstance(claimed_auth_time, int) else now_seconds()
    if session_expired(auth_time, now_seconds()):
        raise credentials_exc

    result = await db.execute(select(RefreshToken).where(RefreshToken.jti == jti))
    rt = result.scalar_one_or_none()
    if rt is None:
        raise credentials_exc
    await lock_account(db, rt.teacher_id)
    teacher = await db.get(Teacher, rt.teacher_id)
    if (
        teacher is None
        or teacher.approved_at is None
        or session_ended(payload, teacher.sessions_valid_from)
    ):
        raise credentials_exc
    # Claim it in one conditional UPDATE, so of two concurrent uses only one rotates. A token that was already rotated is presented again: possible theft, so all access ends.
    claimed = await db.execute(
        update(RefreshToken)
        .where(RefreshToken.jti == jti, RefreshToken.revoked.is_(False))
        .values(revoked=True)
    )
    if rowcount(claimed) != 1:
        # A row deleted since the read above was ended on purpose (`end_all_access`), not reused.
        if await db.scalar(select(RefreshToken.jti).where(RefreshToken.jti == jti)) is not None:
            await end_all_access(db, teacher, request)
            # get_db rolls back on the 401 below; the revocation must survive it.
            await db.commit()
        raise credentials_exc

    # Re-check the policy, never trust the token: a refresh cookie must not upgrade a half-finished sign-in to a full session. The `amr` travels on the refresh token; an account whose factors were reset since fails closed into enrollment.
    amr = payload.get("amr") or []
    if not isinstance(amr, list):
        amr = []
    amr = [str(factor) for factor in amr]

    if not await auth_policy.is_enrollment_complete(db, teacher):
        scope = "enroll"
    elif auth_policy.satisfies(amr):
        scope = "full"
    else:
        scope = "auth_pending"

    if scope != "full":
        await issue_pending(response, teacher, scope, amr)
        return auth_response(
            teacher,
            "enroll_required" if scope == "enroll" else "factor_required",
            amr,
            [] if scope == "enroll" else await auth_policy.remaining_factors(db, teacher, amr),
        )

    access_expires_at = issue_session(db, response, teacher, amr, auth_time)
    return auth_response(teacher, "ok", amr, access_expires_at=access_expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    response: Response,
    db: DB,
    refresh_token: Annotated[str | None, Cookie()] = None,
) -> None:
    """Clear auth cookies and revoke the refresh token. Deliberately needs no session, so a teacher with a half-finished or expired sign-in can still clear their cookies. The revocation is authenticated by the refresh token itself."""
    await revoke_presented_refresh(db, refresh_token)
    clear_auth_cookies(response)
