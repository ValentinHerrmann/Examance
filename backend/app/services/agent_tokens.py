"""Agent tokens for the local MCP bridge (issue #361, docs/dev/agent_bridge.md): format, verification, the per-request checks, revocation. Never log a token or any part of its secret."""
from __future__ import annotations

import base64
import hmac
import re
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, Request, status
from sqlalchemy import ColumnElement, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.dependencies import AgentContext
from app.models.agent_token import AgentToken
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.services import ephemeral_store
from app.services.capabilities import agent_scope_allowed
from app.services.key_envelope import AGENT_KIND
from app.services.tokens import aware, hash_token

TOKEN_PREFIX = "exa_"  # noqa: S105  # a public prefix, not a secret
LIFETIME_DAYS = (1, 7, 30, 90)
MAX_TOKENS_PER_ACCOUNT = 20
SECRET_BYTES = 32
BRIDGE_HEADER = "X-Examance-Bridge"
# Generous for the WASM engine's first TeX Live fetch; the bridge caches the tree afterwards.
REQUESTS_PER_MINUTE = 600
_LAST_USED_INTERVAL_SECONDS = 300

# `exa_<32 hex>.<43 base64url>`: the server part only. A third `.<keySecret>` part is refused, so the key secret never travels by accident.
_TOKEN_RE = re.compile(r"^exa_([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$")
_VERSION_RE = re.compile(r"^v?(\d{1,4})\.(\d{1,4})\.(\d{1,6})(?:[-+][0-9A-Za-z.+-]{0,20})?$")


def _invalid(
    detail: str = "Invalid agent token.", code: str = "ERR_AGENT_TOKEN_INVALID"
) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer", "code": code},
    )


def bearer_agent_token(authorization: str | None) -> str | None:
    """The credential of an `Authorization: Bearer exa_…` header, else None (other schemes are not agent requests)."""
    if not authorization:
        return None
    scheme, _, credential = authorization.strip().partition(" ")
    credential = credential.strip()
    if scheme.lower() != "bearer" or not credential.startswith(TOKEN_PREFIX):
        return None
    return credential


def mint() -> tuple[uuid.UUID, str, str]:
    """A fresh token as (id, `exa_<id>.<secret>`, stored hash of the secret)."""
    token_id = uuid.uuid4()
    secret = base64.urlsafe_b64encode(secrets.token_bytes(SECRET_BYTES)).rstrip(b"=").decode()
    return token_id, f"{TOKEN_PREFIX}{token_id.hex}.{secret}", hash_token(secret)


def parse(raw: str) -> tuple[uuid.UUID, str] | None:
    """(id, secret) of a well-formed two-part token; None for anything else, including a three-part one."""
    match = _TOKEN_RE.match(raw)
    if match is None:
        return None
    return uuid.UUID(hex=match.group(1)), match.group(2)


def _version(value: str | None) -> tuple[int, int, int] | None:
    match = _VERSION_RE.match(value or "")
    if match is None:
        return None
    return int(match.group(1)), int(match.group(2)), int(match.group(3))


def server_version() -> tuple[int, int, int] | None:
    """This server's /VERSION as a tuple; None for a development build (0.0.0), which checks no bridge."""
    parsed = _version(settings.APP_VERSION)
    return None if parsed is None or parsed == (0, 0, 0) else parsed


def min_bridge_version() -> str:
    """The oldest bridge this server serves: any of the same major version."""
    current = server_version()
    return f"{current[0]}.0.0" if current else "0.0.0"


def bridge_outdated(version: str | None) -> bool:
    """Whether a bridge of *version* is older than this server's own bundle (Settings shows an update hint)."""
    current = server_version()
    reported = _version(version)
    return current is not None and reported is not None and reported < current


def _check_bridge(version: str | None) -> str | None:
    """The bridge version worth storing, or 409 for another major version than the server's."""
    reported = _version(version)
    if reported is None:
        return None
    current = server_version()
    if current is not None and reported[0] != current[0]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This bridge does not fit server version {settings.APP_VERSION}. "
            "Download the current bridge in Settings.",
            headers={"code": "ERR_BRIDGE_INCOMPATIBLE"},
        )
    return version


def effective_scopes(teacher: Teacher, token: AgentToken) -> tuple[str, ...]:
    """The token's scopes the account may use at this moment (admin switches, sharing, LaTeX, storage mode)."""
    return tuple(s for s in token.scopes if agent_scope_allowed(teacher, s) is None)


async def _rate_limit(token_id: uuid.UUID) -> None:
    window = int(time.time() // 60)
    count = await ephemeral_store.incr(f"agent:rate:{token_id.hex}:{window}", 120)
    if count > REQUESTS_PER_MINUTE:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests from this agent token. Slow down.",
            headers={"code": "ERR_AGENT_RATE_LIMITED", "Retry-After": "60"},
        )


