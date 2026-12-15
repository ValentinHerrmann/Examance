"""Small helpers shared by the token, lookup-secret and hashing flows (reset, registration, deletion, result and sign-up links)."""
from __future__ import annotations

import hashlib
from datetime import UTC, datetime
from typing import Any, cast, overload

from sqlalchemy import CursorResult


def sha256_hex(data: str | bytes) -> str:
    """Hex SHA-256 of *data* (text as UTF-8): stored token hashes, pseudonymous keys, content digests."""
    return hashlib.sha256(data.encode("utf-8") if isinstance(data, str) else data).hexdigest()


@overload
def aware(moment: datetime) -> datetime: ...
@overload
def aware(moment: datetime | None) -> datetime | None: ...
def aware(moment: datetime | None) -> datetime | None:
    """SQLite (tests) returns naive timestamps; they were written in UTC. None stays None."""
    if moment is None or moment.tzinfo is not None:
        return moment
    return moment.replace(tzinfo=UTC)


def rowcount(result: Any) -> int:
    """Affected rows of a DML result (`AsyncSession.execute` is typed as the base `Result`)."""
    return cast("CursorResult[Any]", result).rowcount
