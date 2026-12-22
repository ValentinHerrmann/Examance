"""Absolute session cap from the last full sign-in, and revocations that keep resumable sessions safe (docs/dev/session_key_wrap.md "Fast reopen")."""
from __future__ import annotations

import base64
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.refresh_token import RefreshToken
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.services.jwt import create_refresh_token, decode_token

from .factors import (
    DEFAULT_PASSWORD,
    create_teacher,
    current_code,
    enrol_totp,
    sign_in,
    unique_email,
)

DAY = 86400


def _now() -> int:
    return int(datetime.now(UTC).timestamp())


def _issued_refresh(resp: Response) -> list[str]:
    return [
        h
        for h in resp.headers.get_list("set-cookie")
        if h.startswith("refresh_token=") and "Max-Age=0" not in h
    ]


def _value(header: str) -> str:
    return header.split(";", 1)[0].split("=", 1)[1].strip('"')


def _max_age(header: str) -> int:
    part = next(p for p in header.split(";") if p.strip().lower().startswith("max-age="))
    return int(part.split("=", 1)[1])


async def _store(db: AsyncSession, teacher: Teacher, token: str) -> str:
    """Store the revocable row of a hand-made refresh token; returns its jti."""
    claims = decode_token(token)
    db.add(
        RefreshToken(
            jti=claims["jti"],
            teacher_id=teacher.id,
            expires_at=datetime.fromtimestamp(claims["exp"], tz=UTC),
        )
    )
    await db.commit()
    return str(claims["jti"])


async def _session_token(db: AsyncSession, teacher: Teacher, *, auth_time: int) -> str:
    token, _ = create_refresh_token(
        teacher.id,
        teacher.email,
        teacher.role,
        amr=["password", "totp"],
        auth_time=auth_time,
        ttl_seconds=DAY,
    )
    await _store(db, teacher, token)
    return token


async def _ended(db: AsyncSession, token: str) -> bool:
    """The refresh row is gone, so a later use is no reuse (`end_all_access`)."""
    jti = decode_token(token)["jti"]
    return await db.scalar(select(RefreshToken.jti).where(RefreshToken.jti == jti)) is None


async def _revoked(db: AsyncSession, jti: str) -> bool:
    row = (
        await db.execute(
            select(RefreshToken)
            .where(RefreshToken.jti == jti)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    return bool(row.revoked)


async def _teacher(db: AsyncSession, prefix: str) -> Teacher:
    teacher = await create_teacher(db, unique_email(prefix))
    await enrol_totp(db, teacher)
    return teacher


async def test_a_refresh_keeps_the_time_of_the_full_sign_in(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await _teacher(db, "cap-carry")
    started = _now() - 3 * DAY
    token = await _session_token(db, teacher, auth_time=started)

    resp = await client.post("/api/v1/auth/refresh", headers={"Cookie": f"refresh_token={token}"})
    assert resp.status_code == 200, resp.text
    (issued,) = _issued_refresh(resp)
    assert decode_token(_value(issued))["auth_time"] == started
    # The cookie ends with the cap, four days on, not seven days from now.
    assert _max_age(issued) <= settings.SESSION_MAX_DAYS * DAY - 3 * DAY + 5


async def test_a_session_older_than_the_cap_is_refused(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await _teacher(db, "cap-refuse")
    token = await _session_token(db, teacher, auth_time=_now() - settings.SESSION_MAX_DAYS * DAY - 60)

    resp = await client.post("/api/v1/auth/refresh", headers={"Cookie": f"refresh_token={token}"})
    assert resp.status_code == 401
    assert not _issued_refresh(resp)


async def test_a_token_from_before_the_cap_is_grandfathered_once(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await _teacher(db, "cap-legacy")
    jti = str(uuid.uuid4())
    payload = {
        "sub": str(teacher.id),
        "email": teacher.email,
        "role": teacher.role,
        "exp": _now() + DAY,
        "iat": _now(),
        "jti": jti,
        "type": "refresh",
        "amr": ["password", "totp"],
    }
    legacy = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    await _store(db, teacher, legacy)

    resp = await client.post("/api/v1/auth/refresh", headers={"Cookie": f"refresh_token={legacy}"})
    assert resp.status_code == 200, resp.text
    (issued,) = _issued_refresh(resp)
    # Counted from this refresh: nobody is signed out by the deploy, and the cap applies from now on.
    assert abs(decode_token(_value(issued))["auth_time"] - _now()) < 30


async def test_a_full_sign_in_starts_the_cap_afresh(client: AsyncClient, db: AsyncSession) -> None:
    email = unique_email("cap-fresh")
    teacher = await create_teacher(db, email)
    secret = await enrol_totp(db, teacher)
    first = await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    client.cookies.update(first.cookies)
    second = await client.post("/api/v1/auth/factor/totp", json={"code": current_code(secret)})
    (issued,) = _issued_refresh(second)
    assert abs(decode_token(_value(issued))["auth_time"] - _now()) < 30
    assert _max_age(issued) == min(settings.REFRESH_TOKEN_TTL_DAYS, settings.SESSION_MAX_DAYS) * DAY


async def test_a_new_sign_in_revokes_the_session_the_browser_held(client: AsyncClient, db: AsyncSession) -> None:
    """/unlock starting over used to drop the cookie but leave its row valid until it expired."""
    email = unique_email("cap-replace")
    teacher = await create_teacher(db, email)
    await enrol_totp(db, teacher)
    old = await _session_token(db, teacher, auth_time=_now())

    client.cookies.clear()
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": DEFAULT_PASSWORD},
        headers={"Cookie": f"refresh_token={old}"},
    )
    assert resp.status_code == 200, resp.text
    assert await _revoked(db, decode_token(old)["jti"])


async def _add_passkeys(db: AsyncSession, teacher: Teacher, count: int) -> list[bytes]:
    ids = [secrets.token_bytes(16) for _ in range(count)]
    for cid in ids:
        db.add(
            WebAuthnCredential(
                credential_id=cid,
                teacher_id=teacher.id,
                public_key=secrets.token_bytes(32),
                sign_count=0,
                prf_salt=secrets.token_bytes(32),
                supports_prf=True,
            )
        )
    await db.commit()
    return ids


async def test_removing_a_passkey_signs_out_other_devices(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("cap-passkey"))
    ids = await _add_passkeys(db, teacher, 2)
    other = await _session_token(db, teacher, auth_time=_now())

    cid = base64.urlsafe_b64encode(ids[0]).decode().rstrip("=")
    resp = await client.delete(f"/api/v1/webauthn/credentials/{cid}")
    assert resp.status_code == 204, resp.text
    assert await _ended(db, other)
    # The caller keeps a session.
    assert len(_issued_refresh(resp)) == 1


async def test_removing_the_authenticator_signs_out_other_devices(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("cap-totp"))
    await _add_passkeys(db, teacher, 1)
    other = await _session_token(db, teacher, auth_time=_now() - timedelta(hours=1).seconds)

    resp = await client.delete("/api/v1/mfa/totp")
    assert resp.status_code == 204, resp.text
    assert await _ended(db, other)
    assert len(_issued_refresh(resp)) == 1
