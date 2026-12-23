"""Key-envelope router — /api/v1/keys/*: wrapped copies of a teacher's data key. Opaque to the server: ciphertext, public salt and KDF params, never a password or recovery code. A teacher can only read or write their own envelopes."""
from __future__ import annotations

from typing import cast

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select

from app.dependencies import (
    DB,
    PendingSession,
    PendingTeacher,
    require_not_frozen,
)
from app.errors import api_error
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.schemas.binary import encode_b64
from app.schemas.key_envelope import (
    EnvelopeKind,
    KeyEnvelopeListOut,
    KeyEnvelopeOut,
    KeyEnvelopeReplaceIn,
)
from app.services import audit as audit_svc
from app.services import auth_policy
from app.services.account_lock import lock_current
from app.services.auth_session import restart_as_only_session
from app.services.key_envelope import (
    AGENT_KIND,
    is_fresh_account,
    password_wrap_invalidated,
    replace_envelope_set,
)
from app.services.step_up import confirm_second_factor, proven_just_now

router = APIRouter(prefix="/keys", tags=["keys"])

# Reads precede a full session (the reset and vault prompts unwrap first); the rows are ciphertext.
_ENVELOPE_READ_SCOPES = {"full", "enroll", "auth_pending", "reset_pending"}
# Writes need the finished sign-in, or an account still enrolling: one proven factor must never replace or drop the only wraps of the data key. A reset stores its set via /auth/reset-password.
_ENVELOPE_WRITE_SCOPES = {"full", "enroll"}


def _require_envelope_scope(session: PendingSession, *, write: bool = False) -> Teacher:
    if session.scope not in (_ENVELOPE_WRITE_SCOPES if write else _ENVELOPE_READ_SCOPES):
        raise api_error(status.HTTP_403_FORBIDDEN, "Not authenticated.", "ERR_STEP_NOT_ALLOWED")
    return session.teacher


def _to_out(row: KeyEnvelope) -> KeyEnvelopeOut:
    return KeyEnvelopeOut(
        id=row.id,
        # The column is a string; the schema pins it to the three valid kinds.
        kind=cast(EnvelopeKind, row.kind),
        credential_id_b64=encode_b64(row.credential_id) if row.credential_id else None,
        kdf=row.kdf,
        kdf_salt_b64=encode_b64(row.kdf_salt),
        kdf_params=row.kdf_params,
        wrapped_bundle_b64=encode_b64(row.wrapped_bundle),
        wrap_iv_b64=encode_b64(row.wrap_iv),
        key_id_b64=encode_b64(row.key_id),
        envelope_version=row.envelope_version,
        invalidated_at=row.invalidated_at,
        created_at=row.created_at,
    )


@router.get("/envelopes")
async def list_envelopes(
    db: DB,
    session: PendingTeacher,
) -> KeyEnvelopeListOut:
    """Return every wrap for the calling teacher, invalidated rows included and marked, so the client can tell a factor orphaned by an admin password write from one never enrolled."""
    teacher = _require_envelope_scope(session)
    # During a reset the copies come after the second factor, all or none: the browser's pinned fingerprint covers every row.
    if session.scope == "reset_pending" and not await auth_policy.may_finish_reset(
        db, teacher, session.amr
    ):
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "Another sign-in factor is required.",
            "ERR_MFA_REQUIRED",
        )
    # Agent wraps stay out: the browser never unwraps with them, so its pinned fingerprint stays the set it wrote (issue #361).
    result = await db.execute(
        select(KeyEnvelope)
        .where(KeyEnvelope.teacher_id == teacher.id, KeyEnvelope.kind != AGENT_KIND)
        .order_by(KeyEnvelope.created_at)
    )
    rows = list(result.scalars().all())
    return KeyEnvelopeListOut(
        key_id_b64=encode_b64(rows[0].key_id) if rows else None,
        envelopes=[_to_out(row) for row in rows],
        fresh_account=not rows and await is_fresh_account(db, teacher),
    )


@router.put(
    "/envelopes",
    dependencies=[Depends(require_not_frozen)],
)
async def replace_envelopes(
    body: KeyEnvelopeReplaceIn,
    request: Request,
    response: Response,
    db: DB,
    session: PendingTeacher,
) -> KeyEnvelopeListOut:
    """Replace the teacher's whole envelope set in one transaction. Wholesale on purpose: merging could leave a new password wrap beside a recovery wrap holding the previous DEK, which looks healthy until someone needs to recover. A set for another data key must name the one it replaces (409 otherwise) and ends the account's other sessions, which still hold that one. Another data key or recovery copy needs the second factor again (`confirmation`), except right after a sign-in with one while the password's copy is marked unusable."""
    teacher = _require_envelope_scope(session, write=True)
    enrolling = session.scope == "enroll"
    await lock_current(db, teacher)

    async def confirm() -> None:
        # The recovery step right after a sign-in whose password lost its key copy (only the server marks one so).
        if proven_just_now(session) and await password_wrap_invalidated(db, teacher.id):
            return
        await confirm_second_factor(db, request, teacher, body.confirmation)

    rows = await replace_envelope_set(
        db, teacher, body, keep_secret_wraps=enrolling, before_key_change=confirm
    )

    if body.replaces_key_id_b64 not in (None, body.key_id_b64) and not enrolling:
        await restart_as_only_session(db, request, response, session)
    await audit_svc.log(db, request, teacher, "KEY_ENVELOPE_RESET")

    return KeyEnvelopeListOut(
        key_id_b64=body.key_id_b64,
        envelopes=[_to_out(row) for row in rows],
    )

