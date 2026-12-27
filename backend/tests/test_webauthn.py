"""Passkey endpoints. The ceremonies need a real authenticator, so these cover our parts: a passkey alone completes a sign-in (only for its own account), the challenge is single-use, and the removal guard holds."""
from __future__ import annotations

import json
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import webauthn as webauthn_svc

from .factors import DEFAULT_PASSWORD, backup_confirmation, create_teacher, sign_in


@pytest.mark.asyncio
async def test_login_options_need_no_account(client: AsyncClient) -> None:
    """The ceremony takes no account identifier: a passkey is a first-position factor because the authenticator names the account, and asking which passkeys an email has would rebuild the account-profile oracle."""
    client.cookies.clear()
    resp = await client.post("/api/v1/webauthn/login/options")
    assert resp.status_code == 200
    body = resp.json()
    assert body["handle"]
    assert body["challenge_b64"]
    assert '"rpId"' in body["options_json"]


@pytest.mark.asyncio
async def test_a_stale_challenge_is_refused(client: AsyncClient) -> None:
    """A challenge is single-use; a replayed one must not verify."""
    client.cookies.clear()
    resp = await client.post(
        "/api/v1/webauthn/login/verify",
        json={
            "handle": "never-issued",
            "challenge_b64": "AAAA",
            "credential_json": "{}",
        },
    )
    assert resp.status_code == 401
    assert resp.headers.get("code") == "ERR_PASSKEY_FAILED"


@pytest.mark.asyncio
async def test_registration_needs_at_least_a_pending_sign_in(client: AsyncClient) -> None:
    client.cookies.clear()
    resp = await client.post("/api/v1/webauthn/register/options")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_registration_options_are_reachable_from_enrollment(
    client: AsyncClient, db: AsyncSession
) -> None:
    """An account with one factor is held in enrollment — and a passkey is one of the things it may enrol, so the ceremony has to work from there."""
    email = "passkey-enroll@example.com"
    await create_teacher(db, email)
    login = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD}
    )
    assert login.json()["status"] == "enroll_required"
    client.cookies.update(login.cookies)

    resp = await client.post("/api/v1/webauthn/register/options")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_credentials_list_is_empty_and_scoped(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "passkey-list@example.com")
    resp = await client.get("/api/v1/webauthn/credentials")
    assert resp.status_code == 200
    assert resp.json()["credentials"] == []


