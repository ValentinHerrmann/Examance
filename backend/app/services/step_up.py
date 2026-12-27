"""Fresh factor confirmation for sensitive actions of a signed-in account (agent tokens, issue #361; replacing the data key, the recovery code or the backup codes, adding a factor). One factor is proven again inside the request; failures count toward the sign-in throttle. Answers 403, never 401: the app reads a 401 outside /auth as an expired session."""
from __future__ import annotations

import time
from typing import NoReturn

from fastapi import HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import PendingSession
from app.errors import api_error
from app.models.teacher import Teacher
from app.schemas.step_up import FactorConfirmation
from app.services import audit as audit_svc
from app.services import auth_policy, login_throttle
from app.services import mfa as mfa_svc
from app.services import webauthn as webauthn_svc
from app.services.crypto import verify_password_async

# How long the second factor of a sign-in also covers the recovery step right after it.
FRESH_SECONDS = 300


async def _refuse(
    db: AsyncSession,
    request: Request,
    teacher: Teacher,
    *,
    detail: str,
    code: str,
    second_factor: bool = False,
    count: bool = True,
) -> NoReturn:
    """403 for a refused factor. Committed before the raise: `get_db` rolls back on an exception, taking the failure count and the audit row with it."""
    if count:
        await login_throttle.register_failure(
            db, teacher.email, teacher, second_factor=second_factor
        )
        await audit_svc.log(db, request, teacher, "LOGIN_FAILED")
    await db.commit()
    raise api_error(status.HTTP_403_FORBIDDEN, detail, code)


async def confirm_factor(
    db: AsyncSession, request: Request, teacher: Teacher, confirmation: FactorConfirmation
) -> None:
    """Return when *confirmation* proves one of *teacher*'s factors now, else 403 (or 429 while the account is locked)."""
    await login_throttle.assert_not_locked(teacher.email, teacher)
    if confirmation.factor == "password":
        stored = teacher.password_hash
        if (
            not confirmation.password
            or stored is None
            or not await verify_password_async(confirmation.password, stored)
        ):
            await _refuse(
                db, request, teacher, detail="Invalid credentials.", code="ERR_INVALID_CREDENTIALS"
            )
        await login_throttle.register_success(db, teacher.email, teacher)
        return
    if confirmation.factor == "totp":
        outcome = await mfa_svc.verify_totp(db, teacher, confirmation.code or "")
        if outcome == "replayed":
            # A genuine code whose window is spent: not a guess, so it costs no attempt.
            await _refuse(
                db,
                request,
                teacher,
                detail="That code has already been used. Wait for the next one.",
                code="ERR_MFA_CODE_ALREADY_USED",
                count=False,
            )
        if outcome != "ok":
            await _refuse(
                db,
                request,
                teacher,
                detail="Invalid authentication code.",
                code="ERR_MFA_INVALID_CODE",
                second_factor=True,
            )
        return
    if confirmation.factor == "backup_code":
        if not await mfa_svc.consume_backup_code(db, teacher, confirmation.code or ""):
            await _refuse(
                db,
                request,
                teacher,
                detail="Invalid authentication code.",
                code="ERR_MFA_INVALID_CODE",
                second_factor=True,
            )
        return
    await _confirm_passkey(db, request, teacher, confirmation)


def confirmation_required() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        "Confirm this change with your second sign-in factor.",
        "ERR_CONFIRMATION_REQUIRED",
    )


def proven_just_now(session: PendingSession) -> bool:
    """True while the sign-in of *session* included a second factor and is at most `FRESH_SECONDS` old."""
    return (
        session.auth_time is not None
        and 0 <= time.time() - session.auth_time <= FRESH_SECONDS
        and any(factor != "password" for factor in session.amr)
    )


async def confirm_second_factor(
    db: AsyncSession, request: Request, teacher: Teacher, confirmation: FactorConfirmation | None
) -> None:
    """`confirm_factor` with anything but the password. Every full session belongs to an account that has such a factor (`auth_policy.REQUIRED_FACTOR_COUNT`)."""
    if confirmation is None or confirmation.factor == "password":
        raise confirmation_required()
    await confirm_factor(db, request, teacher, confirmation)


async def must_confirm(db: AsyncSession, session: PendingSession) -> bool:
    """False only while the account is still being set up: it has no second factor to confirm with."""
    return session.scope == "full" or await auth_policy.is_enrollment_complete(db, session.teacher)


async def confirm_factor_change(
    db: AsyncSession, request: Request, session: PendingSession, confirmation: FactorConfirmation | None
) -> bool:
    """Before *session* adds a factor or replaces the backup codes: `confirm_second_factor`. False = the account is still being set up, so there is none to confirm with. Call it under `lock_current` and before any write: a refusal commits."""
    if not await must_confirm(db, session):
        return False
    await confirm_second_factor(db, request, session.teacher, confirmation)
    return True


async def _confirm_passkey(
    db: AsyncSession, request: Request, teacher: Teacher, confirmation: FactorConfirmation
) -> None:
    """Return when the passkey ceremony in *confirmation* was answered by one of *teacher*'s passkeys, else 403."""
    handle, challenge, answer = (
        confirmation.handle,
        confirmation.challenge_b64,
        confirmation.credential_json,
    )
    credential = None
    if handle and challenge and answer:
        try:
            credential = await webauthn_svc.verify_authentication(db, handle, challenge, answer)
        except Exception:  # noqa: BLE001 - every ceremony failure reads alike
            credential = None
    # Another account's passkey proves nothing about this one.
    if credential is None or credential.teacher_id != teacher.id:
        await _refuse(
            db,
            request,
            teacher,
            detail="The passkey could not be verified.",
            code="ERR_PASSKEY_FAILED",
        )
