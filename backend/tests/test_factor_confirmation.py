"""Adding a sign-in factor and replacing the backup codes: confirmed with a second factor, except for the first set-up."""
from __future__ import annotations

import base64
import secrets
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.mfa_credential import MfaCredential
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.services import mfa
from app.services import webauthn as webauthn_svc
from app.services.auth_policy import enrolled_factors

from .factors import (
    DEFAULT_PASSWORD,
    backup_confirmation,
    create_teacher,
    current_code,
    enrol_totp,
    sign_in,
    unique_email,
)
from .test_session_cap import _add_passkeys

OPTIONS = "/api/v1/webauthn/register/options"
VERIFY = "/api/v1/webauthn/register/verify"
CODES = "/api/v1/mfa/backup-codes/regenerate"
CONFIRM_TOTP = "/api/v1/mfa/totp/confirm"
PASSWORD = {"factor": "password", "password": DEFAULT_PASSWORD}

pytestmark = pytest.mark.asyncio


@pytest.fixture
def passkeys(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """Stands in for the browser: every registration verifies, and `answers` is the passkey that answers a confirmation."""
    browser = SimpleNamespace(answers=None)

    def registered(**_: Any) -> SimpleNamespace:
        return SimpleNamespace(
            credential_id=secrets.token_bytes(16), credential_public_key=b"k", sign_count=0, aaguid=None
        )

    def answered(*_: Any) -> WebAuthnCredential:
        if browser.answers is None:
            raise webauthn_svc.CeremonyError("no")
        return browser.answers

    monkeypatch.setattr(webauthn_svc, "verify_registration_response", registered)
    monkeypatch.setattr(webauthn_svc, "verify_authentication", AsyncMock(side_effect=answered))
    return browser


PASSKEY = {"factor": "passkey", "handle": "h", "challenge_b64": "c", "credential_json": "{}"}


def _refused(resp: Response, code: str = "ERR_CONFIRMATION_REQUIRED") -> bool:
    return (resp.status_code, resp.headers.get("code")) == (403, code)


async def _register(client: AsyncClient, options: dict[str, Any]) -> Response:
    body = {"handle": options["handle"], "challenge_b64": options["challenge_b64"], "credential_json": "{}"}
    return await client.post(VERIFY, json=body)


async def _passkey_count(db: AsyncSession, teacher: Teacher) -> int:
    rows = select(func.count()).select_from(WebAuthnCredential)
    return int(await db.scalar(rows.where(WebAuthnCredential.teacher_id == teacher.id)) or 0)


async def _passkey_session(client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace) -> Teacher:
    """Signed in with the only passkey; the account has no authenticator."""
    teacher = await create_teacher(db, unique_email("confirm-passkey"))
    [cid] = await _add_passkeys(db, teacher, 1)
    passkeys.answers = await db.get(WebAuthnCredential, cid) or (
        await db.scalars(select(WebAuthnCredential).where(WebAuthnCredential.credential_id == cid))
    ).one()
    step = await client.post("/api/v1/webauthn/login/verify", json={k: v for k, v in PASSKEY.items() if k != "factor"})
    assert step.json()["status"] == "ok", step.text
    return teacher


async def _start_totp(client: AsyncClient) -> bytes:
    uri = (await client.post("/api/v1/mfa/totp/enroll")).json()["otpauth_uri"]
    return base64.b32decode(uri.split("secret=")[1].split("&")[0])


async def test_a_new_passkey_is_confirmed_before_the_browser_creates_it(
    client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace
) -> None:
    teacher = await sign_in(client, db, unique_email("confirm-add"))
    for body in (None, {}, {"confirmation": PASSWORD}):
        assert _refused(await client.post(OPTIONS, json=body))
    wrong = {"confirmation": {"factor": "backup_code", "code": "AAAAA-AAAAA"}}
    assert _refused(await client.post(OPTIONS, json=wrong), "ERR_MFA_INVALID_CODE")

    # A challenge meant for a sign-in registers nothing.
    login = (await client.post("/api/v1/webauthn/login/options")).json()
    assert (await _register(client, login)).status_code == 400
    assert await _passkey_count(db, teacher) == 0

    confirmation = await backup_confirmation(db, teacher)
    options = await client.post(OPTIONS, json={"confirmation": confirmation})
    assert options.status_code == 200, options.text
    assert (await _register(client, options.json())).status_code == 200
    assert await _passkey_count(db, teacher) == 1
    # One confirmation, one passkey.
    assert (await _register(client, options.json())).status_code == 400
    assert _refused(await client.post(OPTIONS, json={"confirmation": confirmation}), "ERR_MFA_INVALID_CODE")


async def test_a_confirmed_registration_belongs_to_its_account(
    client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace
) -> None:
    one = await sign_in(client, db, unique_email("confirm-one"))
    options = await client.post(OPTIONS, json={"confirmation": await backup_confirmation(db, one)})
    client.cookies.clear()
    other = await sign_in(client, db, unique_email("confirm-other"))
    assert (await _register(client, options.json())).status_code == 400
    assert await _passkey_count(db, other) == 0


async def test_new_backup_codes_are_confirmed(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("confirm-codes"))
    confirmation = await backup_confirmation(db, teacher)
    for body in (None, {"confirmation": PASSWORD}):
        assert _refused(await client.post(CODES, json=body))
    assert await mfa.remaining_backup_codes(db, teacher.id) == 10
    done = await client.post(CODES, json={"confirmation": confirmation})
    assert done.status_code == 200, done.text
    assert confirmation["code"] not in done.json()["backup_codes"]
    assert _refused(await client.post(CODES, json={"confirmation": confirmation}), "ERR_MFA_INVALID_CODE")


async def test_a_passkey_only_session_adds_an_authenticator_with_its_passkey(
    client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace
) -> None:
    teacher = await _passkey_session(client, db, passkeys)
    secret = await _start_totp(client)
    typo = await client.post(CONFIRM_TOTP, json={"code": "000000", "confirmation": PASSKEY})
    assert (typo.status_code, typo.headers["code"]) == (401, "ERR_MFA_INVALID_CODE")

    code = current_code(secret)
    assert _refused(await client.post(CONFIRM_TOTP, json={"code": code}))
    # The authenticator being added cannot vouch for itself.
    itself = {"factor": "totp", "code": code}
    assert _refused(await client.post(CONFIRM_TOTP, json={"code": code, "confirmation": itself}), "ERR_MFA_INVALID_CODE")
    known, passkeys.answers = passkeys.answers, None
    assert _refused(await client.post(CONFIRM_TOTP, json={"code": code, "confirmation": PASSKEY}), "ERR_PASSKEY_FAILED")
    pending = select(MfaCredential.confirmed_at).where(MfaCredential.teacher_id == teacher.id)
    assert await db.scalar(pending) is None

    passkeys.answers = known
    done = await client.post(CONFIRM_TOTP, json={"code": code, "confirmation": PASSKEY})
    assert done.status_code == 200, done.text
    assert len(done.json()["backup_codes"]) == 10


@pytest.mark.parametrize("first", ["totp", "passkey"])
async def test_the_first_set_up_asks_for_nothing(
    client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace, first: str
) -> None:
    email = unique_email("confirm-first")
    teacher = await create_teacher(db, email)
    login = await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    assert login.json()["status"] == "enroll_required"
    if first == "totp":
        done = await client.post(CONFIRM_TOTP, json={"code": current_code(await _start_totp(client))})
    else:
        done = await _register(client, (await client.post(OPTIONS)).json())
    assert done.status_code == 200, done.text
    assert await enrolled_factors(db, teacher) == {"password", first}


async def test_a_set_up_session_confirms_once_the_account_has_its_factors(
    client: AsyncClient, db: AsyncSession, passkeys: SimpleNamespace
) -> None:
    """Also for a challenge or an authenticator started while there was nothing to confirm with."""
    email = unique_email("confirm-stale")
    teacher = await create_teacher(db, email)
    await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    early = (await client.post(OPTIONS)).json()
    await enrol_totp(db, teacher)
    assert (await _register(client, early)).status_code == 400
    assert _refused(await client.post(OPTIONS))
    assert await _passkey_count(db, teacher) == 0
