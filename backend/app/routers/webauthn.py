"""Passkeys — /api/v1/webauthn/*. One of the three sign-in factors, and the only one that completes a sign-in alone: every ceremony requires user verification (`auth_policy.SELF_SUFFICIENT_FACTORS`). Registration needs a session; authentication does not (it is a first-position factor)."""
from __future__ import annotations

import base64
import json
import uuid
from typing import Annotated

import jwt
from fastapi import APIRouter, Cookie, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import (
    DB,
    PendingSession,
    PendingTeacher,
    require_not_frozen,
)
from app.errors import api_error
from app.middleware.rate_limit import limiter
from app.models.webauthn_credential import WebAuthnCredential
from app.schemas.auth import AuthResponse
from app.schemas.binary import decode_credential_id
from app.schemas.step_up import FactorChangeRequest
from app.schemas.webauthn import (
    AuthenticationOptionsRequest,
    AuthenticationVerifyRequest,
    CeremonyOptionsResponse,
    CredentialListResponse,
    CredentialSummary,
    RegistrationVerifyRequest,
)
from app.services import audit as audit_svc
from app.services import auth_policy, maintenance, pending_token
from app.services import webauthn as webauthn_svc
from app.services.account_lock import lock_current
from app.services.auth_session import (
    advance_sign_in,
    reissue_pending_headers,
    restart_as_only_session,
)
from app.services.jwt import decode_token, session_ended
from app.services.step_up import confirm_factor_change, must_confirm

_NOT_AUTHENTICATED = "Not authenticated."

router = APIRouter(prefix="/webauthn", tags=["webauthn"])


def _ceremony_detail(exc: Exception, fallback: str) -> str:
    """Our own ceremony messages as written; a library or database error never reaches the browser."""
    return str(exc) if isinstance(exc, webauthn_svc.CeremonyError) and str(exc) else fallback

# Listing is fine mid-sign-in; registering needs the finished sign-in or an account still enrolling, or one proven factor could add a passkey and then sign in with it alone.
_LIST_SCOPES = {"full", "enroll", "auth_pending"}
_REGISTER_SCOPES = {"full", "enroll"}


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode()


def _summary(credential: WebAuthnCredential) -> CredentialSummary:
    return CredentialSummary(
        credential_id_b64=_b64(credential.credential_id),
        nickname=credential.nickname,
        supports_prf=credential.supports_prf,
        prf_salt_b64=_b64(credential.prf_salt),
        created_at=credential.created_at,
        last_used_at=credential.last_used_at,
        legacy=webauthn_svc.is_legacy(credential),
    )


