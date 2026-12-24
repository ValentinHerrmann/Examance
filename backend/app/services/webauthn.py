"""WebAuthn ceremonies. Parsing is `py_webauthn`'s on purpose: hand-rolled CBOR/COSE parsers are how relying parties get CVEs. A passkey is one of the three factors; it is key-capable only with the PRF extension (a device-bound secret wraps a data-key copy), otherwise it merely authenticates."""
from __future__ import annotations

import base64
import secrets
import uuid
from datetime import UTC, datetime
from urllib.parse import urlparse

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import options_to_json
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.config import settings
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.schemas.binary import decode_credential_id
from app.services import ephemeral_store
from app.services.account_lock import lock_account

# Challenges are single-use and short-lived, so they belong in the ephemeral store rather than the database.
_CHALLENGE_PREFIX = "webauthn:challenge:"
_CHALLENGE_TTL_SECONDS = 300

# Separates the random handle from the RP ID it was issued for; never in a token_urlsafe value.
_HANDLE_RP_SEPARATOR = "~"

# Per credential and currently unread: the PRF salt must be chosen before the ceremony, when the passkey is unknown, so the client uses one application-wide constant (`webauthn/client.ts`). Kept as the basis for rotating PRF inputs later.
PRF_SALT_BYTES = 32


def _challenge_b64(value: bytes) -> str:
    """Unpadded base64url, the form py_webauthn puts in the options JSON and the browser echoes back, hence the only valid lookup key. The padded spelling never matched, so every ceremony read as expired."""
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _challenge_bytes(value: str) -> bytes:
    """Decode what the client echoed back, restoring the padding it dropped."""
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _expected_origins() -> list[str]:
    # FRONTEND_ORIGINS already contains FRONTEND_URL's origin unless it is set explicitly; during a domain move it also holds the old frontend.
    return list(settings.FRONTEND_ORIGINS)


class CeremonyError(ValueError):
    """A ceremony failure whose message is ours and safe to show; any other exception gets a fixed text."""


class LegacyAddressError(CeremonyError):
    """A passkey would be made for an old domain that is being retired (issue #198)."""


def rp_ids() -> list[str]:
    """Every RP ID this server accepts passkeys for: the current one first, then those of earlier domains."""
    return [settings.WEBAUTHN_RP_ID, *settings.WEBAUTHN_LEGACY_RP_IDS]


def rp_id_for_origin(origin: str | None) -> str:
    """The RP ID a page at *origin* can use without help: its own host or a parent domain of it. Unknown origins get the current RP ID, which the browser then refuses if it does not fit."""
    host = urlparse(origin).hostname if origin else None
    if host:
        for rp_id in rp_ids():
            if host == rp_id or host.endswith("." + rp_id):
                return rp_id
    return settings.WEBAUTHN_RP_ID


def legacy_rp_id() -> str | None:
    """RP ID of the previous domain, for a sign-in on the new one through related origins (`/.well-known/webauthn` on the old domain)."""
    return settings.WEBAUTHN_LEGACY_RP_IDS[0] if settings.WEBAUTHN_LEGACY_RP_IDS else None


def is_legacy(credential: WebAuthnCredential) -> bool:
    """Whether the passkey belongs to an old domain. Credentials from before RP IDs were recorded (NULL) were all made for the previous domain."""
    if not settings.WEBAUTHN_LEGACY_RP_IDS:
        return False
    return credential.rp_id is None or credential.rp_id in settings.WEBAUTHN_LEGACY_RP_IDS


def _issue_handle(rp_id: str) -> str:
    # The RP ID rides in the handle; the challenge key contains the whole handle, so an edited one finds no challenge.
    return secrets.token_urlsafe(16) + _HANDLE_RP_SEPARATOR + rp_id


def _rp_id_of_handle(handle: str) -> str:
    _, _, rp_id = handle.partition(_HANDLE_RP_SEPARATOR)
    if rp_id not in rp_ids():
        raise CeremonyError("This attempt has expired. Try again.")
    return rp_id


def _registration_use(teacher: Teacher, confirmed: bool) -> str:
    """What a registration challenge is good for: this account, and either its first set-up or a passkey another factor confirmed."""
    return f"register:{teacher.id}:{'confirmed' if confirmed else 'first'}:"


async def _store_challenge(handle: str, challenge: bytes, use: str = "") -> None:
    # The store holds integers, so the challenge is kept as its own key with a presence marker; the handle is what the client echoes back.
    await ephemeral_store.set(
        _CHALLENGE_PREFIX + use + handle + ":" + _challenge_b64(challenge),
        1,
        _CHALLENGE_TTL_SECONDS,
    )


async def _take_challenge(handle: str, challenge_b64: str, use: str = "") -> bool:
    return await ephemeral_store.take(_CHALLENGE_PREFIX + use + handle + ":" + challenge_b64)


