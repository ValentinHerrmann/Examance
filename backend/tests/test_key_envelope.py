"""Key-envelope endpoints. The server must never be able to unwrap anything it stores here, and a partially written envelope set is a locked-out teacher, so replacement is wholesale."""
from __future__ import annotations

import base64
from datetime import UTC, date, datetime
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    Enum,
    Float,
    Integer,
    LargeBinary,
    Uuid,
    insert,
    select,
    text,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import Base
from app.models.refresh_token import RefreshToken
from app.models.teacher import Teacher
from app.services import mfa
from app.services.key_envelope import _NO_CONTENT_TABLES, invalidate_password_wrap

from .factors import DEFAULT_PASSWORD, create_teacher, sign_in, unique_email

_PASSWORD = "s3cr3t!!-min12"  # noqa: S105 - test fixture credential


async def _login(client: AsyncClient, db: AsyncSession, email: str) -> None:
    # Two factors, because one no longer produces a session. See tests/factors.py.
    await sign_in(client, db, email, password=_PASSWORD)


async def _backup_confirmation(db: AsyncSession, email: str) -> dict[str, str]:
    """The second factor proven again; a backup code, because the authenticator's current code went into the sign-in."""
    teacher = (await db.execute(select(Teacher).where(Teacher.email == email))).scalar_one()
    [code, *_] = await mfa.issue_backup_codes(db, teacher)
    await db.commit()
    return {"factor": "backup_code", "code": code}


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

    swap = dict(
        other,
        replaces_key_id_b64=base["key_id_b64"],
        confirmation=await _backup_confirmation(db, "one-key@example.com"),
    )
    replaced = await client.put("/api/v1/keys/envelopes", json=swap)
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


def _any_value(column: Column[Any]) -> Any:
    kind = column.type
    if isinstance(kind, Enum) and kind.enums:
        return kind.enums[0]
    for sql_type, value in (
        (Uuid, uuid4()),
        (Boolean, False),
        (Integer, 1),
        (Float, 1.0),
        (DateTime, datetime.now(UTC)),
        (Date, date(2099, 1, 1)),
        (LargeBinary, uuid4().bytes),
        (JSON, {}),
    ):
        if isinstance(kind, sql_type):
            return value
    return uuid4().hex[: getattr(kind, "length", None) or 32]


_OWNER_COLUMNS = [
    column
    for table in Base.metadata.sorted_tables
    for column in table.columns
    if any(key.column.table is Teacher.__table__ for key in column.foreign_keys)
]


@pytest.mark.asyncio
@pytest.mark.parametrize("owner", _OWNER_COLUMNS, ids=str)
async def test_every_content_row_ends_fresh(client: AsyncClient, db: AsyncSession, owner: Column[Any]) -> None:
    """One bare row per column naming a teacher (the test database checks no foreign keys), so a new table cannot slip through."""
    email = f"fresh-{uuid4().hex[:8]}@example.com"
    await _login(client, db, email)
    teacher_id = (await db.execute(select(Teacher.id).where(Teacher.email == email))).scalar_one()
    values = {c.name: _any_value(c) for c in owner.table.columns if not c.nullable}
    # The sign-in already wrote some of these; they must not count.
    excluded = owner.table.name in _NO_CONTENT_TABLES
    if not excluded:
        await db.execute(text("PRAGMA ignore_check_constraints = ON"))
        await db.execute(insert(owner.table).values({**values, owner.name: teacher_id}))
        await db.commit()
        await db.execute(text("PRAGMA ignore_check_constraints = OFF"))
    assert await _fresh(client) is excluded


def test_excluded_tables_hold_nothing_sealed_with_the_data_key() -> None:
    for name in _NO_CONTENT_TABLES:
        columns = {c.name for c in Base.metadata.tables[name].columns}
        # The authenticator secret is sealed by the server.
        sealed = {c for c in columns if "cipher" in c or c.endswith("_ct")} - ({"secret_ct"} if name == "mfa_credentials" else set())
        assert not sealed, name


@pytest.mark.asyncio
async def test_replacing_the_data_key_ends_the_other_sessions(client: AsyncClient, client_factory: Any, db: AsyncSession) -> None:
    email = "replace-key@example.com"
    await _login(client, db, email)
    (other,) = await client_factory(1)
    other.cookies.update(client.cookies)
    base = _payload(_envelope("password"), _envelope("recovery"))
    assert (await client.put("/api/v1/keys/envelopes", json=base)).status_code == 200
    # A set for the same key signs nobody out.
    teacher_id = (await db.execute(select(Teacher.id).where(Teacher.email == email))).scalar_one()
    live = select(RefreshToken.jti).where(RefreshToken.teacher_id == teacher_id)
    before = set((await db.scalars(live)).all())
    assert before

    swap = dict(
        base,
        key_id_b64=_KEY_2,
        replaces_key_id_b64=base["key_id_b64"],
        confirmation=await _backup_confirmation(db, email),
    )
    replaced = await client.put("/api/v1/keys/envelopes", json=swap)
    assert replaced.status_code == 200
    client.cookies.update(replaced.cookies)

    after = set((await db.scalars(live)).all())
    assert len(after) == 1
    assert not after & before
    # The other device's access cookie counts no more either: it still holds the replaced key.
    assert (await other.get("/api/v1/exams")).status_code == 401
    assert (await other.post("/api/v1/auth/refresh")).status_code == 401
    assert (await client.post("/api/v1/auth/refresh")).status_code == 200


_SET = "/api/v1/keys/envelopes"


