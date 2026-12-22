"""Key-envelope maintenance the server may perform. It can never re-wrap (that needs the new password and the data key), but must mark the `password` wrap stale when a password is set outside the browser flow; otherwise the client derives a key that opens nothing (blank vault)."""
from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

from fastapi import status
from sqlalchemy import Table, delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import Base
from app.errors import api_error
from app.models.agent_token import AgentToken
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.schemas.binary import ARGON2_SALT_BYTES, GCM_IV_BYTES, decode_b64, decode_credential_id
from app.schemas.key_envelope import KEY_ID_BYTES, KeyEnvelopeSetIn
from app.services.account_lock import lock_account


async def invalidate_password_wrap(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Mark the teacher's password wrap unusable after a server-side password write. The recovery and passkey wraps are left alone: they still hold the same data key, and they are how the teacher gets back in."""
    await db.execute(
        update(KeyEnvelope)
        .where(
            KeyEnvelope.teacher_id == teacher_id,
            KeyEnvelope.kind == "password",
            KeyEnvelope.invalidated_at.is_(None),
        )
        .values(invalidated_at=datetime.now(tz=UTC))
    )


async def password_wrap_invalidated(db: AsyncSession, teacher_id: uuid.UUID) -> bool:
    """True while the password's stored copy is marked unusable (`invalidate_password_wrap`)."""
    marked = select(KeyEnvelope.id).where(
        KeyEnvelope.teacher_id == teacher_id,
        KeyEnvelope.kind == "password",
        KeyEnvelope.invalidated_at.is_not(None),
    )
    return await db.scalar(marked.limit(1)) is not None


# Rows a sign-in or the bookkeeping writes. Every other table naming a teacher counts as content, so a new one is covered without being listed.
_NO_CONTENT_TABLES = {
    "account_deletion_requests",
    "audit_logs",
    "maintenance_window",
    "mfa_backup_codes",
    "mfa_credentials",
    "password_reset_tokens",
    "refresh_tokens",
    "webauthn_credentials",
}


async def is_fresh_account(db: AsyncSession, teacher: Teacher) -> bool:
    """True when nothing can be sealed for this account yet: no key copy, no content row, and no storage mode chosen (results kept only in a browser need one)."""
    if teacher.storage_mode is not None:
        return False
    owned = [
        select(column).where(column == teacher.id).exists()
        for table in Base.metadata.tables.values()
        if isinstance(table, Table) and table.name not in _NO_CONTENT_TABLES
        for column in table.columns
        if any(key.column.table is Teacher.__table__ for key in column.foreign_keys)
    ]
    return not await db.scalar(select(or_(*owned)))


async def _assert_same_data_key(
    db: AsyncSession, teacher: Teacher, key_id: bytes, replaces_key_id_b64: str | None
) -> None:
    """A set for another data key is refused unless it names the one it replaces: two devices setting up at once must end with one key."""
    current = await current_key_id(db, teacher.id)
    if current is None or current == key_id:
        return
    if replaces_key_id_b64 is not None and current == decode_b64(
        replaces_key_id_b64, "replaces_key_id_b64", expected_len=KEY_ID_BYTES
    ):
        return
    raise api_error(
        status.HTTP_409_CONFLICT,
        "This account already has another data key.",
        "ERR_KEY_ENVELOPE_EXISTS",
    )


# Every column a browser writes: only a copy equal in all of them is the stored one.
_COPY_COLUMNS = (
    "kind",
    "credential_id",
    "kdf",
    "kdf_salt",
    "kdf_params",
    "wrapped_bundle",
    "wrap_iv",
    "key_id",
    "envelope_version",
)
_SECRET_KINDS = ("password", "recovery")


def _same_copy(one: KeyEnvelope, other: KeyEnvelope) -> bool:
    return all(getattr(one, column) == getattr(other, column) for column in _COPY_COLUMNS)


def _keep_stored(stored: list[KeyEnvelope], rows: list[KeyEnvelope]) -> list[KeyEnvelope]:
    """*rows* with every unchanged copy replaced by its stored row, which keeps its date and stays invalidated if it was."""
    return [next((old for old in stored if _same_copy(old, row)), row) for row in rows]


def _keep_secret_wraps(stored: list[KeyEnvelope], rows: list[KeyEnvelope]) -> list[KeyEnvelope]:
    """One proven factor (an enrolling account) may add or renew passkey wraps; the password and recovery wraps of an existing set, and with them the data key, stay as they are (S8)."""
    if not stored:
        return rows
    secret = [old for old in stored if old.kind in _SECRET_KINDS]
    changed = any(row.kind in _SECRET_KINDS and row not in secret for row in rows)
    dropped = [old for old in secret if old not in rows]
    if changed or any(old.invalidated_at is None for old in dropped):
        raise api_error(
            status.HTTP_403_FORBIDDEN,
            "A full session is required to replace these key copies.",
            "ERR_MFA_REQUIRED",
        )
    return [*rows, *dropped]


# Agent wraps (issue #361) belong to agent tokens, not to the browser's set: a set replacement keeps them unless the data key changed.
AGENT_KIND = "agent"


async def _drop_stale_agent_wraps(db: AsyncSession, teacher_id: uuid.UUID, key_id: bytes) -> None:
    """Agent wraps of another data key open nothing any more: drop them and clear their tokens' flag."""
    stale = (
        await db.execute(
            select(KeyEnvelope.credential_id).where(
                KeyEnvelope.teacher_id == teacher_id,
                KeyEnvelope.kind == AGENT_KIND,
                KeyEnvelope.key_id != key_id,
            )
        )
    ).scalars().all()
    if not stale:
        return
    token_ids = [uuid.UUID(bytes=c) for c in stale if c is not None and len(c) == 16]
    await db.execute(
        delete(KeyEnvelope).where(
            KeyEnvelope.teacher_id == teacher_id,
            KeyEnvelope.kind == AGENT_KIND,
            KeyEnvelope.key_id != key_id,
        )
    )
    if token_ids:
        await db.execute(
            update(AgentToken)
            .where(AgentToken.id.in_(token_ids))
            .values(has_key_envelope=False)
        )


async def current_key_id(db: AsyncSession, teacher_id: uuid.UUID) -> bytes | None:
    """The DEK generation of the teacher's browser envelope set, or None before the first wrap."""
    return (
        await db.execute(
            select(KeyEnvelope.key_id)
            .where(KeyEnvelope.teacher_id == teacher_id, KeyEnvelope.kind != AGENT_KIND)
            .limit(1)
        )
    ).scalar_one_or_none()


# Wrapped bundles are three 32-byte keys plus JSON framing and GCM overhead. Generous, but bounded: this column is written by the client.
MAX_WRAPPED_BUNDLE_BYTES = 4096
MAX_CREDENTIAL_ID_BYTES = 1023


def _decode_credential(credential_id_b64: str | None) -> bytes | None:
    """The decoded credential id of a passkey wrap; an empty or oversized one is refused."""
    if credential_id_b64 is None:
        return None
    credential_id = decode_credential_id(credential_id_b64, "credential_id_b64")
    if not credential_id or len(credential_id) > MAX_CREDENTIAL_ID_BYTES:
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "Field 'credential_id_b64' has an implausible length.",
            "ERR_BAD_REQUEST",
        )
    return credential_id


