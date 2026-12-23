"""Tests for the auth/config hardening controls. Covers: production SECRET_KEY validation, the registration password policy, logout cookie clearing, and the CSRF origin backstop."""
from __future__ import annotations

import re
import time
import uuid
from datetime import UTC, datetime, timedelta

import click
import jwt
import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession

from app import cli_common
from app.config import PLACEHOLDER_SECRET_KEYS, Settings, settings
from app.models.teacher import Teacher
from app.services.account_lock import account_lock
from app.services.crypto import hash_password
from app.services.jwt import create_access_token, decode_token, session_ended
from app.services.password_reset import apply_new_password, create_and_send_reset_token

from .factors import create_teacher, sign_in, start_reset

STRONG_KEY = "b9f2c1a0" * 8  # 64 chars, stands in for `openssl rand -hex 32`


# --- SECRET_KEY validation -------------------------------------------------


@pytest.mark.parametrize("placeholder", sorted(PLACEHOLDER_SECRET_KEYS))
def test_production_rejects_placeholder_secret_key(placeholder: str) -> None:
    with pytest.raises(ValidationError, match="placeholder"):
        Settings(ENVIRONMENT="production", SECRET_KEY=placeholder)


def test_production_rejects_short_secret_key() -> None:
    with pytest.raises(ValidationError, match="at least 32 characters"):
        Settings(ENVIRONMENT="production", SECRET_KEY="too-short")


def test_production_accepts_strong_secret_key() -> None:
    settings = Settings(ENVIRONMENT="production", SECRET_KEY=STRONG_KEY)
    assert settings.SECRET_KEY == STRONG_KEY


def test_development_still_allows_placeholder_secret_key() -> None:
    """Local dev must stay frictionless — the gate is production-only."""
    placeholder = next(iter(PLACEHOLDER_SECRET_KEYS))
    settings = Settings(ENVIRONMENT="development", SECRET_KEY=placeholder)
    assert settings.is_dev


def test_rate_limit_storage_defaults_to_redis_outside_dev() -> None:
    settings = Settings(
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        REDIS_URL="redis://cache:6379/1",
        RATE_LIMIT_STORAGE_URI="",  # unset; conftest exports memory:// for the suite
    )
    assert settings.RATE_LIMIT_STORAGE_URI == "redis://cache:6379/1"


def test_rate_limit_storage_defaults_to_memory_in_dev() -> None:
    settings = Settings(ENVIRONMENT="development", RATE_LIMIT_STORAGE_URI="")
    assert settings.RATE_LIMIT_STORAGE_URI == "memory://"


def test_dev_origin_regex_in_dev() -> None:
    settings = Settings(_env_file=None, ENVIRONMENT="development")
    assert settings.dev_origin_regex is not None
    pattern = re.compile(settings.dev_origin_regex)
    assert pattern.fullmatch("http://localhost:8000")
    assert pattern.fullmatch("http://127.0.0.1:9999")
    assert not pattern.fullmatch("https://sub.valentin-herrmann.com")
    assert not pattern.fullmatch("https://attacker.com")


def test_production_allows_only_listed_origins_by_default() -> None:
    """S7: no wildcard subdomain may pass the origin guard."""
    settings = Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG_KEY)
    assert settings.dev_origin_regex is None


def test_frontend_origins_default_to_frontend_url() -> None:
    settings = Settings(
        _env_file=None,
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        FRONTEND_URL="https://examance.example.org/",
    )
    assert settings.FRONTEND_ORIGINS == ["https://examance.example.org"]


def test_leftover_cors_settings_admit_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Issue #198 dropped CORS_ALLOWED_ORIGINS and CORS_ALLOWED_ORIGIN_REGEX; an old .env that still sets them must not widen what the origin guard accepts."""
    monkeypatch.setenv("CORS_ALLOWED_ORIGIN_REGEX", r"https://.*")
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", '["https://attacker.example"]')
    settings = Settings(
        _env_file=None,
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        FRONTEND_URL="https://examance.example.org/",
    )
    assert settings.dev_origin_regex is None
    assert settings.FRONTEND_ORIGINS == ["https://examance.example.org"]


def test_production_rejects_short_initial_admin_password() -> None:
    with pytest.raises(ValidationError, match="at least 12 characters"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY=STRONG_KEY,
            INITIAL_ADMIN_PASSWORD="too-short",
        )


# --- FRONTEND_URL / email link validation -----------------------------------


def test_production_rejects_blocklisted_frontend_url_when_smtp_configured() -> None:
    """Reset links on *.pages.dev get the mail bounced by relays with a (B-URL) rule."""
    with pytest.raises(ValidationError, match="blocklists"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY=STRONG_KEY,
            SMTP_HOST="mail.example.com",
            FRONTEND_URL="https://preview.examance.pages.dev/",
        )


