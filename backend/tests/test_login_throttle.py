"""Per-account login cooloff. The suite runs with RATE_LIMIT_ENABLED=false (see conftest), which also switches the throttle off by default, so each test enables it explicitly and restores the previous setting."""
from __future__ import annotations

import time
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

import pytest
import pytest_asyncio
from httpx import AsyncClient
from limits.storage import storage_from_string
from limits.strategies import FixedWindowRateLimiter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.middleware import rate_limit
from app.models.teacher import Teacher
from app.services import ephemeral_store, login_throttle
from app.services.crypto import hash_password

from .factors import sign_in

_PASSWORD = "s3cr3t!!-min12"  # noqa: S105 - test fixture credential


@pytest_asyncio.fixture
async def throttling(monkeypatch: pytest.MonkeyPatch) -> AsyncGenerator[None, None]:
    monkeypatch.setattr(settings, "LOGIN_THROTTLE_ENABLED", True)
    monkeypatch.setattr(settings, "LOGIN_MAX_FAILED_ATTEMPTS", 3)
    login_throttle.reset_memory_store()
    yield
    login_throttle.reset_memory_store()


async def _create_teacher(db: AsyncSession, email: str) -> Teacher:
    teacher = Teacher(
        email=email,
        password_hash=hash_password(_PASSWORD),
        role="teacher",
        approved_at=datetime.now(UTC),
    )
    db.add(teacher)
    await db.commit()
    return teacher


async def _fail_login(client: AsyncClient, email: str) -> int:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "definitely-the-wrong-one"},
    )
    return resp.status_code


@pytest.mark.asyncio
async def test_repeated_failures_lock_the_account(
    client: AsyncClient, db: AsyncSession, throttling: None
) -> None:
    email = "lockme@example.com"
    await _create_teacher(db, email)

    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS):
        assert await _fail_login(client, email) == 401

    resp = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": _PASSWORD}
    )
    assert resp.status_code == 429
    assert resp.headers.get("code") == "ERR_ACCOUNT_LOCKED"
    assert int(resp.headers["Retry-After"]) > 0


@pytest.mark.asyncio
async def test_lock_is_mirrored_on_the_teacher_row(
    client: AsyncClient, db: AsyncSession, throttling: None
) -> None:
    email = "mirror@example.com"
    await _create_teacher(db, email)

    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS):
        await _fail_login(client, email)

    result = await db.execute(select(Teacher).where(Teacher.email == email))
    teacher = result.scalar_one()
    await db.refresh(teacher)
    assert teacher.locked_until is not None


@pytest.mark.asyncio
async def test_success_clears_the_counter(
    client: AsyncClient, db: AsyncSession, throttling: None
) -> None:
    email = "clearme@example.com"
    await _create_teacher(db, email)

    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS - 1):
        assert await _fail_login(client, email) == 401

    ok = await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
    assert ok.status_code == 200

    # The counter was reset, so a fresh run of failures is needed to lock again.
    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS - 1):
        assert await _fail_login(client, email) == 401


@pytest.mark.asyncio
async def test_unknown_account_is_throttled_the_same_way(
    client: AsyncClient, throttling: None
) -> None:
    """A locked account and an unknown one must not be distinguishable."""
    email = "ghost@example.com"
    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS):
        assert await _fail_login(client, email) == 401

    resp = await _fail_login(client, email)
    assert resp == 429