async def replace_envelope_set(
    db: AsyncSession,
    teacher: Teacher,
    body: KeyEnvelopeSetIn,
    *,
    keep_secret_wraps: bool = False,
    before_key_change: Callable[[], Awaitable[None]] | None = None,
) -> list[KeyEnvelope]:
    """Replace a teacher's whole envelope set, validating it first. Wholesale by design: merging could pair a new data key in the password wrap with the old one in the recovery wrap. Shared with password reset, which writes the new wrap in the same transaction as the new password. *before_key_change* runs, and may refuse, before the data key or the recovery copy of an existing set is replaced."""
    key_id = decode_b64(body.key_id_b64, "key_id_b64", expected_len=KEY_ID_BYTES)

    seen: set[tuple[str, bytes | None]] = set()
    rows: list[KeyEnvelope] = []
    for envelope in body.envelopes:
        salt = decode_b64(
            envelope.kdf_salt_b64, "kdf_salt_b64", expected_len=ARGON2_SALT_BYTES
        )
        iv = decode_b64(envelope.wrap_iv_b64, "wrap_iv_b64", expected_len=GCM_IV_BYTES)
        bundle = decode_b64(envelope.wrapped_bundle_b64, "wrapped_bundle_b64")
        if not bundle or len(bundle) > MAX_WRAPPED_BUNDLE_BYTES:
            raise api_error(
                status.HTTP_400_BAD_REQUEST,
                "Field 'wrapped_bundle_b64' has an implausible length.",
                "ERR_BAD_REQUEST",
            )

        credential_id = _decode_credential(envelope.credential_id_b64)
        if envelope.kind == "passkey" and credential_id is None:
            raise api_error(
                status.HTTP_400_BAD_REQUEST,
                "A passkey wrap must name the credential it belongs to.",
                "ERR_BAD_REQUEST",
            )

        factor = (envelope.kind, credential_id)
        if factor in seen:
            raise api_error(
                status.HTTP_400_BAD_REQUEST,
                "The envelope set holds two wraps for the same factor.",
                "ERR_BAD_REQUEST",
            )
        seen.add(factor)

        rows.append(
            KeyEnvelope(
                teacher_id=teacher.id,
                kind=envelope.kind,
                credential_id=credential_id,
                kdf=envelope.kdf,
                kdf_salt=salt,
                kdf_params=envelope.kdf_params,
                wrapped_bundle=bundle,
                wrap_iv=iv,
                key_id=key_id,
                envelope_version=body.envelope_version,
            )
        )

    if not any(row.kind == "recovery" for row in rows):
        # Without it, a teacher who loses their password has no way back to their data at all. This is the one wrap that is never optional.
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "The envelope set must include a recovery wrap.",
            "ERR_BAD_REQUEST",
        )

    # Serialises the writers: both would otherwise see no set and store one each.
    await lock_account(db, teacher.id)
    stored = list(
        await db.scalars(
            select(KeyEnvelope)
            .where(KeyEnvelope.teacher_id == teacher.id, KeyEnvelope.kind != AGENT_KIND)
            .execution_options(populate_existing=True)
        )
    )
    rows = _keep_stored(stored, rows)
    if keep_secret_wraps:
        rows = _keep_secret_wraps(stored, rows)
    await _assert_same_data_key(db, teacher, key_id, body.replaces_key_id_b64)
    if stored and before_key_change and any(r.kind == "recovery" and r not in stored for r in rows):
        # A copy carries its data key's id, so another key always changes the recovery copy too.
        await before_key_change()

    kept = [row.id for row in rows if row in stored]
    await db.execute(
        delete(KeyEnvelope).where(
            KeyEnvelope.teacher_id == teacher.id,
            KeyEnvelope.kind != AGENT_KIND,
            KeyEnvelope.id.not_in(kept),
        )
    )
    await _drop_stale_agent_wraps(db, teacher.id, key_id)
    db.add_all(rows)
    await db.flush()
    return rows
