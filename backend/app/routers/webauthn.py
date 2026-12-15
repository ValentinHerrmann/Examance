"""Passkeys — /api/v1/webauthn/*. One of the three sign-in factors, and the only one that completes a sign-in alone: every ceremony requires user verification (`auth_policy.SELF_SUFFICIENT_FACTORS`). Registration needs a session; authentication does not (it is a first-position factor)."""
from __future__ import annotations

import base64
import json
import uuid
from typing import Annotated

import jwt
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import (
    DB,
    PendingSession,
    PendingTeacher,
    require_not_frozen,
)
from app.middleware.rate_limit import limiter
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.routers.auth import advance_sign_in, reissue_pending_headers, restart_as_only_session
from app.schemas.auth import AuthResponse
from app.schemas.binary import decode_credential_id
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
from app.services.jwt import decode_token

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
@limiter.limit("20/hour")
async def register_options(
    request: Request,
    db: DB,
    session: PendingTeacher,
) -> CeremonyOptionsResponse:
    """Options for adding a passkey. Reachable from enrollment as well as a session."""
    if session.scope not in _REGISTER_SCOPES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_NOT_AUTHENTICATED,
            headers={"code": "ERR_UNAUTHORIZED"},
        )
    try:
        handle, options_json = await webauthn_svc.registration_options(
            db, session.teacher, request.headers.get("origin")
        )
    except webauthn_svc.LegacyAddressError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
            headers={"code": "ERR_PASSKEY_OLD_ADDRESS"},
        ) from None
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
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_NOT_AUTHENTICATED,
            headers={"code": "ERR_UNAUTHORIZED"},
        )
    try:
        credential = await webauthn_svc.verify_registration(
            db,
            session.teacher,
            body.handle,
            body.challenge_b64,
            body.credential_json,
            supports_prf=body.supports_prf,
            nickname=body.nickname,
        )
    except Exception as exc:  # noqa: BLE001 - every ceremony failure reads alike
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_ceremony_detail(exc, "The passkey could not be registered."),
            headers={"code": "ERR_PASSKEY_FAILED"},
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
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This server has no previous address.",
                headers={"code": "ERR_PASSKEY_FAILED"},
            )
        rp_id = legacy
    handle, options_json = await webauthn_svc.authentication_options(rp_id)
    return _options_response(handle, options_json)


def _options_response(handle: str, options_json: str) -> CeremonyOptionsResponse:
    """A ceremony's options with their challenge pulled out for the client."""
    challenge = json.loads(options_json)["challenge"]
    return CeremonyOptionsResponse(handle=handle, challenge_b64=challenge, options_json=options_json)


def _read_pending_cookie(
    access_token: str | None,
) -> tuple[list[str], str, str | None, str | None]:
    """The sign-in in progress a cookie carries as (factors so far, flow, jti, subject); a stale or malformed cookie means none."""
    already: list[str] = []
    flow = "auth_pending"
    pending_jti: str | None = None
    pending_subject: str | None = None
    if access_token:
        try:
            payload = decode_token(access_token)
            scope = str(payload.get("scope", "full"))
            if scope in {"auth_pending", "reset_pending"}:
                amr = payload.get("amr") or []
                already = [str(f) for f in amr] if isinstance(amr, list) else []
                flow = scope
                pending_jti = payload.get("jti")
                pending_subject = str(payload.get("sub") or "")
        except jwt.InvalidTokenError:
            # A stale or malformed cookie simply means "no sign-in in progress".
            already = []
    return already, flow, pending_jti, pending_subject


async def _pending_teacher(db: AsyncSession, subject: str | None) -> Teacher | None:
    if not subject:
        return None
    try:
        return await auth_policy.teacher_by_id(db, uuid.UUID(subject))
    except ValueError:
        return None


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
    already, flow, pending_jti, pending_subject = _read_pending_cookie(access_token)

    if "passkey" in already:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That factor has already been used for this sign-in.",
            headers={"code": "ERR_FACTOR_ALREADY_PRESENTED"},
        )

    pending_teacher = await _pending_teacher(db, pending_subject)
    if pending_teacher is not None and flow == "auth_pending":
        # Before consuming, so a teacher refused for maintenance keeps the step (issue #130).
        await maintenance.ensure_sign_in_allowed(db, pending_teacher.role)

    if pending_jti is not None and not await pending_token.consume(pending_jti):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This sign-in step has expired. Start again.",
            headers={"code": "ERR_FACTOR_REQUIRED"},
        )

    try:
        credential = await webauthn_svc.verify_authentication(
            db, body.handle, body.challenge_b64, body.credential_json
        )
    except Exception as exc:  # noqa: BLE001 - every ceremony failure reads alike
        # As a second factor, a failed ceremony costs the attempt, not the consumed sign-in step.
        retry_headers: dict[str, str] = {}
        if pending_jti is not None and pending_teacher is not None:
            retry_headers = await reissue_pending_headers(
                PendingSession(teacher=pending_teacher, scope=flow, amr=already, jti=None)
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_ceremony_detail(exc, "The passkey could not be verified."),
            headers={"code": "ERR_PASSKEY_FAILED", **retry_headers},
        ) from None

    teacher = await auth_policy.teacher_by_id(db, credential.teacher_id)
    if teacher is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unknown account.",
            headers={"code": "ERR_PASSKEY_FAILED"},
        )

    # The passkey must belong to the account this sign-in is for: else your password plus another account's passkey would run `advance_sign_in` with their teacher and your factors. A mismatch is an attack or stale cookie; restart.
    if pending_subject and pending_subject != str(teacher.id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="That passkey belongs to a different account. Start the sign-in again.",
            headers={"code": "ERR_PASSKEY_FAILED"},
        )

    return await advance_sign_in(
        db, request, response, teacher, "passkey", already, flow=flow
    )


@router.get("/credentials")
async def list_credentials(
    db: DB,
    session: PendingTeacher,
) -> CredentialListResponse:
    if session.scope not in _LIST_SCOPES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_NOT_AUTHENTICATED,
            headers={"code": "ERR_UNAUTHORIZED"},
        )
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
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A full session is required.",
            headers={"code": "ERR_MFA_REQUIRED"},
        )

    teacher = session.teacher
    remaining = await webauthn_svc.list_credentials(db, teacher.id)
    reason: str | None = None
    if len(remaining) <= 1:
        _, reason = await auth_policy.may_remove_factor(db, teacher, "passkey")
    could_open = bool(await auth_policy.key_capable_factors(db, teacher))

    credential_id = decode_credential_id(credential_id_b64, "credential_id")
    if not await webauthn_svc.delete_credential(db, teacher.id, credential_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey not found.")
    # Checked after the delete for every passkey, not just the last: this one may hold the only usable wrap. Raising rolls the delete back.
    if reason is None and could_open and not await auth_policy.key_capable_factors(db, teacher):
        reason = "That is the only factor that can still decrypt this account's data."
    if reason is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=reason,
            headers={"code": "ERR_LAST_FACTOR_PROTECTED"},
        )

    # A session earned with the removed passkey must not live on elsewhere (e.g. a lost phone); the caller keeps theirs.
    await restart_as_only_session(db, response, session)
    await audit_svc.log(db, request, teacher, "PASSKEY_REMOVED")
