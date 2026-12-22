"""Key-envelope endpoints. The server must never be able to unwrap anything it stores here, and a partially written envelope set is a locked-out teacher, so replacement is wholesale."""
from __future__ import annotations

import base64
from datetime import UTC, date, datetime
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import RosterStudent
from app.models.exam import Exam
from app.models.teacher import Teacher
from app.models.trash_item import TrashItem

from .factors import sign_in

_PASSWORD = "s3cr3t!!-min12"  # noqa: S105 - test fixture credential


async def _login(client: AsyncClient, db: AsyncSession, email: str) -> None:
    # Two factors, because one no longer produces a session. See tests/factors.py.
    await sign_in(client, db, email, password=_PASSWORD)


def _b64(value: bytes) -> str:
    return base64.b64encode(value).decode()


def _envelope(kind: str, *, credential_id: bytes | None = None) -> dict[str, object]:
    return {
        "kind": kind,
        "credential_id_b64": _b64(credential_id) if credential_id else None,
        "kdf": "argon2id" if kind != "passkey" else "hkdf",
        "kdf_salt_b64": _b64(bytes(range(16))),
        "kdf_params": {"t": 3, "m": 65536, "p": 4},
        "wrapped_bundle_b64": _b64(b"\x01" * 120),
        "wrap_iv_b64": _b64(bytes(range(12))),
    }


def _payload(*envelopes: dict[str, object]) -> dict[str, object]:
    return {
        "key_id_b64": _b64(b"\x07" * 16),
        "envelope_version": 1,
        "envelopes": list(envelopes),
    }


@pytest.mark.asyncio
async def test_put_and_get_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await _login(client, db, "envelope@example.com")

    put = await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery")),
    )
    assert put.status_code == 200

    got = await client.get("/api/v1/keys/envelopes")
    assert got.status_code == 200
    body = got.json()
    assert body["key_id_b64"] == _b64(b"\x07" * 16)
    assert {e["kind"] for e in body["envelopes"]} == {"password", "recovery"}


@pytest.mark.asyncio
async def test_replacement_is_wholesale(client: AsyncClient, db: AsyncSession) -> None:
    await _login(client, db, "wholesale@example.com")

    await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(
            _envelope("password"),
            _envelope("recovery"),
            _envelope("passkey", credential_id=b"cred-1"),
        ),
    )
    await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery")),
    )

    body = (await client.get("/api/v1/keys/envelopes")).json()
    assert {e["kind"] for e in body["envelopes"]} == {"password", "recovery"}


@pytest.mark.asyncio
async def test_set_without_recovery_wrap_is_rejected(
    client: AsyncClient, db: AsyncSession
) -> None:
    await _login(client, db, "norecovery@example.com")
    resp = await client.put("/api/v1/keys/envelopes", json=_payload(_envelope("password")))
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_passkey_wrap_must_name_its_credential(
    client: AsyncClient, db: AsyncSession
) -> None:
    await _login(client, db, "nocred@example.com")
    resp = await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("recovery"), _envelope("passkey")),
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_single_wraps_cannot_be_deleted(client: AsyncClient, db: AsyncSession) -> None:
    """Issue #294: the unchecked single-wrap delete is gone; a passkey's wrap leaves only with the passkey."""
    await _login(client, db, "keeprecovery@example.com")
    await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery")),
    )
    body = (await client.get("/api/v1/keys/envelopes")).json()
    recovery = next(e for e in body["envelopes"] if e["kind"] == "recovery")

    resp = await client.delete(f"/api/v1/keys/envelopes/{recovery['id']}")
    assert resp.status_code in (404, 405)
    after = (await client.get("/api/v1/keys/envelopes")).json()
    assert len(after["envelopes"]) == len(body["envelopes"])


@pytest.mark.asyncio
async def test_envelopes_are_scoped_to_the_calling_teacher(
    client: AsyncClient, db: AsyncSession
) -> None:
    await _login(client, db, "owner@example.com")
    await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery")),
    )

    client.cookies.clear()
    await _login(client, db, "other@example.com")
    body = (await client.get("/api/v1/keys/envelopes")).json()
    assert body["envelopes"] == []


@pytest.mark.asyncio
async def test_envelopes_require_authentication(client: AsyncClient) -> None:
    client.cookies.clear()
    resp = await client.get("/api/v1/keys/envelopes")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_enrolling_session_may_add_passkey_wraps_but_not_replace_secret_wraps(
    client: AsyncClient, db: AsyncSession
) -> None:
    """S8: one proven factor must never swap the data key or rewrite the password/recovery wraps."""
    from .factors import DEFAULT_PASSWORD, create_teacher

    email = "enrol-envelopes@example.com"
    await create_teacher(db, email)
    login = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD}
    )
    assert login.json()["status"] == "enroll_required"
    client.cookies.update(login.cookies)

    base = [_envelope("password"), _envelope("recovery")]
    assert (await client.put("/api/v1/keys/envelopes", json=_payload(*base))).status_code == 200

    passkey = _envelope("passkey", credential_id=b"\x09" * 16)
    added = await client.put("/api/v1/keys/envelopes", json=_payload(*base, passkey))
    assert added.status_code == 200

    rewritten = dict(base[1], wrapped_bundle_b64=_b64(b"\x02" * 120))
    refused = await client.put("/api/v1/keys/envelopes", json=_payload(base[0], rewritten))
    assert refused.status_code == 403
    other_key = dict(_payload(*base), key_id_b64=_b64(b"\x08" * 16))
    assert (await client.put("/api/v1/keys/envelopes", json=other_key)).status_code == 403


