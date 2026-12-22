"""MFA enrollment — /api/v1/mfa/*. Reachable from a half-finished sign-in as well as a full session: an account with fewer than two factors holds an ``enroll``-scoped token that reaches nothing else, so enrollment has to work from there."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select

from app.dependencies import (
    DB,
    PendingSession,
    PendingTeacher,
    require_not_frozen,
)
from app.errors import api_error
from app.middleware.rate_limit import limiter
from app.models.key_envelope import KeyEnvelope
from app.schemas.mfa import (
    MfaBackupCodesResponse,
    MfaEnrollResponse,
    MfaStatusResponse,
    TotpConfirmRequest,
)
from app.schemas.step_up import FactorChangeRequest
from app.services import audit as audit_svc
from app.services import auth_policy
from app.services import mfa as mfa_svc
from app.services.account_lock import lock_current
from app.services.auth_session import restart_as_only_session
from app.services.step_up import confirm_factor_change

router = APIRouter(prefix="/mfa", tags=["mfa"])

# Read-only status is fine mid-sign-in; adding a factor needs the finished sign-in or an account still enrolling, or one proven factor could enroll its own second one.
_STATUS_SCOPES = {"full", "enroll", "auth_pending"}
_ENROLL_SCOPES = {"full", "enroll"}


def _require_enrollment_scope(
    session: PendingSession, scopes: set[str] = _ENROLL_SCOPES
) -> None:
    if session.scope not in scopes:
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Not authenticated for enrollment.",
            "ERR_STEP_NOT_ALLOWED",
        )


@router.get("/status")
async def mfa_status(
    db: DB,
    session: PendingTeacher,
) -> MfaStatusResponse:
    """What this account has enrolled, whether that is enough to sign in, and per-factor details for the security page. Only about the *authenticated* account, so it is no profile oracle for an email."""
    _require_enrollment_scope(session, _STATUS_SCOPES)
    teacher = session.teacher
    enrolled = await auth_policy.enrolled_factors(db, teacher)
    capable = await auth_policy.key_capable_factors(db, teacher)

    credential = await mfa_svc.get_credential(db, teacher.id)
    recovery = await db.execute(
        select(KeyEnvelope.created_at).where(
            KeyEnvelope.teacher_id == teacher.id,
            KeyEnvelope.kind == "recovery",
            KeyEnvelope.invalidated_at.is_(None),
        )
    )
    recovery_created_at = recovery.scalars().first()

    return MfaStatusResponse(
        enrolled=sorted(enrolled),
        key_capable=sorted(capable),
        required_factor_count=auth_policy.REQUIRED_FACTOR_COUNT,
        complete=len(enrolled) >= auth_policy.REQUIRED_FACTOR_COUNT,
        remaining_backup_codes=await mfa_svc.remaining_backup_codes(db, teacher.id),
        has_recovery_code=recovery_created_at is not None,
        recovery_created_at=recovery_created_at,
        password_changed_at=teacher.password_changed_at,
        password_last_used_at=teacher.password_last_used_at,
        totp_created_at=credential.confirmed_at if credential is not None else None,
        totp_last_used_at=credential.last_used_at if credential is not None else None,
    )


@router.post(
    "/totp/enroll",
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("10/hour")
async def enroll_totp(
    request: Request,
    db: DB,
    session: PendingTeacher,
) -> MfaEnrollResponse:
    """Start an authenticator enrollment. The secret is returned once, in the `otpauth://` URI, and never again: re-serving it would let anyone holding a session clone the second factor, while a lost setup just starts over."""
    _require_enrollment_scope(session)
    await lock_current(db, session.teacher)
    try:
        uri = await mfa_svc.start_enrollment(db, session.teacher)
    except ValueError as exc:
        raise api_error(status.HTTP_409_CONFLICT, str(exc), "ERR_MFA_ALREADY_ENROLLED") from None
    return MfaEnrollResponse(otpauth_uri=uri)


@router.post(
    "/totp/confirm",
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("40/hour")
async def confirm_totp(
    body: TotpConfirmRequest,
    request: Request,
    db: DB,
    session: PendingTeacher,
) -> MfaBackupCodesResponse:
    """Prove the authenticator works, which is what makes it count as a factor. Returns the backup codes once. They are the way back when the phone is lost, and they stand in for this factor rather than adding a third. An account that already has its factors confirms with one of them."""
    _require_enrollment_scope(session)
    teacher = session.teacher
    await lock_current(db, teacher)

    # The new code first, so a typo is answered before another factor is asked for or spent.
    step = await mfa_svc.enrollment_step(db, teacher, body.code)
    if step is not None:
        await confirm_factor_change(db, request, session, body.confirmation)
    if step is None or not await mfa_svc.confirm_enrollment(db, teacher, step):
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "Invalid authentication code.",
            "ERR_MFA_INVALID_CODE",
        )

    codes = await mfa_svc.issue_backup_codes(db, teacher)
    await audit_svc.log(db, request, teacher, "MFA_ENROLLED")
    return MfaBackupCodesResponse(backup_codes=codes)


@router.post(
    "/backup-codes/regenerate",
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("20/hour")
async def regenerate_backup_codes(
    request: Request,
    db: DB,
    session: PendingTeacher,
    body: FactorChangeRequest | None = None,
) -> MfaBackupCodesResponse:
    """Replace the backup codes, confirmed with a second factor. The previous set stops working immediately."""
    if session.scope != "full":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "A full session is required.",
            "ERR_MFA_REQUIRED",
        )
    await lock_current(db, session.teacher)
    await confirm_factor_change(db, request, session, body.confirmation if body else None)
    codes = await mfa_svc.issue_backup_codes(db, session.teacher)
    return MfaBackupCodesResponse(backup_codes=codes)


@router.delete(
    "/totp",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_not_frozen)],
)
async def disable_totp(
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> None:
    """Remove the authenticator, refused if it would drop the account below two sign-in factors or below its last means of decrypting its own data. That guard makes "any two of three" safe."""
    if session.scope != "full":
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "A full session is required.",
            "ERR_MFA_REQUIRED",
        )

    teacher = session.teacher
    await lock_current(db, teacher)
    allowed, reason = await auth_policy.may_remove_factor(db, teacher, "totp")
    if not allowed:
        raise api_error(
            status.HTTP_409_CONFLICT,
            reason or "That factor cannot be removed.",
            "ERR_LAST_FACTOR_PROTECTED",
        )

    await mfa_svc.disable(db, teacher.id)
    # A session earned with the removed factor must not live on elsewhere (e.g. a lost phone); the caller keeps theirs.
    await restart_as_only_session(db, request, response, session)
    await audit_svc.log(db, request, teacher, "MFA_DISABLED")