@pytest.mark.asyncio
async def test_an_unreachable_redis_does_not_stall_the_login(
    client: AsyncClient, db: AsyncSession, throttling: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The throttle must fail fast: an unreachable Redis may not stall the login. `Redis.from_url()` leaves `socket_connect_timeout` unset, so redis-py waits for the OS connect timeout (~2 min on Linux) and the browser reports the server down: worse than guessing."""
    email = "redis-down@example.com"
    await _create_teacher(db, email)

    monkeypatch.setattr(settings, "RATE_LIMIT_STORAGE_URI", "redis://192.0.2.1:6379/0")  # TEST-NET-1, unroutable
    ephemeral_store.reset()
    try:
        started = time.monotonic()
        resp = await client.post(
            "/api/v1/auth/login", json={"email": email, "password": _PASSWORD}
        )
        elapsed = time.monotonic() - started

        # The request still succeeds — the in-process store carries it.
        assert resp.status_code == 200
        # Comfortably inside the frontend's 25s abort, and nowhere near the ~130s an unbounded connect would take.
        assert elapsed < 10, f"login took {elapsed:.1f}s with Redis unreachable"
    finally:
        ephemeral_store.reset()


@pytest.mark.asyncio
async def test_a_two_factor_sign_in_completes_without_redis(
    client: AsyncClient, db: AsyncSession, throttling: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "RATE_LIMIT_STORAGE_URI", "redis://192.0.2.1:6379/0")
    ephemeral_store.reset()
    try:
        await sign_in(client, db, "redis-down-totp@example.com")
        assert (await client.get("/api/v1/exams")).status_code == 200
    finally:
        ephemeral_store.reset()


@pytest.mark.asyncio
async def test_the_circuit_breaker_stops_retrying_a_dead_redis(
    client: AsyncClient, db: AsyncSession, throttling: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """One outage should cost one timeout, not one per request."""
    email = "redis-down-twice@example.com"
    await _create_teacher(db, email)

    monkeypatch.setattr(settings, "RATE_LIMIT_STORAGE_URI", "redis://192.0.2.1:6379/0")
    ephemeral_store.reset()
    try:
        await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})

        started = time.monotonic()
        await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
        elapsed = time.monotonic() - started

        # Second attempt skips Redis entirely while the circuit is open.
        assert elapsed < 2, f"second login took {elapsed:.1f}s; circuit did not open"
    finally:
        ephemeral_store.reset()


@pytest.mark.asyncio
async def test_the_rate_limiter_falls_back_when_redis_is_unreachable(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """slowapi on an unreachable Redis must neither answer 500 nor block the event loop: it falls back to in-memory counters."""
    email = "limiter-redis-down@example.com"
    await _create_teacher(db, email)

    uri = "redis://192.0.2.1:6379/0"  # TEST-NET-1, unroutable
    # slowapi has no public hook to swap its storage, so the test patches the attributes its decorator reads.
    storage = storage_from_string(uri, **rate_limit._storage_options(uri))
    monkeypatch.setattr(rate_limit.limiter, "enabled", True)
    monkeypatch.setattr(rate_limit.limiter, "_storage", storage)
    monkeypatch.setattr(rate_limit.limiter, "_limiter", FixedWindowRateLimiter(storage))
    monkeypatch.setattr(rate_limit.limiter, "_storage_dead", False)

    try:
        body = {"email": email, "password": _PASSWORD}
        started = time.monotonic()
        first = await client.post("/api/v1/auth/login", json=body)
        first_elapsed = time.monotonic() - started
        assert first.status_code == 200, first.text
        assert first_elapsed < 5, f"login took {first_elapsed:.1f}s with the limiter's Redis down"

        started = time.monotonic()
        second = await client.post("/api/v1/auth/login", json=body)
        second_elapsed = time.monotonic() - started
        assert second.status_code == 200, second.text
        assert second_elapsed < 2, f"second login took {second_elapsed:.1f}s; fallback not used"
    finally:
        rate_limit.limiter._fallback_storage.reset()  # later tests start with clean counters


@pytest.mark.asyncio
async def test_second_factor_failures_survive_a_correct_password(
    client: AsyncClient, db: AsyncSession, throttling: None
) -> None:
    """S2: password plus wrong codes in a loop must lock; the password must not reset the count."""
    from .factors import current_code, enrol_totp

    email = "totp-guess@example.com"
    teacher = await _create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    wrong = f"{(int(current_code(secret)) + 500_000) % 1_000_000:06d}"

    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS):
        first = await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
        assert first.status_code == 200, first.text
        client.cookies.update(first.cookies)
        guess = await client.post("/api/v1/auth/factor/totp", json={"code": wrong})
        assert guess.status_code == 401

    locked = await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
    assert locked.status_code == 429
    assert locked.headers.get("code") == "ERR_ACCOUNT_LOCKED"


@pytest.mark.asyncio
async def test_a_full_session_clears_second_factor_failures(
    client: AsyncClient, db: AsyncSession, throttling: None
) -> None:
    from .factors import complete_login, current_code, enrol_totp

    email = "totp-clear@example.com"
    teacher = await _create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    wrong = f"{(int(current_code(secret)) + 500_000) % 1_000_000:06d}"

    async def guess_once() -> None:
        first = await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
        client.cookies.update(first.cookies)
        assert (await client.post("/api/v1/auth/factor/totp", json={"code": wrong})).status_code == 401

    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS - 1):
        await guess_once()
    await complete_login(client, email, secret, password=_PASSWORD)
    for _ in range(settings.LOGIN_MAX_FAILED_ATTEMPTS - 1):
        await guess_once()
    again = await client.post("/api/v1/auth/login", json={"email": email, "password": _PASSWORD})
    assert again.status_code == 200


@pytest.mark.asyncio
async def test_incr_counts_atomically_in_the_fallback() -> None:
    ephemeral_store.reset()
    assert [await ephemeral_store.incr("k", 60) for _ in range(3)] == [1, 2, 3]
    assert await ephemeral_store.incr("k", 60, -1) == 2
    assert await ephemeral_store.get("k") == 2