@router.post(
    "/register/options",
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("40/hour")
async def register_options(
    request: Request,
    db: DB,
    session: PendingTeacher,
    body: FactorChangeRequest | None = None,
) -> CeremonyOptionsResponse:
    """Options for adding a passkey. Reachable from enrollment as well as a session. An account that already has its factors confirms with one of them here, before the browser creates anything; the handle remembers it for `register_verify`."""
    if session.scope not in _REGISTER_SCOPES:
        raise api_error(status.HTTP_403_FORBIDDEN, _NOT_AUTHENTICATED, "ERR_STEP_NOT_ALLOWED")
    await lock_current(db, session.teacher)
    confirmed = await confirm_factor_change(db, request, session, body.confirmation if body else None)
    try:
        handle, options_json = await webauthn_svc.registration_options(
            db, session.teacher, request.headers.get("origin"), confirmed=confirmed
        )
    except webauthn_svc.LegacyAddressError as exc:
        raise api_error(status.HTTP_409_CONFLICT, str(exc), "ERR_PASSKEY_OLD_ADDRESS") from None
    return _options_response(handle, options_json)


@router.post(
    "/register/verify",
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("20/hour")
async def register_verify(
    body: RegistrationVerifyRequest,
    request: Request,
    db: DB,
    session: PendingTeacher,
) -> CredentialSummary:
    if session.scope not in _REGISTER_SCOPES:
        raise api_error(status.HTTP_403_FORBIDDEN, _NOT_AUTHENTICATED, "ERR_STEP_NOT_ALLOWED")
    await lock_current(db, session.teacher)
    try:
        credential = await webauthn_svc.verify_registration(
            db,
            session.teacher,
            body.handle,
            body.challenge_b64,
            body.credential_json,
            supports_prf=body.supports_prf,
            nickname=body.nickname,
            confirmed=await must_confirm(db, session),
        )
    except Exception as exc:  # noqa: BLE001 - every ceremony failure reads alike
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            _ceremony_detail(exc, "The passkey could not be registered."),
            "ERR_PASSKEY_FAILED",
        ) from None

    await audit_svc.log(db, request, session.teacher, "PASSKEY_REGISTERED")
    return _summary(credential)


@router.post("/login/options")
@limiter.limit("30/minute")
async def login_options(
    request: Request, body: AuthenticationOptionsRequest | None = None
) -> CeremonyOptionsResponse:
    """Options for a passkey sign-in. Unauthenticated and rate-limited: it allocates a challenge per call, and it takes no account identifier, so there is nothing here to probe with."""
    rp_id = webauthn_svc.rp_id_for_origin(request.headers.get("origin"))
    if body is not None and body.legacy:
        legacy = webauthn_svc.legacy_rp_id()
        if legacy is None:
            raise api_error(
                status.HTTP_400_BAD_REQUEST,
                "This server has no previous address.",
                "ERR_PASSKEY_FAILED",
            )
        rp_id = legacy
    handle, options_json = await webauthn_svc.authentication_options(rp_id)
    return _options_response(handle, options_json)


def _options_response(handle: str, options_json: str) -> CeremonyOptionsResponse:
    """A ceremony's options with their challenge pulled out for the client."""
    challenge = json.loads(options_json)["challenge"]
    return CeremonyOptionsResponse(handle=handle, challenge_b64=challenge, options_json=options_json)


async def _read_pending_cookie(db: AsyncSession, access_token: str | None) -> PendingSession | None:
    """The sign-in in progress a cookie carries; a stale or malformed cookie, or one from before the account's access was ended, means none."""
    if not access_token:
        return None
    try:
        payload = decode_token(access_token)
        teacher_id = uuid.UUID(str(payload.get("sub") or ""))
    except (jwt.InvalidTokenError, ValueError):
        return None
    scope = str(payload.get("scope", "full"))
    if scope not in {"auth_pending", "reset_pending"}:
        return None
    teacher = await auth_policy.teacher_by_id(db, teacher_id)
    if teacher is None or session_ended(payload, teacher.sessions_valid_from):
        return None
    amr = payload.get("amr") or []
    return PendingSession(
        teacher=teacher,
        scope=scope,
        amr=[str(f) for f in amr] if isinstance(amr, list) else [],
        jti=payload.get("jti"),
    )


@router.post("/login/verify")
@limiter.limit("10/minute;50/hour")
async def login_verify(
    body: AuthenticationVerifyRequest,
    request: Request,
    response: Response,
    db: DB,
    access_token: Annotated[str | None, Cookie()] = None,
) -> AuthResponse:
    """Present a passkey as a sign-in factor, first or second; on its own it satisfies the policy. The cookie is read directly, not via a dependency, because this must work with no session (passkey first) and with a sign-in part-way through (passkey second)."""
    pending = await _read_pending_cookie(db, access_token)

    if pending is not None and "passkey" in pending.amr:
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "That factor has already been used for this sign-in.",
            "ERR_FACTOR_ALREADY_PRESENTED",
        )

    if pending is not None and pending.scope == "auth_pending":
        # Before consuming, so a teacher refused for maintenance keeps the step (issue #130).
        await maintenance.ensure_sign_in_allowed(db, pending.teacher.role)

    if pending is not None and pending.jti and not await pending_token.consume(pending.jti):
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "This sign-in step has expired. Start again.",
            "ERR_STEP_EXPIRED",
        )

    try:
        credential = await webauthn_svc.verify_authentication(
            db, body.handle, body.challenge_b64, body.credential_json
        )
    except Exception as exc:  # noqa: BLE001 - every ceremony failure reads alike
        # As a second factor, a failed ceremony costs the attempt, not the consumed sign-in step.
        retry_headers: dict[str, str] = {}
        if pending is not None:
            retry_headers = await reissue_pending_headers(pending)
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            _ceremony_detail(exc, "The passkey could not be verified."),
            "ERR_PASSKEY_FAILED",
            retry_headers,
        ) from None

    teacher = await auth_policy.teacher_by_id(db, credential.teacher_id)
    if teacher is None:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "Unknown account.", "ERR_PASSKEY_FAILED")

    # The passkey must belong to the account this sign-in is for: else your password plus another account's passkey would run `advance_sign_in` with their teacher and your factors. A mismatch is an attack or stale cookie; restart.
    if pending is not None and pending.teacher.id != teacher.id:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "That passkey belongs to a different account. Start the sign-in again.",
            "ERR_PASSKEY_FAILED",
        )

    return await advance_sign_in(
        db,
        request,
        response,
        teacher,
        "passkey",
        pending.amr if pending else [],
        flow=pending.scope if pending else "auth_pending",
    )


@router.get("/credentials")
async def list_credentials(
    db: DB,
    session: PendingTeacher,
) -> CredentialListResponse:
    if session.scope not in _LIST_SCOPES:
        raise api_error(status.HTTP_403_FORBIDDEN, _NOT_AUTHENTICATED, "ERR_STEP_NOT_ALLOWED")
    rows = await webauthn_svc.list_credentials(db, session.teacher.id)
    return CredentialListResponse(
        credentials=[_summary(row) for row in rows]
    )


@router.delete(
    "/credentials/{credential_id_b64}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_not_frozen)],
)
async def delete_credential(
    credential_id_b64: str,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> None:
    """Remove a passkey. Refused when it would drop the account below two sign-in factors, or below its last means of decrypting its own data."""
    if session.scope != "full":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "A full session is required.",
            "ERR_MFA_REQUIRED",
        )

    teacher = session.teacher
    await lock_current(db, teacher)
    remaining = await webauthn_svc.list_credentials(db, teacher.id)
    reason: str | None = None
    if len(remaining) <= 1:
        _, reason = await auth_policy.may_remove_factor(db, teacher, "passkey")
    could_open = bool(await auth_policy.key_capable_factors(db, teacher))

    credential_id = decode_credential_id(credential_id_b64, "credential_id")
    if not await webauthn_svc.delete_credential(db, teacher.id, credential_id):
        raise api_error(status.HTTP_404_NOT_FOUND, "Passkey not found.", "ERR_PASSKEY_NOT_FOUND")
    # Checked after the delete for every passkey, not just the last: this one may hold the only usable wrap. Raising rolls the delete back.
    if reason is None and could_open and not await auth_policy.key_capable_factors(db, teacher):
        reason = "That is the only factor that can still decrypt this account's data."
    if reason is not None:
        raise api_error(status.HTTP_409_CONFLICT, reason, "ERR_LAST_FACTOR_PROTECTED")

    # A session earned with the removed passkey must not live on elsewhere (e.g. a lost phone); the caller keeps theirs.
    await restart_as_only_session(db, request, response, session)
    await audit_svc.log(db, request, teacher, "PASSKEY_REMOVED")
