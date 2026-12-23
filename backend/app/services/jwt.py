"""JWT helpers — encode/decode with explicit algorithm pinning."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import jwt

from app.config import settings
from app.services.tokens import aware

ALGORITHM = settings.JWT_ALGORITHM  # "HS256" — set at startup, never dynamic


def _now_utc() -> datetime:
    return datetime.now(tz=UTC)


# A pending token authenticates only the next step. Ten minutes is long enough to read a code off a phone and short enough that a captured cookie is close to worthless.
PENDING_TOKEN_TTL_MINUTES = 10


def create_access_token(
    teacher_id: uuid.UUID,
    email: str,
    role: str,
    *,
    scope: str = "full",
    amr: list[str] | None = None,
    ttl_minutes: int | None = None,
    auth_time: int | None = None,
    valid_from: datetime | None = None,
) -> str:
    """Return a signed JWT access token. *scope* is what `get_current_teacher` enforces: ``full`` (two distinct factors presented), ``auth_pending``, ``enroll`` (enrollment endpoints only), ``reset_pending``. *amr* records the factors that earned it, so step two cannot repeat step one. *valid_from* is the account's `sessions_valid_from` (`session_ended`)."""
    from datetime import timedelta

    minutes = ttl_minutes
    if minutes is None:
        minutes = (
            settings.ACCESS_TOKEN_TTL_MINUTES if scope == "full" else PENDING_TOKEN_TTL_MINUTES
        )
    exp = _now_utc() + timedelta(minutes=minutes)
    payload: dict[str, Any] = {
        "sub": str(teacher_id),
        "email": email,
        "role": role,
        "exp": int(exp.timestamp()),
        "iat": int(_now_utc().timestamp()),
        "type": "access",
        "scope": scope,
        "amr": sorted(amr or []),
        "mark": session_mark(valid_from),
    }
    if scope != "full":
        # A token that only carries a sign-in forward is single-use: its id is registered when issued and burned when spent, so one captured mid-login cannot be replayed to collect a second factor twice.
        payload["jti"] = str(uuid.uuid4())
    if auth_time is not None:
        payload["auth_time"] = auth_time
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def access_token_ttl_seconds(scope: str) -> int:
    """Cookie lifetime for a token of *scope*, so the two cannot drift apart."""
    minutes = (
        settings.ACCESS_TOKEN_TTL_MINUTES if scope == "full" else PENDING_TOKEN_TTL_MINUTES
    )
    return minutes * 60


def create_refresh_token(
    teacher_id: uuid.UUID,
    email: str,
    role: str,
    *,
    amr: list[str] | None = None,
    auth_time: int,
    ttl_seconds: int,
    valid_from: datetime | None = None,
) -> tuple[str, str]:
    """Return (signed_jwt, jti) for a refresh token valid for *ttl_seconds*; *jti* is stored for revocation. *amr* and *auth_time* (the last full sign-in) are carried here, not inferred at refresh: assuming "full" would turn a half-finished sign-in into a complete session."""
    from datetime import timedelta

    jti = str(uuid.uuid4())
    exp = _now_utc() + timedelta(seconds=ttl_seconds)
    payload = {
        "sub": str(teacher_id),
        "email": email,
        "role": role,
        "exp": int(exp.timestamp()),
        "iat": int(_now_utc().timestamp()),
        "jti": jti,
        "type": "refresh",
        "amr": sorted(amr or []),
        "auth_time": auth_time,
        "mark": session_mark(valid_from),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM), jti


def decode_token(token: str) -> dict[str, Any]:
    """Decode and verify *token*. Raises jwt.ExpiredSignatureError, jwt.InvalidTokenError on failure. Algorithm is explicitly pinned — prevents algorithm-confusion attacks."""
    return jwt.decode(
        token,
        settings.SECRET_KEY,
        algorithms=[ALGORITHM],
        options={"require": ["exp", "sub", "type"]},
    )


def session_mark(valid_from: datetime | None) -> int:
    """The account's `sessions_valid_from` as a token claim, in microseconds; 0 while no access was ever ended."""
    return 0 if valid_from is None else round(aware(valid_from).timestamp() * 1_000_000)


def session_ended(claims: dict[str, Any], valid_from: datetime | None) -> bool:
    """True for a token issued before the account's access was last ended. Every token carries the mark it was issued under and is good for that one only: exact within a second and independent of the clock."""
    mark = claims.get("mark")
    if mark is not None:
        return bool(mark != session_mark(valid_from))
    # Tokens from before the mark existed (they end with SESSION_MAX_DAYS): the issue time decides, and a date in the future is ignored.
    issued_at = claims.get("iat")
    if valid_from is None or not isinstance(issued_at, int):
        return False
    return issued_at < int(aware(valid_from).timestamp()) <= int(_now_utc().timestamp())