@pytest.mark.asyncio
async def test_passkey_wrap_accepts_base64url_credential_id(
    client: AsyncClient, db: AsyncSession
) -> None:
    # Regression: the passkey list hands out base64url IDs; a strict standard-alphabet decode refused them.
    await _login(client, db, "envelope-url@example.com")
    raw = b"\xfb\xff\xbf" * 6
    passkey = _envelope("passkey", credential_id=raw)
    passkey["credential_id_b64"] = base64.urlsafe_b64encode(raw).decode().rstrip("=")
    put = await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery"), passkey),
    )
    assert put.status_code == 200, put.text
    got = (await client.get("/api/v1/keys/envelopes")).json()
    ids = {e["credential_id_b64"] for e in got["envelopes"] if e["kind"] == "passkey"}
    assert ids == {_b64(raw)}


@pytest.mark.asyncio
async def test_credential_id_spellings_count_as_one_factor(
    client: AsyncClient, db: AsyncSession
) -> None:
    await _login(client, db, "envelope-dup@example.com")
    raw = b"\xfb\xff\xbf" * 6
    standard = _envelope("passkey", credential_id=raw)
    urlsafe = _envelope("passkey", credential_id=raw)
    urlsafe["credential_id_b64"] = base64.urlsafe_b64encode(raw).decode()
    put = await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery"), standard, urlsafe),
    )
    assert put.status_code == 400


@pytest.mark.asyncio
async def test_credential_id_outside_both_alphabets_is_rejected(
    client: AsyncClient, db: AsyncSession
) -> None:
    await _login(client, db, "envelope-bad@example.com")
    passkey = _envelope("passkey", credential_id=b"x" * 16)
    passkey["credential_id_b64"] = "abc$def*"
    put = await client.put(
        "/api/v1/keys/envelopes",
        json=_payload(_envelope("password"), _envelope("recovery"), passkey),
    )
    assert put.status_code == 400


_KEY_2 = _b64(b"\x08" * 16)


@pytest.mark.asyncio
async def test_another_data_key_must_name_the_one_it_replaces(client: AsyncClient, db: AsyncSession) -> None:
    await _login(client, db, "one-key@example.com")
    base = _payload(_envelope("password"), _envelope("recovery"))
    assert (await client.put("/api/v1/keys/envelopes", json=base)).status_code == 200
    # The same key again (a retried or re-wrapped set) is fine.
    assert (await client.put("/api/v1/keys/envelopes", json=base)).status_code == 200

    other = dict(base, key_id_b64=_KEY_2)
    for body in (other, dict(other, replaces_key_id_b64=_KEY_2)):
        refused = await client.put("/api/v1/keys/envelopes", json=body)
        assert refused.status_code == 409
        assert refused.headers["code"] == "ERR_KEY_ENVELOPE_EXISTS"
    assert (await client.get("/api/v1/keys/envelopes")).json()["key_id_b64"] == base["key_id_b64"]

    replaced = await client.put(
        "/api/v1/keys/envelopes", json=dict(other, replaces_key_id_b64=base["key_id_b64"])
    )
    assert replaced.status_code == 200
    assert (await client.get("/api/v1/keys/envelopes")).json()["key_id_b64"] == _KEY_2


async def _fresh(client: AsyncClient) -> bool:
    return bool((await client.get("/api/v1/keys/envelopes")).json()["fresh_account"])


@pytest.mark.asyncio
async def test_only_an_account_without_any_trace_is_fresh(client: AsyncClient, db: AsyncSession) -> None:
    await _login(client, db, "fresh-1@example.com")
    assert await _fresh(client)
    stored = await client.put(
        "/api/v1/keys/envelopes", json=_payload(_envelope("password"), _envelope("recovery"))
    )
    assert stored.json()["fresh_account"] is False
    assert not await _fresh(client)


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["hybrid", "all-server"])
async def test_a_chosen_storage_mode_ends_fresh(client: AsyncClient, db: AsyncSession, mode: str) -> None:
    """Results kept in some browser leave no row here; the chosen mode is their only trace."""
    email = f"fresh-{mode}@example.com"
    await _login(client, db, email)
    await db.execute(update(Teacher).where(Teacher.email == email).values(storage_mode=mode))
    await db.commit()
    assert not await _fresh(client)


_NOW = datetime.now(UTC)
_CONTENT_ROWS = {
    "exam": lambda owner: Exam(teacher_id=owner, title="E", retention_until=date(2099, 1, 1)),
    "trash": lambda owner: TrashItem(
        teacher_id=owner, group_id=uuid4(), kind="exam", label={}, payload=b"x", deleted_at=_NOW, purge_after=_NOW
    ),
    "roster": lambda owner: RosterStudent(
        teacher_id=owner, payload_ciphertext=b"x", payload_iv=bytes(12), key_id=bytes(16)
    ),
}


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["exam", "trash", "roster"])
async def test_a_content_row_ends_fresh(client: AsyncClient, db: AsyncSession, kind: str) -> None:
    email = f"fresh-{kind}@example.com"
    await _login(client, db, email)
    teacher_id = (await db.execute(select(Teacher.id).where(Teacher.email == email))).scalar_one()
    db.add(_CONTENT_ROWS[kind](teacher_id))
    await db.commit()
    assert not await _fresh(client)