@pytest.mark.asyncio
async def test_removing_an_unknown_passkey_is_a_404(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "passkey-del@example.com")
    resp = await client.delete("/api/v1/webauthn/credentials/bm9wZQ")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_a_malformed_passkey_id_is_a_400_not_a_500(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Issue #294: the id is decoded by `decode_credential_id`, so a bad length is refused cleanly."""
    await sign_in(client, db, "passkey-badid@example.com")
    resp = await client.delete("/api/v1/webauthn/credentials/a")
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_registration_requires_user_verification_and_hides_internal_errors(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Issue #294: registration demands the UV flag, and an internal error's text never reaches the browser."""
    seen: dict[str, Any] = {}

    def fake_verify(**kwargs: Any) -> None:
        seen.update(kwargs)
        raise RuntimeError("database at db:5432 said no")

    monkeypatch.setattr(webauthn_svc, "verify_registration_response", fake_verify)
    teacher = await sign_in(client, db, "passkey-uv@example.com")
    body = {"confirmation": await backup_confirmation(db, teacher)}
    options = (await client.post("/api/v1/webauthn/register/options", json=body)).json()
    resp = await client.post(
        "/api/v1/webauthn/register/verify",
        json={
            "handle": options["handle"],
            "challenge_b64": options["challenge_b64"],
            "credential_json": "{}",
            "supports_prf": False,
            "nickname": None,
        },
    )
    assert seen.get("require_user_verification") is True
    assert resp.status_code == 400
    assert resp.json()["detail"] == "The passkey could not be registered."


@pytest.mark.asyncio
@pytest.mark.parametrize("raw_id", ["ab+/cd==", "a"])
async def test_sign_in_decodes_the_credential_id_like_everywhere_else(
    client: AsyncClient, raw_id: str
) -> None:
    """Issue #294: a standard-base64 `rawId` reaches the lookup, and a malformed one reads as an unknown passkey."""
    client.cookies.clear()
    options = (await client.post("/api/v1/webauthn/login/options")).json()
    resp = await client.post(
        "/api/v1/webauthn/login/verify",
        json={
            "handle": options["handle"],
            "challenge_b64": options["challenge_b64"],
            "credential_json": json.dumps({"rawId": raw_id}),
        },
    )
    assert resp.status_code == 401
    assert resp.json()["detail"] == "Unknown passkey."


@pytest.mark.asyncio
async def test_the_challenge_it_issued_is_the_challenge_it_accepts(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Round-trip the challenge as the client echoes it. Negative tests cannot see that the key was once stored padded while the options JSON is unpadded, so every challenge looked unissued. This sends the browser's exact string."""
    teacher = await sign_in(client, db, "passkey-roundtrip@example.com")

    confirmation = await backup_confirmation(db, teacher)
    options = await client.post("/api/v1/webauthn/register/options", json={"confirmation": confirmation})
    assert options.status_code == 200
    challenge = options.json()["challenge_b64"]
    handle = options.json()["handle"]

    body = {
        "handle": handle,
        "challenge_b64": challenge,
        "credential_json": "{}",
        "supports_prf": False,
        "nickname": None,
    }
    first = await client.post("/api/v1/webauthn/register/verify", json=body)
    assert first.status_code == 400
    assert "expired" not in first.json()["detail"].lower(), (
        "the challenge was not found, so the encodings still disagree"
    )

    # And it was spent getting that far: single-use, on the same code path.
    replay = await client.post("/api/v1/webauthn/register/verify", json=body)
    assert replay.status_code == 400
    assert "expired" in replay.json()["detail"].lower()


@pytest.mark.asyncio
async def test_a_passkey_cannot_finish_another_accounts_sign_in(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The two halves of a sign-in must belong to the same account: `login_verify` used to trust the pending cookie's factors, so your password plus someone else's passkey gave a full session as them. The ceremony is stubbed so the account check is reached."""
    import secrets

    from app.models.webauthn_credential import WebAuthnCredential
    from app.routers import webauthn as webauthn_router
    from app.services import pending_token
    from app.services.jwt import create_access_token, decode_token

    attacker = await create_teacher(db, "passkey-attacker@example.com")
    victim = await create_teacher(db, "passkey-victim@example.com")

    credential = WebAuthnCredential(
        credential_id=secrets.token_bytes(16),
        teacher_id=victim.id,
        public_key=secrets.token_bytes(32),
        sign_count=0,
        prf_salt=secrets.token_bytes(32),
        supports_prf=True,
    )
    db.add(credential)
    await db.commit()

    async def _stub(*_args: object, **_kwargs: object) -> WebAuthnCredential:
        return credential

    monkeypatch.setattr(webauthn_router.webauthn_svc, "verify_authentication", _stub)

    # The attacker's own half-finished sign-in, carrying their proven password.
    token = create_access_token(
        attacker.id, attacker.email, attacker.role, scope="auth_pending", amr=["password"]
    )
    await pending_token.register(decode_token(token).get("jti"))
    client.cookies.set("access_token", token)

    options = await client.post("/api/v1/webauthn/login/options")
    resp = await client.post(
        "/api/v1/webauthn/login/verify",
        json={
            "handle": options.json()["handle"],
            "challenge_b64": options.json()["challenge_b64"],
            "credential_json": "{}",
        },
    )

    assert resp.status_code == 401, resp.text
    assert "refresh_token" not in resp.cookies


@pytest.mark.asyncio
async def test_a_passkey_alone_signs_in(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A passkey with no sign-in in progress yields a full session. The ceremony requires user verification, so it already proves possession plus a biometric or PIN. The ceremony itself is stubbed, as above."""
    import secrets

    from app.models.webauthn_credential import WebAuthnCredential
    from app.routers import webauthn as webauthn_router

    teacher = await create_teacher(db, "passkey-alone@example.com")
    credential = WebAuthnCredential(
        credential_id=secrets.token_bytes(16),
        teacher_id=teacher.id,
        public_key=secrets.token_bytes(32),
        sign_count=0,
        prf_salt=secrets.token_bytes(32),
        supports_prf=True,
    )
    db.add(credential)
    await db.commit()

    async def _stub(*_args: object, **_kwargs: object) -> WebAuthnCredential:
        return credential

    monkeypatch.setattr(webauthn_router.webauthn_svc, "verify_authentication", _stub)

    client.cookies.clear()
    options = await client.post("/api/v1/webauthn/login/options")
    resp = await client.post(
        "/api/v1/webauthn/login/verify",
        json={
            "handle": options.json()["handle"],
            "challenge_b64": options.json()["challenge_b64"],
            "credential_json": "{}",
        },
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "ok"
    assert body["satisfied"] == ["passkey"]
    assert "refresh_token" in resp.cookies


@pytest.mark.asyncio
async def test_removing_the_passkey_holding_the_only_usable_wrap_is_refused(
    client: AsyncClient, db: AsyncSession
) -> None:
    """S9: the guard runs for every passkey, not just the last, and the wrap goes with its key."""
    import base64
    import secrets
    from datetime import UTC, datetime

    from sqlalchemy import select

    from app.models.key_envelope import KeyEnvelope
    from app.models.webauthn_credential import WebAuthnCredential

    teacher = await sign_in(client, db, "passkey-wrap@example.com")
    ids = [secrets.token_bytes(16) for _ in range(3)]
    for cid in ids:
        db.add(
            WebAuthnCredential(
                credential_id=cid, teacher_id=teacher.id, public_key=secrets.token_bytes(32),
                sign_count=0, prf_salt=secrets.token_bytes(32), supports_prf=True,
            )
        )

    def wrap(kind: str, cid: bytes | None = None, invalid: bool = False) -> KeyEnvelope:
        return KeyEnvelope(
            teacher_id=teacher.id, kind=kind, credential_id=cid, kdf="hkdf",
            kdf_salt=bytes(16), kdf_params={}, wrapped_bundle=b"\x01" * 64, wrap_iv=bytes(12),
            key_id=b"\x07" * 16, envelope_version=1,
            invalidated_at=datetime.now(UTC) if invalid else None,
        )

    db.add_all([wrap("password", invalid=True), wrap("recovery"), wrap("passkey", ids[0])])
    await db.commit()

    def url(cid: bytes) -> str:
        return "/api/v1/webauthn/credentials/" + base64.urlsafe_b64encode(cid).decode().rstrip("=")

    refused = await client.delete(url(ids[0]))
    assert refused.status_code == 409
    assert refused.headers.get("code") == "ERR_LAST_FACTOR_PROTECTED"
    assert (await client.delete(url(ids[1]))).status_code == 204

    db.add(wrap("passkey", ids[2]))
    await db.commit()
    assert (await client.delete(url(ids[0]))).status_code == 204
    left = await db.scalars(
        select(KeyEnvelope.credential_id).where(
            KeyEnvelope.teacher_id == teacher.id, KeyEnvelope.kind == "passkey"
        )
    )
    assert list(left) == [ids[2]]


# --- Domain move (issue #198) ----------------------------------------------

NEW_RP = "examance.de"
OLD_RP = "examance.valentin-herrmann.com"


@pytest.fixture
def moved_domain(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.config import settings

    monkeypatch.setattr(settings, "WEBAUTHN_RP_ID", NEW_RP)
    monkeypatch.setattr(settings, "WEBAUTHN_LEGACY_RP_IDS", [OLD_RP])


def test_each_address_gets_its_own_rp_id(moved_domain: None) -> None:
    from app.services import webauthn as svc

    assert svc.rp_id_for_origin("https://examance.de") == NEW_RP
    assert svc.rp_id_for_origin("https://examance.valentin-herrmann.com") == OLD_RP
    # Neither a lookalike suffix nor an unknown origin may select the old RP ID.
    assert svc.rp_id_for_origin("https://examance.valentin-herrmann.com.attacker.test") == NEW_RP
    assert svc.rp_id_for_origin("https://evil-examance.de") == NEW_RP
    assert svc.rp_id_for_origin(None) == NEW_RP


def test_an_edited_handle_names_no_rp_id(moved_domain: None) -> None:
    from app.services import webauthn as svc

    assert svc._rp_id_of_handle(svc._issue_handle(OLD_RP)) == OLD_RP
    with pytest.raises(ValueError, match="expired"):
        svc._rp_id_of_handle("abc~attacker.test")


def test_unrecorded_passkeys_count_as_old_only_during_a_move(
    moved_domain: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import settings
    from app.models.webauthn_credential import WebAuthnCredential
    from app.services import webauthn as svc

    assert svc.is_legacy(WebAuthnCredential(rp_id=None))
    assert svc.is_legacy(WebAuthnCredential(rp_id=OLD_RP))
    assert not svc.is_legacy(WebAuthnCredential(rp_id=NEW_RP))
    monkeypatch.setattr(settings, "WEBAUTHN_LEGACY_RP_IDS", [])
    assert not svc.is_legacy(WebAuthnCredential(rp_id=None))


@pytest.mark.asyncio
async def test_legacy_login_options_use_the_old_rp_id(
    client: AsyncClient, moved_domain: None
) -> None:
    client.cookies.clear()
    plain = await client.post("/api/v1/webauthn/login/options")
    assert f'"rpId": "{NEW_RP}"' in plain.json()["options_json"]
    legacy = await client.post("/api/v1/webauthn/login/options", json={"legacy": True})
    assert legacy.status_code == 200
    assert f'"rpId": "{OLD_RP}"' in legacy.json()["options_json"]


@pytest.mark.asyncio
async def test_legacy_login_options_need_a_previous_domain(client: AsyncClient) -> None:
    client.cookies.clear()
    resp = await client.post("/api/v1/webauthn/login/options", json={"legacy": True})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_no_new_passkeys_for_the_old_address(db: AsyncSession, moved_domain: None) -> None:
    """A passkey made for the old domain would die with it, so registration there is refused."""
    from app.services import webauthn as svc

    teacher = await create_teacher(db, "passkey-old-address@example.com")
    with pytest.raises(svc.LegacyAddressError):
        await svc.registration_options(db, teacher, "https://examance.valentin-herrmann.com", confirmed=True)
    handle, _ = await svc.registration_options(db, teacher, "https://examance.de", confirmed=True)
    assert handle.endswith("~" + NEW_RP)


def _signed_assertion(key: Any, credential_id: bytes, challenge: bytes, sign_count: int) -> str:
    """A real ES256 passkey assertion with *sign_count*, as a browser would send it."""
    import base64
    import hashlib

    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec

    from app.config import settings

    def b64(raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).decode().rstrip("=")

    client_data = json.dumps(
        {"type": "webauthn.get", "challenge": b64(challenge), "origin": settings.FRONTEND_ORIGINS[0]}
    ).encode()
    # RP ID hash, flags user present + user verified, big-endian counter.
    auth_data = hashlib.sha256(settings.WEBAUTHN_RP_ID.encode()).digest() + b"\x05" + sign_count.to_bytes(4, "big")
    signature = key.sign(auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
    return json.dumps({
        "id": b64(credential_id),
        "rawId": b64(credential_id),
        "type": "public-key",
        "response": {"authenticatorData": b64(auth_data), "clientDataJSON": b64(client_data), "signature": b64(signature)},
        "clientExtensionResults": {},
    })


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("stored", "presented", "accepted"),
    [(5, 4, False), (5, 5, False), (5, 6, True), (0, 0, True), (0, 3, True)],
)
async def test_the_passkey_counter_must_go_up_unless_the_authenticator_never_counts(
    db: AsyncSession, monkeypatch: pytest.MonkeyPatch, stored: int, presented: int, accepted: bool
) -> None:
    """Regression (#493): our own counter check was dropped as unreachable; this pins the locked library's check, so an upgrade that loosens it fails here."""
    import base64
    import secrets
    from unittest.mock import AsyncMock

    import cbor2
    from cryptography.hazmat.primitives.asymmetric import ec

    from app.config import settings
    from app.models.webauthn_credential import WebAuthnCredential

    teacher = await create_teacher(db, f"counter-{stored}-{presented}@example.com")
    key = ec.generate_private_key(ec.SECP256R1())
    numbers = key.public_key().public_numbers()
    cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: numbers.x.to_bytes(32, "big"), -3: numbers.y.to_bytes(32, "big")})
    credential = WebAuthnCredential(
        credential_id=secrets.token_bytes(16),
        teacher_id=teacher.id,
        public_key=cose,
        sign_count=stored,
        prf_salt=secrets.token_bytes(32),
        supports_prf=True,
    )
    db.add(credential)
    await db.commit()

    monkeypatch.setattr(webauthn_svc, "_take_challenge", AsyncMock(return_value=True))
    challenge = secrets.token_bytes(32)
    challenge_b64 = base64.urlsafe_b64encode(challenge).decode().rstrip("=")
    response = _signed_assertion(key, credential.credential_id, challenge, presented)
    handle = webauthn_svc._issue_handle(settings.WEBAUTHN_RP_ID)

    if accepted:
        used = await webauthn_svc.verify_authentication(db, handle, challenge_b64, response)
        assert used.sign_count == presented
    else:
        with pytest.raises(Exception, match="sign count"):
            await webauthn_svc.verify_authentication(db, handle, challenge_b64, response)
