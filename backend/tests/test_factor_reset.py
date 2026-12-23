"""Clearing an account's factors for it, with its two reasons, and that every account finds its way back in."""
from __future__ import annotations

import base64
import time
from collections.abc import Awaitable, Callable
from unittest.mock import AsyncMock

import pytest
from click.testing import CliRunner
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cli as cli_module
from app.models.audit_log import AuditLog
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.services import ephemeral_store
from app.services.auth_policy import enrolled_factors
from app.services.key_envelope import invalidate_password_wrap
from app.services.password_reset import create_reset_token

from .conftest import ClientFactory
from .factors import (
    DEFAULT_PASSWORD,
    complete_login,
    complete_reset,
    create_teacher,
    current_code,
    enrol_totp,
    mails_to,
    outbox,
    sign_in,
    token_in,
    unique_email,
)
from .test_key_envelope import _envelope, _payload
from .test_session_cap import _add_passkeys

NEW_PASSWORD = "a-brand-new-one-99"  # noqa: S105 - test fixture credential
ADMIN = "/api/v1/admin/users"

pytestmark = pytest.mark.asyncio


async def _login_status(client: AsyncClient, email: str, password: str) -> str | None:
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    return str(resp.json()["status"]) if resp.status_code == 200 else None


async def _enrol_and_sign_in(client: AsyncClient, email: str, password: str) -> None:
    """What the sign-in page does for an account with one factor left: set up an authenticator, then sign in."""
    assert await _login_status(client, email, password) == "enroll_required"
    uri = (await client.post("/api/v1/mfa/totp/enroll")).json()["otpauth_uri"]
    secret = base64.b32decode(uri.split("secret=")[1].split("&")[0])
    done = await client.post("/api/v1/mfa/totp/confirm", json={"code": current_code(secret)})
    assert done.status_code == 200, done.text
    client.cookies.clear()
    first = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert first.json()["status"] == "factor_required"
    second = await client.post(
        "/api/v1/auth/factor/totp", json={"code": current_code(secret, offset_steps=1)}
    )
    assert second.json()["status"] == "ok", second.text