async def _record_use(token: AgentToken, bridge_version: str | None) -> None:
    """Throttled `last_used_at` (one write per interval) and the bridge version when it changed."""
    seen_key = f"agent:seen:{token.id.hex}"
    if await ephemeral_store.get(seen_key) is None:
        await ephemeral_store.set(seen_key, 1, _LAST_USED_INTERVAL_SECONDS)
        token.last_used_at = datetime.now(tz=UTC)
    if bridge_version is not None and bridge_version != token.last_bridge_version:
        token.last_bridge_version = bridge_version


async def authenticate(request: Request, db: AsyncSession, raw: str) -> AgentContext:
    """Verify an agent token and its account on every request; 401 for a bad, unknown or expired token, 403 when the account may no longer use agents."""
    parsed = parse(raw)
    if parsed is None:
        # The detail names the likely cause, never the token: a pasted key part must not end up anywhere.
        raise _invalid("Malformed agent token. Send only exa_<id>.<secret> to the server.")
    token_id, secret = parsed
    token = await db.get(AgentToken, token_id)
    # Compared even without a row, so an unknown id costs the same as a wrong secret.
    stored = token.secret_hash if token is not None else "0" * 64
    if not hmac.compare_digest(stored, hash_token(secret)) or token is None:
        raise _invalid()
    if aware(token.expires_at) <= datetime.now(tz=UTC):
        raise _invalid("This agent token has expired.", "ERR_AGENT_TOKEN_EXPIRED")
    teacher = await db.get(Teacher, token.teacher_id)
    if teacher is None or teacher.approved_at is None:
        raise _invalid()
    if agent_scope_allowed(teacher, "exercises:read") == "agent_access":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Agent access is not enabled for this account.",
            headers={"code": "ERR_FEATURE_NOT_ALLOWED"},
        )
    bridge_version = _check_bridge(request.headers.get(BRIDGE_HEADER))
    await _rate_limit(token.id)
    await _record_use(token, bridge_version)
    context = AgentContext(token=token, teacher=teacher, scopes=effective_scopes(teacher, token))
    request.state.agent_token = token
    request.state.agent_scopes = context.scopes
    return context


def expires_after(lifetime_days: int) -> datetime:
    return datetime.now(tz=UTC) + timedelta(days=lifetime_days)


def _envelope_filter(
    teacher_id: uuid.UUID, token_ids: list[uuid.UUID] | None
) -> list[ColumnElement[bool]]:
    clauses: list[ColumnElement[bool]] = [KeyEnvelope.teacher_id == teacher_id, KeyEnvelope.kind == AGENT_KIND]
    if token_ids is not None:
        clauses.append(KeyEnvelope.credential_id.in_([t.bytes for t in token_ids]))
    return clauses


async def envelope_of(db: AsyncSession, token: AgentToken) -> KeyEnvelope | None:
    """The `agent` key envelope a token was created with, if any."""
    return (
        await db.execute(
            select(KeyEnvelope).where(
                KeyEnvelope.teacher_id == token.teacher_id,
                KeyEnvelope.kind == AGENT_KIND,
                KeyEnvelope.credential_id == token.id.bytes,
            )
        )
    ).scalar_one_or_none()


async def revoke(
    db: AsyncSession, teacher_id: uuid.UUID, token_ids: list[uuid.UUID] | None = None
) -> int:
    """Delete the named tokens of *teacher_id* (all when None) and their envelopes; returns how many tokens went. Revocation removes the row, so it holds from the next request on."""
    await db.execute(delete(KeyEnvelope).where(*_envelope_filter(teacher_id, token_ids)))
    query = select(AgentToken.id).where(AgentToken.teacher_id == teacher_id)
    if token_ids is not None:
        query = query.where(AgentToken.id.in_(token_ids))
    ids = list((await db.execute(query)).scalars().all())
    if ids:
        await db.execute(delete(AgentToken).where(AgentToken.id.in_(ids)))
    return len(ids)


async def drop_envelopes(db: AsyncSession, teacher_id: uuid.UUID) -> None:
    """Delete every agent envelope of an account whose student-data switch went off; the tokens keep their content scopes."""
    await db.execute(delete(KeyEnvelope).where(*_envelope_filter(teacher_id, None)))
    rows = (
        await db.execute(select(AgentToken).where(AgentToken.teacher_id == teacher_id))
    ).scalars().all()
    for row in rows:
        row.has_key_envelope = False


async def purge_expired(db: AsyncSession, now: datetime, *, dry_run: bool = False) -> int:
    """Delete expired tokens and their envelopes (retention); returns how many tokens."""
    expired = list(
        (
            await db.execute(
                select(AgentToken.id, AgentToken.teacher_id).where(AgentToken.expires_at <= now)
            )
        ).all()
    )
    if dry_run or not expired:
        return len(expired)
    for token_id, teacher_id in expired:
        await db.execute(
            delete(KeyEnvelope).where(*_envelope_filter(teacher_id, [token_id]))
        )
    await db.execute(delete(AgentToken).where(AgentToken.id.in_([t for t, _ in expired])))
    return len(expired)
