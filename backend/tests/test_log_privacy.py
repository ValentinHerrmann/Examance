"""The server log has no request lines, client addresses or mail recipients; the audit log writes the client address as a keyed hash."""
from __future__ import annotations

import hashlib
import logging
import re
import smtplib
from pathlib import Path
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app import main  # noqa: F401 - configures logging
from app.config import settings
from app.middleware import rate_limit  # noqa: F401 - installs the slowapi log filter
from app.services import email as email_svc
from app.services.crypto import hash_ip

from .factors import sign_in

_ROOT = Path(__file__).resolve().parent.parent.parent
_RECIPIENT = "student@example.org"


@pytest.mark.parametrize("name", ["backend/Dockerfile", "deploy/docker-compose.deploy.yml"])
def test_the_api_runs_without_an_access_log(name: str) -> None:
    text = (_ROOT / name).read_text(encoding="utf-8")
    assert re.search(r'--no-access-log[\s",-]+ws[\s",-]+none\b', text)


def test_the_latex_worker_runs_without_an_access_log() -> None:
    text = (_ROOT / "deploy/docker-compose.deploy.yml").read_text(encoding="utf-8")
    command = next(line for line in text.splitlines() if "app.latex_worker:app" in line)
    assert "--no-access-log" in command


def test_the_api_has_no_websocket_route() -> None:
    """The start command switches WebSockets off (`--ws none`)."""
    sources = (_ROOT / "backend/app").rglob("*.py")
    assert not [path for path in sources if "websocket" in path.read_text(encoding="utf-8").lower()]


@pytest.mark.asyncio
async def test_outgoing_calls_are_not_logged(caplog: pytest.LogCaptureFixture) -> None:
    transport = httpx.MockTransport(lambda _request: httpx.Response(200))
    with caplog.at_level("INFO"):
        async with httpx.AsyncClient(transport=transport) as outgoing:
            await outgoing.get("https://artemis.example.org/api/conversations/42")
    assert "artemis.example.org" not in caplog.text


def test_address_hash_is_keyed(monkeypatch: pytest.MonkeyPatch) -> None:
    first = hash_ip("203.0.113.7")
    assert first == hash_ip("203.0.113.7")
    assert first != hashlib.sha256(b"203.0.113.7").hexdigest()
    monkeypatch.setattr(settings, "SECRET_KEY", "another-key-" * 4)
    assert hash_ip("203.0.113.7") != first
    assert hash_ip("") is None


def test_rate_limit_warning_names_no_address(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("WARNING"):
        logging.getLogger("slowapi").warning(
            "ratelimit %s (%s) exceeded at endpoint: %s", "30 per 1 minute", "203.0.113.7", "/api/v1/x"
        )
    assert "30 per 1 minute" in caplog.text
    assert "/api/v1/x" in caplog.text
    assert "203.0.113.7" not in caplog.text


@pytest.mark.parametrize(
    ("error", "logged"),
    [
        (smtplib.SMTPDataError(554, f"5.7.1 <{_RECIPIENT}> rejected".encode()), "SMTPDataError (SMTP 554)"),
        (smtplib.SMTPRecipientsRefused({_RECIPIENT: (550, b"no such user")}), "SMTPRecipientsRefused"),
        (ConnectionRefusedError(111, "Connection refused"), "Connection refused"),
    ],
)
def test_failed_mail_logs_no_recipient(
    error: Exception, logged: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def failing_smtp(*_args: Any, **_kwargs: Any) -> None:
        raise error

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_svc.smtplib, "SMTP", failing_smtp)
    assert not email_svc._send_sync(_RECIPIENT, "Subject", "body")
    assert logged in caplog.text
    assert _RECIPIENT not in caplog.text


@pytest.mark.asyncio
async def test_unconfigured_mail_logs_no_recipient(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(settings, "SMTP_HOST", None)
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    assert not await email_svc.send_email(_RECIPIENT, "Subject", "body")
    assert not email_svc._send_sync(_RECIPIENT, "Subject", "body")
    assert "SMTP_HOST is not configured" in caplog.text
    assert _RECIPIENT not in caplog.text


@pytest.mark.asyncio
async def test_audit_listing_returns_no_hashes(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "audit-list@example.com", role="admin")
    entries = (await client.get("/api/v1/admin/audit")).json()
    assert entries
    assert all("ip_hash" not in e and "target_hash" not in e for e in entries)