def test_blocklisted_frontend_url_allowed_without_smtp() -> None:
    """No SMTP host means no mail is sent, so the link domain cannot bounce anything."""
    settings = Settings(
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        FRONTEND_URL="https://preview.examance.pages.dev/",
    )
    assert settings.FRONTEND_URL == "https://preview.examance.pages.dev/"


def test_development_allows_blocklisted_frontend_url() -> None:
    settings = Settings(
        ENVIRONMENT="development",
        SMTP_HOST="mail.example.com",
        FRONTEND_URL="https://preview.examance.pages.dev/",
    )
    assert settings.SMTP_HOST == "mail.example.com"


def test_custom_domain_frontend_url_accepted_with_smtp() -> None:
    settings = Settings(
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        SMTP_HOST="mail.example.com",
        FRONTEND_URL="https://preview.examance.valentin-herrmann.com/",
    )
    assert settings.FRONTEND_URL.endswith("valentin-herrmann.com/")


def test_blocklist_matches_only_on_domain_boundary() -> None:
    """'mypages.dev' merely ends in the same letters — it must not be blocked."""
    settings = Settings(
        ENVIRONMENT="production",
        SECRET_KEY=STRONG_KEY,
        SMTP_HOST="mail.example.com",
        FRONTEND_URL="https://mypages.dev/",
    )
    assert settings.FRONTEND_URL == "https://mypages.dev/"


# --- Password policy --------------------------------------------------------


@pytest.mark.asyncio
async def test_reset_password_rejects_short_password(
    client: AsyncClient, db: AsyncSession
) -> None:
    """The password policy still applies at the end of a real reset."""
    teacher = await create_teacher(db, "shortpw-reset@example.com")
    raw_token, _ = await create_and_send_reset_token(db, teacher)
    await start_reset(client, raw_token)

    resp = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_token, "new_password": "sh0rt!"},
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_login_does_not_enforce_a_password_minimum(client: AsyncClient) -> None:
    """A 422 here would tell an attacker the policy applied to a real account."""
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "x"},
    )
    assert resp.status_code == 401


# --- Logout cookie clearing ------------------------------------------------


@pytest.mark.asyncio
async def test_logout_clears_cookies_with_matching_attributes(
    client: AsyncClient, db: AsyncSession
) -> None:
    """A cookie delete whose attributes differ from the set can be refused, leaving the session alive. The delete must repeat the set attributes (Secure, SameSite=Strict, HttpOnly)."""
    teacher = Teacher(
        email="logout-attrs@example.com",
        password_hash=hash_password("twelve-chars-plus"),
        role="teacher",
        approved_at=datetime.now(UTC),
    )
    db.add(teacher)
    await db.commit()

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "logout-attrs@example.com", "password": "twelve-chars-plus"},
    )
    client.cookies.update(login_resp.cookies)

    resp = await client.post("/api/v1/auth/logout")
    assert resp.status_code == 204

    set_cookies = resp.headers.get_list("set-cookie")
    # Access cookie, refresh cookie, and the refresh cookie on its legacy path (issue #287).
    assert len(set_cookies) == 3, set_cookies
    refresh_paths = {h.split("Path=")[1].split(";")[0] for h in set_cookies if h.startswith("refresh_token=")}
    assert refresh_paths == {"/api/v1/auth", "/api/v1/auth/refresh"}
    for header in set_cookies:
        lowered = header.lower()
        assert "secure" in lowered, header
        assert "samesite=strict" in lowered, header
        assert "httponly" in lowered, header


# --- CSRF origin backstop --------------------------------------------------


@pytest.mark.asyncio
async def test_state_changing_request_from_foreign_origin_is_rejected(
    client: AsyncClient,
) -> None:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
        headers={"Origin": "https://attacker.example"},
    )
    assert resp.status_code == 403
    assert resp.json()["code"] == "ERR_ORIGIN_REJECTED"


@pytest.mark.asyncio
async def test_state_changing_request_from_allowed_origin_passes_guard(
    client: AsyncClient,
) -> None:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
        headers={"Origin": "http://localhost:5173"},
    )
    # Reaches the handler; credentials are wrong, so 401 rather than 403.
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_regex_allowed_origin_passes_guard(client: AsyncClient) -> None:
    # The suite runs in development, whose regex admits loopback origins on any port.
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
        headers={"Origin": "http://127.0.0.1:4173"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_unlisted_subdomain_is_refused_by_guard(client: AsyncClient) -> None:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
        headers={"Origin": "https://exams.valentin-herrmann.com"},
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_origin_regex_is_not_suffix_extendable(client: AsyncClient) -> None:
    """`https://x.valentin-herrmann.com.attacker.test` must not match."""
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
        headers={"Origin": "https://x.valentin-herrmann.com.attacker.test"},
    )
    assert resp.status_code == 403


# --- Body size limit -------------------------------------------------------


