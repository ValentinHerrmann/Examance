"""Which account changes end every session and AI-agent token (`auth_session.end_all_access`), and that the caller's own session goes on."""
from __future__ import annotations

import base64
from collections.abc import Awaitable, Callable
from typing import Any
from unittest.mock import AsyncMock

import jwt
import pytest
from click.testing import CliRunner
from httpx import AsyncClient
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app import cli as cli_module
from app.config import settings
from app.models.agent_token import AgentToken
from app.models.audit_log import AuditLog
from app.models.key_envelope import KeyEnvelope
from app.models.password_reset_token import PasswordResetToken
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.routers import agent_tokens as agent_tokens_router
from app.routers import keys as keys_router
from app.routers import mfa as mfa_router
from app.routers import webauthn as webauthn_router
from app.routers.auth import session as session_router
from app.services import mfa, password_reset
from app.services.auth_session import end_all_access
from app.services.jwt import create_access_token, decode_token
from app.services.password_reset import complete_password_reset, create_reset_token
from app.services.tokens import sha256_hex

from .conftest import ClientFactory
from .factors import (
    DEFAULT_PASSWORD,
    complete_login,
    complete_reset,
    create_teacher,
    current_code,
    enrol_totp,
    sign_in,
    unique_email,
)
from .test_agent_tokens import _insert_token
from .test_key_envelope import _envelope, _payload
from .test_session_cap import _add_passkeys

ROW_WRITES = tuple(
    f"{verb} {table}"
    for verb in ("UPDATE", "DELETE FROM")
    for table in ("refresh_tokens", "mfa_credentials", "mfa_backup_codes")
)
NEW_PASSWORD = "a-brand-new-one-99"  # noqa: S105 - test fixture credential

pytestmark = pytest.mark.asyncio


async def _agent_access(db: AsyncSession, teacher: Teacher) -> tuple[int, int]:
    """(tokens, key copies) the account's agents hold."""
    tokens = select(func.count()).select_from(AgentToken).where(AgentToken.teacher_id == teacher.id)
    copies = (
        select(func.count())
        .select_from(KeyEnvelope)
        .where(KeyEnvelope.teacher_id == teacher.id, KeyEnvelope.kind == "agent")
    )
    return int(await db.scalar(tokens) or 0), int(await db.scalar(copies) or 0)


async def _give_agent(db: AsyncSession, teacher: Teacher) -> None:
    await _insert_token(db, teacher, ["exercises:read"], envelope=True)
    assert await _agent_access(db, teacher) == (1, 1)


async def _change_password(client: AsyncClient) -> None:
    resp = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": DEFAULT_PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 200, resp.text


