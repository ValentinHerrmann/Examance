"""Clearing an account's sign-in factors for it: the admin page (`routers/admin/users.py`) and `cli.py reset-factors`."""
from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from fastapi import Request
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.services import audit as audit_svc
from app.services import mfa as mfa_svc
from app.services.account_lock import lock_account
from app.services.account_mail import Mail
from app.services.auth_session import end_all_access
from app.services.key_envelope import invalidate_password_wrap
from app.services.password_reset import create_reset_token

# device_lost: the password stays. suspected_misuse: it is blocked too, and a mailed link sets a new one.
FactorResetReason = Literal["device_lost", "suspected_misuse"]


async def reset_factors(
    db: AsyncSession,
    user: Teacher,
    reason: FactorResetReason,
    *,
    request: Request | None = None,
    actor: Teacher | None = None,
) -> Mail | None:
    """Remove authenticator, backup codes and passkeys and end every session and agent token. Returns the unsent set-password mail when no password is left; send it after the commit. The key copies stay unreadable to the server, so the recovery code is the way back to the data once neither password nor passkey opens it."""
    await lock_account(db, user.id)
    # The caller loaded the account before the lock: a password set in between must be seen here.
    await db.refresh(user)
    await mfa_svc.disable(db, user.id)
    await db.execute(delete(WebAuthnCredential).where(WebAuthnCredential.teacher_id == user.id))
    # Their key copies go with the passkeys, or they would still look like a way to the data.
    await db.execute(
        delete(KeyEnvelope).where(
            KeyEnvelope.teacher_id == user.id, KeyEnvelope.kind == "passkey"
        )
    )
    blocked = reason == "suspected_misuse" and user.password_hash is not None
    if blocked:
        user.password_hash = None
        # Tells a blocked password from an invitation nobody accepted yet (`password_blocked`).
        user.password_changed_at = datetime.now(UTC)
        await invalidate_password_wrap(db, user.id)
    await end_all_access(db, user, request, actor=actor)

    for action in ("MFA_DISABLED", *(("PASSWORD_BLOCKED",) if blocked else ())):
        await audit_svc.write(
            db,
            teacher_id=(actor or user).id,
            teacher_email=(actor or user).email,
            action=action,
            target_id=str(user.id) if actor else None,
            request_ip=audit_svc.client_ip(request) if request else None,
        )
    if user.password_hash is not None:
        return None
    # A new link also replaces every open one.
    _raw_token, mail = await create_reset_token(db, user)
    return mail
