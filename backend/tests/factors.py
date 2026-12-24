"""Shared helpers for signing a test client in through the real endpoints, like a browser does. A password alone yields no session (a passkey, or any two of password/passkey/TOTP), so these enrol an authenticator directly in the database first."""
from __future__ import annotations

import asyncio
import re
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock, patch

from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.mfa_credential import MfaCredential
from app.models.teacher import Teacher
from app.services import mfa as mfa_svc
from app.services import totp as totp_svc
from app.services.crypto import hash_password
from app.services.mfa_secret import encrypt_secret

DEFAULT_PASSWORD = "Password123!-ok"  # noqa: S105 - test fixture credential


def unique_email(prefix: str) -> str:
    """The test database is shared across the session, so every address is unique."""
    return f"{prefix}-{uuid.uuid4().hex[:8]}@school.example"


@contextmanager
def outbox() -> Iterator[AsyncMock]:
    """Capture outgoing mail instead of sending it (delivery reports success)."""
    with patch("app.services.email.send_email", return_value=True) as sent:
        yield sent


def mails_to(sent: AsyncMock, address: str) -> list[dict[str, Any]]:
    return [call.kwargs for call in sent.call_args_list if call.kwargs["to_email"] == address]


def token_in(mail: dict[str, Any], page: str) -> str:
    """The raw token from the ``/<page>?token=...`` link of a captured mail."""
    found = re.search(rf"/{page}\?token=([\w-]+)", mail["body_text"])
    assert found is not None, mail["body_text"]
    return found.group(1)


async def enrol_totp(db: AsyncSession, teacher: Teacher) -> bytes:
    """Give *teacher* a confirmed authenticator and return its secret."""
    secret = totp_svc.generate_secret()
    secret_ct, secret_iv = encrypt_secret(secret)
    db.add(
        MfaCredential(
            teacher_id=teacher.id,
            secret_ct=secret_ct,
            secret_iv=secret_iv,
            confirmed_at=datetime.now(tz=UTC),
        )
    )
    await db.commit()
    return secret


async def backup_confirmation(db: AsyncSession, teacher: Teacher) -> dict[str, str]:
    """A second factor proven again; a backup code, because the authenticator's current code went into the sign-in."""
    [code, *_] = await mfa_svc.issue_backup_codes(db, teacher)
    await db.commit()
    return {"factor": "backup_code", "code": code}


def current_code(secret: bytes, *, offset_steps: int = 0) -> str:
    return totp_svc.generate_code(secret, totp_svc.current_step(int(time.time())) + offset_steps)


async def create_teacher(
    db: AsyncSession,
    email: str,
    *,
    role: str = "teacher",
    password: str = DEFAULT_PASSWORD,
) -> Teacher:
    teacher = Teacher(
        email=email,
        password_hash=hash_password(password),
        role=role,
        approved_at=datetime.now(UTC),
    )
    db.add(teacher)
    await db.commit()
    return teacher


async def complete_login(
    client: AsyncClient,
    email: str,
    secret: bytes,
    *,
    password: str = DEFAULT_PASSWORD,
) -> None:
    """Drive password then authenticator, leaving the client holding a session."""
    first = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "factor_required"
    client.cookies.update(first.cookies)

    second = await client.post(
        "/api/v1/auth/factor/totp", json={"code": current_code(secret)}
    )
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "ok"
    client.cookies.update(second.cookies)


async def sign_in(
    client: AsyncClient,
    db: AsyncSession,
    email: str,
    *,
    role: str = "teacher",
    password: str = DEFAULT_PASSWORD,
) -> Teacher:
    """Create a teacher with two factors and sign the client in as them."""
    teacher = await create_teacher(db, email, role=role, password=password)
    secret = await enrol_totp(db, teacher)
    await complete_login(client, email, secret, password=password)
    return teacher


async def start_reset(client: AsyncClient, token: str) -> dict[str, object]:
    """Open a password reset with the emailed token. The token stands in for the password factor but is not, on its own, enough: mailbox access completing a reset is the bypass the second factor closes."""
    resp = await client.post("/api/v1/auth/reset/start", json={"token": token})
    assert resp.status_code == 200, resp.text
    client.cookies.update(resp.cookies)
    return dict(resp.json())


async def complete_reset(
    client: AsyncClient,
    token: str,
    new_password: str,
    secret: bytes | None = None,
) -> None:
    """Drive a whole reset: token, second factor where one exists, new password."""
    step = await start_reset(client, token)
    if step["status"] == "factor_required":
        assert secret is not None, "account has a second factor; pass its secret"
        second = await client.post(
            "/api/v1/auth/factor/totp", json={"code": current_code(secret)}
        )
        assert second.status_code == 200, second.text
        client.cookies.update(second.cookies)

    done = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "new_password": new_password}
    )
    assert done.status_code == 200, done.text


async def poll_compile_job(client: AsyncClient, job_id: str, **kwargs: Any) -> Response:
    """Poll a compile job like the browser does until it stops answering 202."""
    for _ in range(200):
        res = await client.get(f"/api/v1/compile/latex/jobs/{job_id}", **kwargs)
        if res.status_code != 202:
            return res
        await asyncio.sleep(0.01)
    raise AssertionError("compile job never finished")


async def compile_job(client: AsyncClient, json: dict[str, Any], **kwargs: Any) -> Response:
    """Start a compile job and poll it; returns the refusal when the start is refused, else the job's outcome."""
    start = await client.post("/api/v1/compile/latex/jobs", json=json, **kwargs)
    if start.status_code != 202:
        return start
    return await poll_compile_job(client, start.json()["job_id"], **kwargs)
