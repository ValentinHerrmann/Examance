"""Short-lived shared counters and markers: Redis if configured, else an in-process dict. All of it expires and is safe to lose. Runs on the login path, so it must fail fast (backend/CLAUDE.md). Keys are hashed by callers where they would otherwise be personal data."""
from __future__ import annotations

import asyncio
import logging
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from app.config import settings
from app.services.tokens import sha256_hex

if TYPE_CHECKING:
    from redis.asyncio import Redis

logger = logging.getLogger(__name__)

# Fallback store: key -> (value, expiry as monotonic seconds).
_memory: dict[str, tuple[int, float]] = {}
# Keys spent by `take` -> expiry as monotonic seconds, so a marker stays spent when Redis returns still holding it.
_spent: dict[str, float] = {}
# Fallback for timestamped sets: key -> member -> last seen (wall-clock seconds). Presence fallback: key -> (members with last-seen time, key expiry as time.time()).
_members: dict[str, tuple[dict[str, float], float]] = {}

# Redis is a cache in front of a fallback that always works, so these are set to "answer quickly or get out of the way" rather than to ride out a blip.
CONNECT_TIMEOUT_SECONDS = 0.5
OPERATION_TIMEOUT_SECONDS = 0.5
# Outer bound. Covers the case a socket timeout does not: a peer that completes the TCP handshake and then never answers.
_DEADLINE_SECONDS = 1.0
# How long to stop trying after a failure. Long enough that a sustained outage costs one timeout per minute rather than one per request.
_CIRCUIT_OPEN_SECONDS = 60.0

_client: Redis[bytes] | None = None
_circuit_open_until = 0.0
# The fallback otherwise only drops a key when it is read again; sweep it at most this often.
_SWEEP_INTERVAL_SECONDS = 60.0
_next_sweep = 0.0


def uses_redis() -> bool:
    uri = settings.RATE_LIMIT_STORAGE_URI
    return uri.startswith(("redis://", "rediss://"))


def _circuit_is_open() -> bool:
    return time.monotonic() < _circuit_open_until


def _trip_circuit(exc: BaseException) -> None:
    global _circuit_open_until
    _circuit_open_until = time.monotonic() + _CIRCUIT_OPEN_SECONDS
    logger.warning(
        "Ephemeral store: Redis unavailable (%s). Falling back to the in-process "
        "store and not retrying for %.0fs.",
        exc.__class__.__name__,
        _CIRCUIT_OPEN_SECONDS,
    )


def _get_client() -> Redis[bytes] | None:
    """One client for the process. Reconnection is redis-py's problem, not ours."""
    global _client
    if _client is None:
        try:
            from redis.asyncio import Redis

            _client = Redis.from_url(
                settings.RATE_LIMIT_STORAGE_URI,
                socket_connect_timeout=CONNECT_TIMEOUT_SECONDS,
                socket_timeout=OPERATION_TIMEOUT_SECONDS,
            )
        except Exception as exc:  # noqa: BLE001  # degrade, never break the request
            _trip_circuit(exc)
            return None
    return _client


async def _call(operation: str, *args: Any) -> Any | None:
    """Run one Redis command, or give up quickly. Returns None both when Redis is unusable and when the command returned nothing; callers treat both alike, which is what makes losing the store safe."""
    if not uses_redis() or _circuit_is_open():
        return None
    client = _get_client()
    if client is None:
        return None
    try:
        return await asyncio.wait_for(
            getattr(client, operation)(*args), timeout=_DEADLINE_SECONDS
        )
    except Exception as exc:  # noqa: BLE001  # degrade, never break the request
        _trip_circuit(exc)
        return None


async def _pipeline(*commands: tuple[Any, ...]) -> list[Any] | None:
    """Run several commands in one round trip (no transaction); same fail-fast rules as _call."""
    if not uses_redis() or _circuit_is_open():
        return None
    client = _get_client()
    if client is None:
        return None
    try:
        pipe = client.pipeline(transaction=False)
        for operation, *args in commands:
            getattr(pipe, operation)(*args)
        result: list[Any] = await asyncio.wait_for(pipe.execute(), timeout=_DEADLINE_SECONDS)
        return result
    except Exception as exc:  # noqa: BLE001
        # Degrade, never break the request.
        _trip_circuit(exc)
        return None


def _sweep_memory() -> None:
    global _next_sweep
    now = time.monotonic()
    if now < _next_sweep:
        return
    _next_sweep = now + _SWEEP_INTERVAL_SECONDS
    for key in [k for k, (_, expires_at) in _memory.items() if expires_at <= now]:
        _memory.pop(key, None)
    for key in [k for k, expires_at in _spent.items() if expires_at <= now]:
        _spent.pop(key, None)


def _prune_members(now: float) -> None:
    for key in [k for k, (_, expires_at) in _members.items() if expires_at <= now]:
        _members.pop(key, None)


async def get(key: str) -> int | None:
    """The stored integer for *key*, or None when absent or expired."""
    raw = await _call("get", key)
    if raw is not None:
        try:
            return int(raw)
        except (TypeError, ValueError):
            return None

    entry = _memory.get(key)
    if entry is None:
        return None
    value, expires_at = entry
    if expires_at <= time.monotonic():
        _memory.pop(key, None)
        return None
    return value