async def test_a_password_change_ends_agent_tokens_and_reset_links_but_not_this_session(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await sign_in(client, db, unique_email("end-change"))
    await _give_agent(db, teacher)
    await create_reset_token(db, teacher)
    await db.commit()

    await _change_password(client)

    assert await _agent_access(db, teacher) == (0, 0)
    links = select(PasswordResetToken.id).where(PasswordResetToken.teacher_id == teacher.id)
    assert await db.scalar(links) is None
    logged = select(func.count()).select_from(AuditLog).where(
        AuditLog.teacher_id == teacher.id, AuditLog.action == "AGENT_TOKEN_REVOKED"
    )
    assert await db.scalar(logged) == 1
    # The access cookie and the refresh cookie just issued both work.
    assert (await client.get("/api/v1/exams")).status_code == 200
    assert (await client.post("/api/v1/auth/refresh")).status_code == 200
    assert (await client.get("/api/v1/exams")).status_code == 200


async def _sign_in_second(client: AsyncClient, email: str, secret: bytes) -> None:
    """The second device needs the authenticator's next code: each one works once."""
    first = await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    client.cookies.update(first.cookies)
    second = await client.post(
        "/api/v1/auth/factor/totp", json={"code": current_code(secret, offset_steps=1)}
    )
    assert second.status_code == 200, second.text


@pytest.mark.parametrize("change", ["password", "passkey"])
async def test_a_signed_out_device_leaves_the_new_session_and_new_agent_tokens_alone(
    client_factory: ClientFactory, db: AsyncSession, change: str
) -> None:
    here, there = await client_factory(2)
    email = unique_email("end-two")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    passkeys = await _add_passkeys(db, teacher, 1)
    await complete_login(here, email, secret)
    await _sign_in_second(there, email, secret)

    if change == "password":
        await _change_password(here)
    else:
        cid = base64.urlsafe_b64encode(passkeys[0]).decode().rstrip("=")
        assert (await here.delete(f"/api/v1/webauthn/credentials/{cid}")).status_code == 204
    await _give_agent(db, teacher)

    assert (await there.post("/api/v1/auth/refresh")).status_code == 401
    assert (await here.post("/api/v1/auth/refresh")).status_code == 200
    assert await _agent_access(db, teacher) == (1, 1)


async def test_a_completed_reset_ends_agent_tokens(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await create_teacher(db, unique_email("end-reset"))
    secret = await enrol_totp(db, teacher)
    await _give_agent(db, teacher)
    raw, _ = await create_reset_token(db, teacher)
    await db.commit()

    await complete_reset(client, raw, NEW_PASSWORD, secret)

    assert await _agent_access(db, teacher) == (0, 0)


@pytest.mark.parametrize("factor", ["totp", "passkey"])
async def test_removing_a_factor_ends_agent_tokens(
    client: AsyncClient, db: AsyncSession, factor: str
) -> None:
    teacher = await sign_in(client, db, unique_email(f"end-{factor}"))
    passkeys = await _add_passkeys(db, teacher, 1)
    await _give_agent(db, teacher)

    cid = base64.urlsafe_b64encode(passkeys[0]).decode().rstrip("=")
    path = "/api/v1/mfa/totp" if factor == "totp" else f"/api/v1/webauthn/credentials/{cid}"
    assert (await client.delete(path)).status_code == 204

    assert await _agent_access(db, teacher) == (0, 0)
    assert (await client.get("/api/v1/exams")).status_code == 200


async def test_an_admin_factor_reset_ends_agent_tokens_and_keeps_the_reset_link(
    client: AsyncClient, db: AsyncSession
) -> None:
    admin = await sign_in(client, db, unique_email("end-admin"), role="admin")
    teacher = await create_teacher(db, unique_email("end-by-admin"))
    await _give_agent(db, teacher)
    await create_reset_token(db, teacher)
    await db.commit()

    resp = await client.post(f"/api/v1/admin/users/{teacher.id}/reset-factors", json={"reason": "device_lost"})
    assert resp.status_code == 200, resp.text

    assert await _agent_access(db, teacher) == (0, 0)
    links = select(PasswordResetToken.id).where(PasswordResetToken.teacher_id == teacher.id)
    assert await db.scalar(links) is not None
    actor = await db.scalar(
        select(AuditLog.teacher_id).where(
            AuditLog.action == "AGENT_TOKEN_REVOKED",
            AuditLog.target_hash == sha256_hex(str(teacher.id)),
        )
    )
    assert actor == admin.id


async def test_a_role_change_on_the_server_ends_agent_tokens(
    db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    teacher = await create_teacher(db, unique_email("end-role"))
    await _give_agent(db, teacher)
    actions: list[Callable[[AsyncSession, Teacher], Awaitable[str]]] = []
    # The command opens its own event loop and session; run its action on the test's instead.
    monkeypatch.setattr(cli_module, "_with_teacher", lambda _email, action: actions.append(action))
    result = CliRunner().invoke(cli_module.cli, ["set-role", "--email", teacher.email, "--role", "admin"])
    assert result.exit_code == 0, result.output

    await actions[0](db, teacher)

    assert teacher.role == "admin"
    assert await _agent_access(db, teacher) == (0, 0)


async def test_a_rotated_refresh_token_used_again_ends_agent_tokens(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await sign_in(client, db, unique_email("end-reuse"))
    await _give_agent(db, teacher)
    rotated = client.cookies["refresh_token"]
    assert (await client.post("/api/v1/auth/refresh")).status_code == 200
    assert await _agent_access(db, teacher) == (1, 1)

    client.cookies.clear()
    again = await client.post("/api/v1/auth/refresh", headers={"Cookie": f"refresh_token={rotated}"})
    assert again.status_code == 401
    assert await _agent_access(db, teacher) == (0, 0)


async def test_ending_access_leaves_other_accounts_alone(db: AsyncSession) -> None:
    one = await create_teacher(db, unique_email("end-one"))
    other = await create_teacher(db, unique_email("end-other"))
    await _give_agent(db, one)
    await _give_agent(db, other)

    await end_all_access(db, one)

    assert await _agent_access(db, one) == (0, 0)
    assert await _agent_access(db, other) == (1, 1)


async def test_one_reset_link_sets_one_password(
    db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Both callers checked the link while it was unused; only the first one to spend it sets a password."""
    teacher = await create_teacher(db, unique_email("end-once"))
    raw, _ = await create_reset_token(db, teacher)
    await db.commit()
    checked = await password_reset.verify_reset_token(db, raw)

    monkeypatch.setattr(password_reset, "verify_reset_token", AsyncMock(return_value=checked))
    await complete_password_reset(db, raw, NEW_PASSWORD, teacher_id=teacher.id)
    first_hash = teacher.password_hash
    with pytest.raises(ValueError, match="Invalid or expired"):
        await complete_password_reset(db, raw, "another-new-one-99", teacher_id=teacher.id)
    assert teacher.password_hash == first_hash


async def _set_role(_here: AsyncClient, db: AsyncSession, teacher: Teacher) -> None:
    await end_all_access(db, teacher)
    await db.commit()


async def _remove_totp(here: AsyncClient, _db: AsyncSession, _teacher: Teacher) -> None:
    assert (await here.delete("/api/v1/mfa/totp")).status_code == 204


async def _remove_passkey(here: AsyncClient, db: AsyncSession, teacher: Teacher) -> None:
    ids = select(WebAuthnCredential.credential_id).where(WebAuthnCredential.teacher_id == teacher.id)
    cid = base64.urlsafe_b64encode((await db.scalars(ids)).all()[0]).decode().rstrip("=")
    assert (await here.delete(f"/api/v1/webauthn/credentials/{cid}")).status_code == 204


async def _new_password(here: AsyncClient, _db: AsyncSession, _teacher: Teacher) -> None:
    await _change_password(here)


async def _reuse_refresh_token(here: AsyncClient, _db: AsyncSession, _teacher: Teacher) -> None:
    rotated = here.cookies["refresh_token"]
    assert (await here.post("/api/v1/auth/refresh")).status_code == 200
    here.cookies.clear()
    again = await here.post("/api/v1/auth/refresh", headers={"Cookie": f"refresh_token={rotated}"})
    assert again.status_code == 401


@pytest.mark.parametrize(
    ("change", "caller_stays"),
    [(_new_password, True), (_remove_totp, True), (_remove_passkey, True), (_set_role, False), (_reuse_refresh_token, False)],
)
async def test_ended_access_counts_at_once_on_every_other_device(
    client_factory: ClientFactory,
    db: AsyncSession,
    change: Callable[[AsyncClient, AsyncSession, Teacher], Awaitable[None]],
    caller_stays: bool,
) -> None:
    """Within the same second, with the access cookie the other device already holds."""
    here, there = await client_factory(2)
    email = unique_email("end-now")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    await _add_passkeys(db, teacher, 2)
    await complete_login(here, email, secret)
    await _sign_in_second(there, email, secret)
    assert (await there.get("/api/v1/exams")).status_code == 200

    await change(here, db, teacher)

    assert (await there.get("/api/v1/exams")).status_code == 401
    assert (await there.post("/api/v1/auth/refresh")).status_code == 401
    assert (await here.get("/api/v1/exams")).status_code == (200 if caller_stays else 401)


@pytest.mark.parametrize("factor", ["password", "totp"])
async def test_a_sign_in_that_overlaps_an_access_end_starts_again(
    client_factory: ClientFactory, db: AsyncSession, monkeypatch: pytest.MonkeyPatch, factor: str
) -> None:
    """A sign-in counts only for the access it began under."""
    here, admin = await client_factory(2)
    email = unique_email("end-overlap")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    if factor == "totp":
        login = await here.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
        assert login.json()["status"] == "factor_required"
    original = session_router.advance_sign_in

    async def overlapped(*args: Any, **kwargs: Any) -> Any:
        await end_all_access(db, teacher)
        await db.commit()
        return await original(*args, **kwargs)

    monkeypatch.setattr(session_router, "advance_sign_in", overlapped)
    if factor == "password":
        resp = await here.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    else:
        resp = await here.post("/api/v1/auth/factor/totp", json={"code": current_code(secret)})
    assert resp.status_code == 401
    assert resp.headers["code"] == "ERR_STEP_EXPIRED"

    monkeypatch.undo()
    await _sign_in_second(admin, email, secret)
    assert (await admin.get("/api/v1/exams")).status_code == 200


async def _changes(db: AsyncSession, teacher: Teacher, secret: bytes) -> dict[str, tuple[Any, str, str, Any]]:
    """Every request that changes factors, password, key copies or agent tokens: its module, method, path, body."""
    [passkey, *_] = await _add_passkeys(db, teacher, 2)
    teacher.allow_agent_access = True
    await db.commit()
    cid = base64.urlsafe_b64encode(passkey).decode().rstrip("=")
    confirm = {"factor": "password", "password": DEFAULT_PASSWORD}
    ceremony = {"handle": "h", "challenge_b64": "abcd", "credential_json": "{}", "supports_prf": True}
    return {
        "password": (session_router, "POST", "/auth/change-password", {"current_password": DEFAULT_PASSWORD, "new_password": "a-brand-new-one-99"}),
        "totp-enroll": (mfa_router, "POST", "/mfa/totp/enroll", None),
        "totp-confirm": (mfa_router, "POST", "/mfa/totp/confirm", {"code": current_code(secret)}),
        "backup-codes": (mfa_router, "POST", "/mfa/backup-codes/regenerate", None),
        "totp-remove": (mfa_router, "DELETE", "/mfa/totp", None),
        "passkey-add": (webauthn_router, "POST", "/webauthn/register/verify", ceremony),
        "passkey-remove": (webauthn_router, "DELETE", f"/webauthn/credentials/{cid}", None),
        "key-copies": (keys_router, "PUT", "/keys/envelopes", _payload(_envelope("password"), _envelope("recovery"))),
        "agent-token": (agent_tokens_router, "POST", "/user/agent-tokens", {"name": "t", "scopes": ["exams:read"], "confirmation": confirm}),
    }


@pytest.mark.parametrize(
    "change",
    ["password", "totp-enroll", "totp-confirm", "backup-codes", "totp-remove", "passkey-add", "passkey-remove", "key-copies", "agent-token"],
)
async def test_an_account_change_that_overlaps_an_access_end_is_refused(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch, change: str
) -> None:
    email = unique_email("end-change")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    await complete_login(client, email, secret)
    module, method, path, body = (await _changes(db, teacher, secret))[change]
    original = module.lock_current

    async def overlapped(session: AsyncSession, account: Teacher) -> None:
        began_under = account.sessions_valid_from
        await end_all_access(session, account)
        await session.flush()
        set_committed_value(account, "sessions_valid_from", began_under)
        await original(session, account)

    monkeypatch.setattr(module, "lock_current", overlapped)
    resp = await client.request(method, f"/api/v1{path}", json=body)
    assert (resp.status_code, resp.headers.get("code")) == (401, "ERR_STEP_EXPIRED"), resp.text


async def test_an_unfinished_sign_in_does_not_outlive_an_access_end(
    client: AsyncClient, db: AsyncSession
) -> None:
    email = unique_email("end-pending")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    await end_all_access(db, teacher)
    await db.commit()
    resp = await client.post("/api/v1/auth/factor/totp", json={"code": current_code(secret)})
    assert resp.status_code == 401


async def test_a_token_from_before_the_mark_ends_with_the_next_access_end(
    client: AsyncClient, db: AsyncSession
) -> None:
    """The update itself signs nobody out."""
    teacher = await create_teacher(db, unique_email("end-iat"))
    await enrol_totp(db, teacher)
    token = create_access_token(teacher.id, teacher.email, teacher.role, amr=["password", "totp"])
    claims = {k: v for k, v in decode_token(token).items() if k != "mark"}
    claims["iat"] -= 5
    old = jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    headers = {"Cookie": f"access_token={old}"}
    assert (await client.get("/api/v1/exams", headers=headers)).status_code == 200
    await end_all_access(db, teacher)
    await db.commit()
    assert (await client.get("/api/v1/exams", headers=headers)).status_code == 401


async def test_every_path_takes_the_account_before_its_other_rows(
    engine: AsyncEngine, client: AsyncClient, db: AsyncSession
) -> None:
    """One lock order for sign-in, refresh, password change and backup codes, so none of them can wait for each other in a circle."""
    order: list[str] = []

    def record(_conn: object, _cursor: object, sql: str, *_rest: object) -> None:
        if sql.split()[:4] == ["SELECT", "teachers.id", "FROM", "teachers"]:
            order.append("account")
        elif sql.startswith(ROW_WRITES):
            order.append("row")

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        teacher = await create_teacher(db, unique_email("end-order"))
        secret = await enrol_totp(db, teacher)
        [backup, *_] = await mfa.issue_backup_codes(db, teacher)
        await db.commit()
        order.clear()
        await complete_login(client, teacher.email, secret)
        assert "row" in order
        assert order[0] == "account"
        order.clear()
        assert await mfa.consume_backup_code(db, teacher, backup)
        await db.commit()
        # The code itself and the authenticator's last use.
        assert order == ["account", "row", "row"]
        order.clear()
        assert (await client.post("/api/v1/auth/refresh")).status_code == 200
        assert order == ["account", "row"]
        order.clear()
        await _change_password(client)
        assert order[0] == "account"
        assert "row" in order
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)