async def registration_options(
    db: AsyncSession, teacher: Teacher, origin: str | None, *, confirmed: bool
) -> tuple[str, str]:
    """Options for registering a new passkey, plus the handle that ties them to it. Existing credentials are excluded so an authenticator that already holds a passkey for this account says so rather than silently making a second one."""
    rp_id = rp_id_for_origin(origin)
    if rp_id != settings.WEBAUTHN_RP_ID:
        # A passkey made for the old domain stops working when it is switched off; the teacher adds one on the new address instead.
        raise LegacyAddressError("Add new passkeys on the new address of this service.")
    existing = await db.execute(
        select(WebAuthnCredential.credential_id).where(
            WebAuthnCredential.teacher_id == teacher.id
        )
    )
    exclude = [
        PublicKeyCredentialDescriptor(id=row[0]) for row in existing.all()
    ]

    options = generate_registration_options(
        rp_id=rp_id,
        rp_name=settings.WEBAUTHN_RP_NAME,
        user_id=teacher.id.bytes,
        user_name=teacher.email,
        user_display_name=teacher.email,
        exclude_credentials=exclude,
        authenticator_selection=AuthenticatorSelectionCriteria(
            # Discoverable, because a passkey has to be able to identify the account by itself — it is a first-position factor.
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    handle = _issue_handle(rp_id)
    await _store_challenge(handle, options.challenge, _registration_use(teacher, confirmed))
    return handle, options_to_json(options)


async def verify_registration(
    db: AsyncSession,
    teacher: Teacher,
    handle: str,
    challenge_b64: str,
    credential_json: str,
    *,
    supports_prf: bool,
    nickname: str | None,
    confirmed: bool,
) -> WebAuthnCredential:
    """Verify a registration ceremony and store the resulting credential. *confirmed* asks for a challenge issued after a factor was confirmed."""
    rp_id = _rp_id_of_handle(handle)
    if not await _take_challenge(handle, challenge_b64, _registration_use(teacher, confirmed)):
        raise CeremonyError("This registration attempt has expired. Try again.")

    verified = verify_registration_response(
        credential=credential_json,
        expected_challenge=_challenge_bytes(challenge_b64),
        expected_rp_id=rp_id,
        expected_origin=_expected_origins(),
        require_user_verification=True,
    )

    credential = WebAuthnCredential(
        credential_id=verified.credential_id,
        teacher_id=teacher.id,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        aaguid=str(verified.aaguid) if verified.aaguid else None,
        prf_salt=secrets.token_bytes(PRF_SALT_BYTES),
        supports_prf=supports_prf,
        nickname=nickname,
        rp_id=rp_id,
    )
    db.add(credential)
    await db.flush()
    return credential


async def authentication_options(rp_id: str) -> tuple[str, str]:
    """Options for a passkey sign-in. No credential list or account name: the discoverable credential names the account, and asking which passkeys an email has would be an account-profile oracle."""
    options = generate_authentication_options(
        rp_id=rp_id,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    handle = _issue_handle(rp_id)
    await _store_challenge(handle, options.challenge)
    return handle, options_to_json(options)


async def verify_authentication(
    db: AsyncSession, handle: str, challenge_b64: str, credential_json: str
) -> WebAuthnCredential:
    """Verify a sign-in ceremony and return the credential that answered it."""
    rp_id = _rp_id_of_handle(handle)
    if not await _take_challenge(handle, challenge_b64):
        raise CeremonyError("This sign-in attempt has expired. Try again.")

    import json

    parsed = json.loads(credential_json)
    raw_id = parsed.get("rawId") or parsed.get("id")
    if not raw_id:
        raise CeremonyError("The authenticator response is missing its credential id.")
    try:
        credential_id = decode_credential_id(str(raw_id), "rawId")
    except HTTPException:
        raise CeremonyError("Unknown passkey.") from None

    result = await db.execute(
        select(WebAuthnCredential).where(WebAuthnCredential.credential_id == credential_id)
    )
    stored = result.scalar_one_or_none()
    if stored is None:
        raise CeremonyError("Unknown passkey.")

    verified = verify_authentication_response(
        credential=credential_json,
        expected_challenge=_challenge_bytes(challenge_b64),
        expected_rp_id=rp_id,
        expected_origin=_expected_origins(),
        credential_public_key=stored.public_key,
        credential_current_sign_count=stored.sign_count,
        require_user_verification=True,
    )

    await lock_account(db, stored.teacher_id)
    # The library refuses a counter that did not go up (the clone signal) and accepts a constant 0; tests/test_webauthn.py pins both for the locked version.
    stored.sign_count = verified.new_sign_count
    # The authenticator signed over this RP ID, which fills in credentials registered before it was recorded.
    stored.rp_id = rp_id
    stored.last_used_at = datetime.now(tz=UTC)
    await db.flush()
    return stored


async def list_credentials(db: AsyncSession, teacher_id: uuid.UUID) -> list[WebAuthnCredential]:
    result = await db.execute(
        select(WebAuthnCredential)
        .where(WebAuthnCredential.teacher_id == teacher_id)
        .order_by(WebAuthnCredential.created_at)
    )
    return list(result.scalars().all())


async def delete_credential(
    db: AsyncSession, teacher_id: uuid.UUID, credential_id: bytes
) -> bool:
    result = await db.execute(
        select(WebAuthnCredential).where(
            WebAuthnCredential.credential_id == credential_id,
            WebAuthnCredential.teacher_id == teacher_id,
        )
    )
    stored = result.scalar_one_or_none()
    if stored is None:
        return False
    await db.delete(stored)
    # Its key wrap goes with it: a wrap for a gone credential still counts as key-capable.
    await db.execute(
        delete(KeyEnvelope).where(
            KeyEnvelope.teacher_id == teacher_id,
            KeyEnvelope.kind == "passkey",
            KeyEnvelope.credential_id == credential_id,
        )
    )
    await db.flush()
    return True