async def test_the_reason_must_be_named(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await create_teacher(db, unique_email("reset-why"))
    await enrol_totp(db, teacher)
    await sign_in(client, db, unique_email("reset-why-admin"), role="admin")
    for body in (None, {}, {"reason": "other"}):
        assert (await client.post(f"{ADMIN}/{teacher.id}/reset-factors", json=body)).status_code == 422
    assert await enrolled_factors(db, teacher) == {"password", "totp"}


async def test_a_lost_device_keeps_the_password(client_factory: ClientFactory, db: AsyncSession) -> None:
    admin, device = await client_factory(2)
    email = unique_email("reset-lost")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    await _add_passkeys(db, teacher, 2)
    await complete_login(device, email, secret)
    assert (await device.put("/api/v1/keys/envelopes", json=_payload(
        _envelope("password"), _envelope("recovery"), _envelope("passkey", credential_id=b"\x09" * 16)
    ))).status_code == 200
    await sign_in(admin, db, unique_email("reset-lost-admin"), role="admin")

    with outbox() as sent:
        resp = await admin.post(f"{ADMIN}/{teacher.id}/reset-factors", json={"reason": "device_lost"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["password_reset_sent"] is None
    assert resp.json()["user"]["password_set"] is True
    assert resp.json()["user"]["password_blocked"] is False
    assert not mails_to(sent, email)

    assert (await device.get("/api/v1/exams")).status_code == 401
    await _enrol_and_sign_in(device, email, DEFAULT_PASSWORD)
    copies = (await device.get("/api/v1/keys/envelopes")).json()["envelopes"]
    assert {c["kind"]: c["invalidated_at"] for c in copies} == {"password": None, "recovery": None}


async def test_suspected_misuse_blocks_the_password_and_mails_the_way_back(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    admin, device = await client_factory(2)
    email = unique_email("reset-misuse")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    earlier, _ = await create_reset_token(db, teacher)
    await db.commit()
    await complete_login(device, email, secret)
    base = _payload(_envelope("password"), _envelope("recovery"))
    assert (await device.put("/api/v1/keys/envelopes", json=base)).status_code == 200
    acting = await sign_in(admin, db, unique_email("reset-misuse-admin"), role="admin")

    with outbox() as sent:
        resp = await admin.post(
            f"{ADMIN}/{teacher.id}/reset-factors", json={"reason": "suspected_misuse"}
        )
    assert resp.status_code == 200, resp.text
    assert resp.json()["password_reset_sent"] is True
    assert resp.json()["user"]["password_blocked"] is True

    assert (await device.get("/api/v1/exams")).status_code == 401
    assert await _login_status(device, email, DEFAULT_PASSWORD) is None
    assert (await device.post("/api/v1/auth/reset/start", json={"token": earlier})).status_code == 400
    logged = select(AuditLog.teacher_id).where(AuditLog.action == "PASSWORD_BLOCKED")
    assert acting.id in set((await db.scalars(logged)).all())

    [mail] = mails_to(sent, email)
    assert "blocked" in mail["body_text"]
    reset = token_in(mail, "reset-password")
    device.cookies.clear()
    assert (await device.post("/api/v1/auth/reset/start", json={"token": reset})).status_code == 200
    # The blocked password is refused without spending the link or the step.
    choice = {"token": reset, "new_password": DEFAULT_PASSWORD}
    refused = await device.post("/api/v1/auth/reset-password", json=choice)
    assert (refused.status_code, refused.headers["code"]) == (400, "ERR_PASSWORD_BLOCKED")
    chosen = await device.post("/api/v1/auth/reset-password", json=dict(choice, new_password=NEW_PASSWORD))
    assert chosen.status_code == 200, chosen.text
    await db.refresh(teacher)
    assert teacher.blocked_password_hash is None
    await _enrol_and_sign_in(device, email, NEW_PASSWORD)
    copies = (await device.get("/api/v1/keys/envelopes")).json()["envelopes"]
    assert {c["kind"]: c["invalidated_at"] is None for c in copies} == {"password": False, "recovery": True}


@pytest.mark.parametrize("delivered", [True, False])
async def test_a_blocked_account_can_be_sent_another_link(
    client: AsyncClient, db: AsyncSession, delivered: bool
) -> None:
    email = unique_email("reset-again")
    teacher = await create_teacher(db, email)
    await sign_in(client, db, unique_email("reset-again-admin"), role="admin")
    with outbox() as sent:
        sent.return_value = delivered
        resp = await client.post(
            f"{ADMIN}/{teacher.id}/reset-factors", json={"reason": "suspected_misuse"}
        )
        assert resp.json()["password_reset_sent"] is delivered
        # The admin's own way, and the teacher's.
        sent.return_value = True
        assert (await client.post(f"{ADMIN}/{teacher.id}/reset-password")).json()["password_reset_sent"]
        await client.post("/api/v1/auth/forgot-password", json={"email": email})
    assert "blocked" in mails_to(sent, email)[-1]["body_text"]
    await complete_reset(client, token_in(mails_to(sent, email)[-1], "reset-password"), NEW_PASSWORD)
    assert await _login_status(client, email, NEW_PASSWORD) == "enroll_required"


async def test_an_account_without_a_password_is_mailed_a_link_for_a_lost_device_too(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await create_teacher(db, unique_email("reset-none"))
    teacher.password_hash = None
    await _add_passkeys(db, teacher, 1)
    await sign_in(client, db, unique_email("reset-none-admin"), role="admin")
    with outbox() as sent:
        resp = await client.post(f"{ADMIN}/{teacher.id}/reset-factors", json={"reason": "device_lost"})
    assert resp.json()["password_reset_sent"] is True
    assert mails_to(sent, teacher.email)


async def test_admin_accounts_are_reset_on_the_server_only(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    own = await sign_in(client, db, unique_email("reset-own"), role="admin")
    other = await create_teacher(db, unique_email("reset-peer"), role="admin")
    for admin in (own, other):
        for reason in ("device_lost", "suspected_misuse"):
            resp = await client.post(f"{ADMIN}/{admin.id}/reset-factors", json={"reason": reason})
            assert resp.status_code == 409
            assert resp.headers["code"] == "ERR_ADMIN_FACTORS_PROTECTED"
    assert (await client.get(ADMIN)).status_code == 200

    # The command opens its own event loop and session; run its action on the test's instead.
    actions: list[Callable[[AsyncSession, Teacher], Awaitable[object]]] = []

    def record(_email: str, action: Callable[[AsyncSession, Teacher], Awaitable[object]]) -> tuple[str, None]:
        actions.append(action)
        return own.email, None

    monkeypatch.setattr(cli_module, "_with_teacher", record)
    result = CliRunner().invoke(
        cli_module.cli, ["reset-factors", "--email", own.email, "--reason", "device-lost"]
    )
    assert result.exit_code == 0, result.output
    await actions[0](db, own)
    await db.commit()
    await _enrol_and_sign_in(client, own.email, DEFAULT_PASSWORD)
    assert (await client.get(ADMIN)).status_code == 200


async def test_a_reset_works_without_redis(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ephemeral_store, "_call", AsyncMock(return_value=None))
    monkeypatch.setattr(ephemeral_store, "_pipeline", AsyncMock(return_value=None))
    email = unique_email("reset-redis")
    teacher = await create_teacher(db, email)
    await sign_in(client, db, unique_email("reset-redis-admin"), role="admin")
    with outbox() as sent:
        resp = await client.post(
            f"{ADMIN}/{teacher.id}/reset-factors", json={"reason": "suspected_misuse"}
        )
    assert resp.status_code == 200, resp.text
    await complete_reset(client, token_in(mails_to(sent, email)[0], "reset-password"), NEW_PASSWORD)
    await _enrol_and_sign_in(client, email, NEW_PASSWORD)
    assert await db.scalar(select(KeyEnvelope.id).where(KeyEnvelope.teacher_id == teacher.id)) is None


@pytest.mark.parametrize("age", [0, 301])
async def test_the_recovery_step_right_after_the_sign_in_asks_no_second_time(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch, age: int
) -> None:
    """Only while the password's copy is marked unusable, once, and only shortly after the sign-in."""
    email = unique_email("reset-recover")
    teacher = await sign_in(client, db, email)
    base = _payload(_envelope("password"), _envelope("recovery"))
    renewed = _payload(
        dict(_envelope("password"), kdf_salt_b64=base64.b64encode(b"\x05" * 16).decode()),
        dict(_envelope("recovery"), kdf_salt_b64=base64.b64encode(b"\x05" * 16).decode()),
    )
    url = "/api/v1/keys/envelopes"
    assert (await client.put(url, json=base)).status_code == 200
    # A usable password copy, or a set that leaves it out: asked for, however fresh the sign-in is.
    for body in (renewed, _payload(renewed["envelopes"][1])):  # type: ignore[index]
        assert (await client.put(url, json=body)).headers["code"] == "ERR_CONFIRMATION_REQUIRED"

    await invalidate_password_wrap(db, teacher.id)
    await db.commit()
    now = time.time()
    monkeypatch.setattr("app.services.step_up.time.time", lambda: now + age)
    resp = await client.put(url, json=renewed)
    monkeypatch.undo()
    if age:
        assert resp.headers["code"] == "ERR_CONFIRMATION_REQUIRED"
        return
    assert resp.status_code == 200, resp.text
    # The new password copy works, so the next change is asked for again.
    assert (await client.put(url, json=base)).headers["code"] == "ERR_CONFIRMATION_REQUIRED"