async def set(key: str, value: int, ttl_seconds: int) -> None:  # noqa: A001 - mirrors Redis
    """Store *value* under *key*. Written to both stores rather than one: if Redis is reachable now but not on the read, the in-process copy still answers on this worker."""
    ttl = max(ttl_seconds, 1)
    await _call("set", key, value, ttl)
    _sweep_memory()
    _spent.pop(key, None)
    _memory[key] = (value, time.monotonic() + ttl)


async def incr(key: str, ttl_seconds: int, amount: int = 1) -> int:
    """Add *amount* to the counter *key* atomically, (re)start its TTL and return the new value. Redis INCRBY when reachable (shared across workers); the local copy mirrors it and stands in otherwise. No await between the local read and write, so the fallback is atomic too."""
    ttl = max(ttl_seconds, 1)
    result = await _pipeline(("incrby", key, amount), ("expire", key, ttl))
    _sweep_memory()
    now = time.monotonic()
    if result is not None:
        value = int(result[0])
    else:
        entry = _memory.get(key)
        value = (entry[0] if entry is not None and entry[1] > now else 0) + amount
    _memory[key] = (value, now + ttl)
    return value


async def delete(*keys: str) -> None:
    if keys:
        await _call("delete", *keys)
    for key in keys:
        _memory.pop(key, None)


async def take(key: str) -> bool:
    """Delete *key* and report whether it was present, in one step, so a marker is spent once. Redis decides when it answers, the local copy while it is unreachable; a marker this process already spent stays spent either way."""
    deleted = await _call("delete", key)
    # No await below: two concurrent calls must not both pass.
    now = time.monotonic()
    entry = _memory.pop(key, None)
    if _spent.get(key, 0.0) > now:
        return False
    live = entry is not None and entry[1] > now
    if entry is not None and live:
        _spent[key] = entry[1]
    return int(deleted) > 0 if deleted is not None else live


async def mark_member(key: str, member: str, ttl_seconds: int) -> None:
    """Record *member* as seen now in the timestamped set *key* (presence, issue #130)."""
    now = time.time()
    if uses_redis():
        await _pipeline(
            ("zadd", key, {member: now}),
            ("zremrangebyscore", key, "-inf", now - ttl_seconds),
            ("expire", key, max(ttl_seconds, 1)),
        )
        return
    _prune_members(now)
    members = _members.setdefault(key, ({}, 0.0))[0]
    members[member] = now
    _members[key] = (members, now + ttl_seconds)
    for stale in [m for m, seen in members.items() if seen <= now - ttl_seconds]:
        members.pop(stale, None)


async def members_since(key: str, since_seconds: int) -> list[str] | None:
    """Members of *key* seen within the last *since_seconds*; None when Redis is configured but unreachable, so a caller can say "unknown" instead of reporting nobody."""
    cutoff = time.time() - since_seconds
    if uses_redis():
        raw = await _call("zrangebyscore", key, cutoff, "+inf")
        if raw is None:
            return None
        return [m.decode() if isinstance(m, bytes) else str(m) for m in raw]
    _prune_members(time.time())
    members = _members.get(key, ({}, 0.0))[0]
    return [m for m, seen in members.items() if seen > cutoff]


def reset() -> None:
    """Drop the in-process fallback store and the circuit state. Test helper."""
    global _circuit_open_until, _next_sweep
    _memory.clear()
    _spent.clear()
    _members.clear()
    _circuit_open_until = 0.0
    _next_sweep = 0.0


async def check_reachable() -> bool:
    """Probe the configured store once, for a startup log line. A misconfigured REDIS_URL otherwise degrades silently to per-process counters; the default ``redis://localhost:6379/0`` points at the container itself inside Docker."""
    if not uses_redis():
        return False
    reset()
    return await _call("ping") is not None


_DAY_SECONDS = 24 * 60 * 60


@dataclass(frozen=True)
class DailyReservation:
    """Units reserved from an account's daily quota by `reserve_daily_quota`; `release` gives them back, all or *amount* of them, when they are not used."""

    key: str
    amount: int

    async def release(self, amount: int | None = None) -> None:
        await incr(self.key, _DAY_SECONDS, -(self.amount if amount is None else amount))


async def reserve_daily_quota(
    prefix: str, account_id: uuid.UUID, limit: int, amount: int = 1, now: datetime | None = None
) -> DailyReservation | None:
    """Reserve *amount* of the account's quota for the current UTC day, atomically, so parallel requests cannot all pass; None (nothing kept) when it would exceed *limit*. The key holds a SHA-256 of the account id, never the id itself. The one daily-quota helper (issue #299)."""
    day = (now or datetime.now(tz=UTC)).date().isoformat()
    account_hash = sha256_hex(str(account_id))
    reservation = DailyReservation(f"{prefix}{account_hash}:{day}", amount)
    if await incr(reservation.key, _DAY_SECONDS, amount) > limit:
        await reservation.release()
        return None
    return reservation