@pytest.mark.asyncio
async def test_oversized_body_rejected_by_content_length(client: AsyncClient) -> None:
    from app.config import settings

    resp = await client.post(
        "/api/v1/compile/latex/jobs",
        content=b"x" * (settings.BODY_LIMIT_COMPILE + 1),
        headers={"Content-Type": "application/json"},
    )
    assert resp.status_code == 413
    assert resp.json()["code"] == "ERR_PAYLOAD_TOO_LARGE"


@pytest.mark.asyncio
async def test_oversized_chunked_body_rejected(client: AsyncClient) -> None:
    """A chunked request carries no Content-Length, so the header check alone would let an unbounded body stream straight into memory."""
    from app.config import settings

    chunk = b"x" * 64_000
    chunks = (settings.BODY_LIMIT_COMPILE // len(chunk)) + 4

    async def body_stream():
        for _ in range(chunks):
            yield chunk

    resp = await client.post(
        "/api/v1/compile/latex/jobs",
        content=body_stream(),
        headers={"Content-Type": "application/json"},
    )
    assert "content-length" not in {k.lower() for k in resp.request.headers}
    assert resp.status_code == 413, resp.status_code


@pytest.mark.asyncio
async def test_malformed_content_length_is_a_400_not_a_500(client: AsyncClient) -> None:
    resp = await client.post(
        "/api/v1/compile/latex/jobs",
        content=b"{}",
        headers={"Content-Type": "application/json", "Content-Length": "not-a-number"},
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_requests_without_origin_are_allowed(client: AsyncClient) -> None:
    """Non-browser clients (CLI, server-to-server) send no Origin header."""
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "victim@example.com", "password": "twelve-chars-plus"},
    )
    assert resp.status_code == 401


# --- Operator CLI (issue #294) ----------------------------------------------


def test_schema_hint_never_prints_the_database_password(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        cli_common.settings, "DATABASE_URL", "postgresql+asyncpg://app:hunter2secret@db:5432/examance"
    )
    missing = Exception("relation does not exist: undefined table")
    with pytest.raises(click.ClickException) as raised:
        cli_common.raise_schema_hint(missing)
    message = raised.value.message
    assert "hunter2secret" not in message
    assert "postgresql+asyncpg://db/examance" in message


@pytest.mark.asyncio
async def test_cli_password_reset_signs_out_every_session(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await sign_in(client, db, "cli-reset@example.com")
    before = teacher.password_changed_at
    await apply_new_password(db, teacher, "a-new-long-password")
    await db.commit()
    assert teacher.password_changed_at is not None
    assert teacher.password_changed_at != before
    assert (await client.post("/api/v1/auth/refresh")).status_code == 401


def test_rekey_has_its_own_body_limit() -> None:
    """Regression for #290: a rekey of many pseudonyms is not held to the 256 KB default."""
    from app.config import settings
    from app.middleware.body_limit import BodyLimitMiddleware

    middleware = BodyLimitMiddleware(app=lambda *_: None)  # type: ignore[arg-type]  # never called
    path = "/api/v1/exams/7f1c2e4a-0000-4000-8000-000000000001/pseudonyms/rekey"
    assert middleware._get_limit(path, "POST") == settings.BODY_LIMIT_REKEY


def test_the_account_lock_leaves_rows_that_reference_it_free() -> None:
    sql = str(account_lock(uuid.uuid4()).compile(dialect=postgresql.dialect()))
    assert sql.endswith("FOR NO KEY UPDATE")


def test_a_token_without_a_mark_is_compared_by_its_issue_time() -> None:
    now = int(time.time())
    assert session_ended({"iat": now}, datetime.now(UTC) + timedelta(hours=1)) is False
    assert session_ended({"iat": now - 5}, datetime.now(UTC)) is True
    assert session_ended({"iat": now - 5}, None) is False


def test_a_token_is_good_for_the_mark_it_was_issued_under_only() -> None:
    """Exact within one second, and whatever the clock does."""
    ended = datetime.now(UTC)
    for valid_from in (None, ended, ended + timedelta(hours=1)):
        claims = decode_token(
            create_access_token(uuid.uuid4(), "mark@example.com", "teacher", valid_from=valid_from)
        )
        assert session_ended(claims, valid_from) is False
        # As SQLite hands it back.
        assert session_ended(claims, valid_from and valid_from.replace(tzinfo=None)) is False
        assert session_ended(claims, ended + timedelta(microseconds=1)) is True


@pytest.mark.parametrize("missing", ["exp", "sub", "type"])
def test_a_token_without_a_required_claim_is_refused(missing: str) -> None:
    claims = {"exp": int(time.time()) + 60, "sub": str(uuid.uuid4()), "type": "access"}
    del claims[missing]
    token = jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    with pytest.raises(jwt.MissingRequiredClaimError):
        decode_token(token)


def test_only_shared_secret_algorithms_are_accepted() -> None:
    assert Settings(ENVIRONMENT="development", JWT_ALGORITHM="HS512").JWT_ALGORITHM == "HS512"
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="development", JWT_ALGORITHM="none")