async def _copies(client: AsyncClient) -> dict[str, dict[str, Any]]:
    return {c["kind"]: c for c in (await client.get(_SET)).json()["envelopes"]}


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["password", "recovery"])
@pytest.mark.parametrize(
    "change", [{"kdf_salt_b64": _b64(b"\x05" * 16)}, {"kdf_params": {"t": 1}}, {"wrap_iv_b64": _b64(b"\x05" * 12)}]
)
async def test_enrolling_keeps_every_column_of_the_secret_wraps(
    client: AsyncClient, db: AsyncSession, kind: str, change: dict[str, object]
) -> None:
    email = unique_email("enrol-columns")
    await create_teacher(db, email)
    await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    base = {"password": _envelope("password"), "recovery": _envelope("recovery")}
    assert (await client.put(_SET, json=_payload(*base.values()))).status_code == 200
    before = await _copies(client)

    body = _payload(*{**base, kind: {**base[kind], **change}}.values())
    assert (await client.put(_SET, json=body)).status_code == 403
    assert (await client.put(_SET, json=_payload(base["recovery"]))).status_code == 403
    assert await _copies(client) == before

    passkey = _envelope("passkey", credential_id=b"\x09" * 16)
    assert (await client.put(_SET, json=_payload(*base.values(), passkey))).status_code == 200
    after = await _copies(client)
    assert {k: after[k] for k in base} == before


@pytest.mark.asyncio
@pytest.mark.parametrize("scope", ["enroll", "full"])
async def test_an_invalidated_password_copy_stays_invalidated(
    client: AsyncClient, db: AsyncSession, scope: str
) -> None:
    email = unique_email("stay-invalid")
    if scope == "full":
        await _login(client, db, email)
    else:
        await create_teacher(db, email)
        await client.post("/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD})
    base = [_envelope("password"), _envelope("recovery")]
    assert (await client.put(_SET, json=_payload(*base))).status_code == 200
    teacher_id = (await db.execute(select(Teacher.id).where(Teacher.email == email))).scalar_one()
    await invalidate_password_wrap(db, teacher_id)
    await db.commit()

    passkey = _envelope("passkey", credential_id=b"\x09" * 16)
    assert (await client.put(_SET, json=_payload(*base, passkey))).status_code == 200
    assert (await _copies(client))["password"]["invalidated_at"] is not None
    if scope == "enroll":
        # Left out, it stays stored: only a full session drops it.
        assert (await client.put(_SET, json=_payload(base[1], passkey))).status_code == 200
        assert (await _copies(client))["password"]["invalidated_at"] is not None


@pytest.mark.asyncio
async def test_a_new_recovery_code_needs_the_second_factor_again(client: AsyncClient, db: AsyncSession) -> None:
    email = unique_email("confirm-recovery")
    await _login(client, db, email)
    base = [_envelope("password"), _envelope("recovery")]
    assert (await client.put(_SET, json=_payload(*base))).status_code == 200
    before = await _copies(client)
    renewed = dict(base[1], kdf_salt_b64=_b64(b"\x05" * 16))

    refusals = {
        "ERR_CONFIRMATION_REQUIRED": (None, {"factor": "password", "password": _PASSWORD}),
        "ERR_MFA_INVALID_CODE": ({"factor": "backup_code", "code": "AAAAA-AAAAA"}, {"factor": "totp", "code": "AAAAAA"}),
        "ERR_PASSKEY_FAILED": ({"factor": "passkey"},),
    }
    for code, confirmations in refusals.items():
        for confirmation in confirmations:
            body = dict(_payload(base[0], renewed), confirmation=confirmation)
            refused = await client.put(_SET, json=body)
            assert (refused.status_code, refused.headers["code"]) == (403, code)
    assert await _copies(client) == before

    confirmation = await _backup_confirmation(db, email)
    done = await client.put(_SET, json=dict(_payload(base[0], renewed), confirmation=confirmation))
    assert done.status_code == 200, done.text
    after = await _copies(client)
    assert after["recovery"]["kdf_salt_b64"] == renewed["kdf_salt_b64"]
    assert after["password"] == before["password"]
    # One code, one change.
    again = await client.put(_SET, json=dict(_payload(*base), confirmation=confirmation))
    assert again.status_code == 403


@pytest.mark.asyncio
async def test_a_password_change_keeps_data_key_and_recovery_copy(client: AsyncClient, db: AsyncSession) -> None:
    await _login(client, db, unique_email("change-keeps"))
    base = [_envelope("password"), _envelope("recovery")]
    assert (await client.put(_SET, json=_payload(*base))).status_code == 200
    new_wrap = dict(base[0], kdf_salt_b64=_b64(b"\x05" * 16))
    change = {"current_password": _PASSWORD, "new_password": "another-long-one-7"}

    renewed = dict(base[1], kdf_salt_b64=_b64(b"\x05" * 16))
    other_key = dict(_payload(new_wrap, base[1]), key_id_b64=_KEY_2, replaces_key_id_b64=_payload()["key_id_b64"])
    for envelope in (_payload(new_wrap, renewed), other_key):
        refused = await client.post("/api/v1/auth/change-password", json={**change, "envelope": envelope})
        assert (refused.status_code, refused.headers["code"]) == (403, "ERR_CONFIRMATION_REQUIRED")

    done = await client.post(
        "/api/v1/auth/change-password", json={**change, "envelope": _payload(new_wrap, base[1])}
    )
    assert done.status_code == 200, done.text
    assert (await _copies(client))["password"]["kdf_salt_b64"] == new_wrap["kdf_salt_b64"]
