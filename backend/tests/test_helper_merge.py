"""One keeper per job (issue #489): hashing, timestamps, sealed payloads, lookup secrets, the sharing owner gate and notice throttling."""
from __future__ import annotations

import base64
import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.criterion_sheet import CriterionSheet
from app.models.teacher import Teacher
from app.models.team_signup import TeamSignupLink
from app.schemas.binary import decode_sealed_payload
from app.services.criterion_sheets import shared_with_clause
from app.services.notice_throttle import QUIET_MINUTES, admin_addresses, announced_recently
from app.services.result_shares import by_lookup
from app.services.tokens import aware, sha256_hex


def test_sha256_hex_hashes_text_as_utf8_and_bytes_as_is() -> None:
    assert sha256_hex("grüße") == hashlib.sha256("grüße".encode()).hexdigest()
    assert sha256_hex(b"\x00\xff") == hashlib.sha256(b"\x00\xff").hexdigest()
    assert sha256_hex("abc") == sha256_hex(b"abc")


def test_aware_assumes_utc_for_naive_and_keeps_none() -> None:
    naive = datetime(2026, 1, 2, 3, 4)
    assert aware(naive) == naive.replace(tzinfo=UTC)
    zoned = datetime(2026, 1, 2, 3, 4, tzinfo=UTC)
    assert aware(zoned) is zoned
    assert aware(None) is None


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def _decode(ciphertext: bytes, iv: bytes = b"i" * 12) -> tuple[bytes, bytes]:
    return decode_sealed_payload(
        _b64(ciphertext), _b64(iv), max_bytes=64, too_large="Too large.", too_large_code="ERR_X"
    )


def test_sealed_payload_size_and_format_rules() -> None:
    assert _decode(b"c" * 32) == (b"c" * 32, b"i" * 12)
    with pytest.raises(HTTPException) as short:
        _decode(b"c" * 15)
    assert short.value.status_code == 422
    with pytest.raises(HTTPException) as big:
        _decode(b"c" * 65)
    assert big.value.status_code == 413
    assert big.value.headers == {"code": "ERR_X"}
    with pytest.raises(HTTPException) as bad_iv:
        _decode(b"c" * 32, b"short")
    assert bad_iv.value.status_code == 422


async def _teacher(db: AsyncSession, **fields: object) -> Teacher:
    values: dict[str, object] = {"role": "teacher", "approved_at": datetime.now(UTC), **fields}
    teacher = Teacher(email=f"{uuid.uuid4().hex}@example.org", password_hash=None, **values)
    db.add(teacher)
    await db.flush()
    return teacher


@pytest.mark.asyncio
async def test_lookup_secret_finds_only_a_live_matching_link(db: AsyncSession) -> None:
    owner = await _teacher(db)
    lookup = secrets.token_bytes(32)
    link = TeamSignupLink(
        id=uuid.uuid4(),
        teacher_id=owner.id,
        course_id=uuid.uuid4(),
        scope_key="a" * 64,
        lookup_hash=sha256_hex(lookup),
        wrapped_key=b"k",
        header_iv=b"i" * 12,
        header_ct=b"c",
        min_size=1,
        max_size=3,
        expires_at=datetime.now(UTC) + timedelta(days=1),
    )
    db.add(link)
    await db.flush()
    assert await by_lookup(db, TeamSignupLink, link.id, _b64(lookup)) is link
    assert await by_lookup(db, TeamSignupLink, link.id, _b64(secrets.token_bytes(32))) is None
    assert await by_lookup(db, TeamSignupLink, link.id, "not base64!") is None
    link.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    await db.flush()
    assert await by_lookup(db, TeamSignupLink, link.id, _b64(lookup)) is None


@pytest.mark.asyncio
async def test_shared_criterion_sheets_follow_the_one_owner_gate(db: AsyncSession) -> None:
    viewer = await _teacher(db)
    sharing = await _teacher(db)
    paused = await _teacher(db, sharing_paused=True)
    unapproved = await _teacher(db, approved_at=None)
    for owner in (sharing, paused, unapproved):
        db.add(CriterionSheet(teacher_id=owner.id, name="s", content={}, is_public=True))
    await db.flush()
    mine = CriterionSheet.teacher_id.in_([sharing.id, paused.id, unapproved.id])
    owners = set(await db.scalars(select(CriterionSheet.teacher_id).where(shared_with_clause(viewer), mine)))
    assert owners == {sharing.id}


@pytest.mark.asyncio
async def test_notice_throttle_and_admin_recipients(db: AsyncSession) -> None:
    now = datetime.now(UTC)
    admin = await _teacher(db, role="admin")
    pending_admin = await _teacher(db, role="admin", approved_at=None)
    old = await _teacher(db, approved_at=None, created_at=now - timedelta(minutes=QUIET_MINUTES + 5))
    new = await _teacher(db, approved_at=None, created_at=now)
    assert not await announced_recently(db, Teacher.created_at, Teacher.id == old.id)
    assert await announced_recently(db, Teacher.created_at, Teacher.id == new.id)
    addresses = await admin_addresses(db)
    assert admin.email in addresses
    assert pending_admin.email not in addresses
