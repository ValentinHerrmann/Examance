"""Agent tokens (issue #361): format, default-deny route table, per-request checks, revocation, retention."""
from __future__ import annotations

import base64
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.main import app
from app.models.agent_token import AgentToken
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.services import agent_scopes, agent_tokens
from app.services.agent_scopes import FORBIDDEN_PREFIXES, ROUTE_SCOPES, bind_routes
from app.services.key_envelope import AGENT_KIND, current_key_id
from tests.conftest import ClientFactory
from tests.factors import DEFAULT_PASSWORD, sign_in, unique_email
from tests.test_courses import SEALED, _course, _student

V1 = "/api/v1"
TOKENS = f"{V1}/user/agent-tokens"
CONFIRM = {"factor": "password", "password": DEFAULT_PASSWORD}


async def _teacher(
    client: AsyncClient,
    db: AsyncSession,
    *,
    access: bool = True,
    student_data: bool = False,
    storage_mode: str | None = "all-server",
) -> Teacher:
    """A signed-in teacher whose agent switches are set directly in the database."""
    teacher = await sign_in(client, db, unique_email("agent"))
    teacher.allow_agent_access = access
    teacher.allow_agent_student_data = student_data
    teacher.storage_mode = storage_mode
    await db.commit()
    return teacher


async def _create(
    client: AsyncClient, scopes: list[str], **extra: object
) -> tuple[int, dict[str, object]]:
    body = {"name": "t", "scopes": scopes, "confirmation": CONFIRM, **extra}
    res = await client.post(TOKENS, json=body)
    return res.status_code, res.json()


async def _raw_token(client: AsyncClient, scopes: list[str]) -> str:
    status, body = await _create(client, scopes)
    assert status == 201, body
    return str(body["token"])


async def _insert_token(
    db: AsyncSession,
    teacher: Teacher,
    scopes: list[str],
    *,
    expires_at: datetime | None = None,
    envelope: bool = False,
) -> tuple[str, AgentToken]:
    token_id, raw, secret_hash = agent_tokens.mint()
    row = AgentToken(
        id=token_id,
        teacher_id=teacher.id,
        name="direct",
        secret_hash=secret_hash,
        scopes=scopes,
        has_key_envelope=envelope,
        expires_at=expires_at or agent_tokens.expires_after(7),
    )
    db.add(row)
    if envelope:
        db.add(
            KeyEnvelope(
                teacher_id=teacher.id,
                kind=AGENT_KIND,
                credential_id=token_id.bytes,
                kdf="hkdf",
                kdf_salt=b"s" * 16,
                kdf_params={},
                wrapped_bundle=b"b" * 48,
                wrap_iv=b"i" * 12,
                key_id=b"k" * 16,
            )
        )
    await db.commit()
    return raw, row


def _bearer(raw: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {raw}"}


def _code(res) -> str | None:  # type: ignore[no-untyped-def]
    return res.headers.get("code")


def test_parse_accepts_only_two_part_tokens() -> None:
    token_id, raw, _ = agent_tokens.mint()
    parsed = agent_tokens.parse(raw)
    assert parsed is not None
    assert parsed[0] == token_id
    secret = raw.split(".")[1]
    assert len(secret) == 43
    assert agent_tokens.parse(f"{raw}.{secret}") is None
    assert agent_tokens.parse(raw.replace("exa_", "exb_", 1)) is None
    assert agent_tokens.parse(f"exa_{token_id.hex[:30]}.{secret}") is None
    assert agent_tokens.parse(f"exa_{token_id.hex}.{secret[:-1]}") is None
    assert agent_tokens.parse(f"exa_{token_id.hex}.{secret}x") is None


def test_route_table_is_bound_and_never_lists_forbidden_prefixes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert ROUTE_SCOPES
    for _method, path in ROUTE_SCOPES:
        assert not path.startswith(FORBIDDEN_PREFIXES), path
    bound = agent_scopes._BOUND
    assert sum(len(methods) for methods in bound.values()) == len(ROUTE_SCOPES)
    bind_routes(app.routes)  # raises when an entry has no route

    monkeypatch.setitem(ROUTE_SCOPES, ("GET", f"{V1}/no-such-route"), frozenset({"exercises:read"}))
    with pytest.raises(RuntimeError):
        bind_routes(app.routes)
    monkeypatch.undo()
    bind_routes(app.routes)
    assert sum(len(m) for m in agent_scopes._BOUND.values()) == len(ROUTE_SCOPES)


async def test_token_created_with_cookie_session_works_as_bearer(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    status, body = await _create(cookie, ["exercises:read"])
    assert status == 201, body
    raw = str(body["token"])
    assert agent_tokens.parse(raw) is not None

    listing = await bare.get(f"{V1}/exercises", headers=_bearer(raw))
    assert listing.status_code == 200, listing.text
    who = await bare.get(f"{V1}/agent/whoami", headers=_bearer(raw))
    assert who.status_code == 200, who.text
    assert who.json()["effective_scopes"] == ["exercises:read"]


@pytest.mark.parametrize(
    "path", [f"{V1}/user/capabilities", f"{V1}/keys/envelopes", TOKENS, f"{V1}/admin/users"]
)
async def test_bearer_is_refused_on_routes_outside_the_table(
    client_factory: ClientFactory, db: AsyncSession, path: str
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read"])
    res = await bare.get(path, headers=_bearer(raw))
    assert res.status_code in (401, 403)
    if path.endswith(("/capabilities", "/agent-tokens")):
        assert res.status_code == 403
        assert _code(res) == "ERR_AGENT_SCOPE"


async def test_token_without_the_scope_cannot_write(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read"])
    res = await bare.post(f"{V1}/exercises", json={}, headers=_bearer(raw))
    assert res.status_code == 403
    assert _code(res) == "ERR_AGENT_SCOPE"


async def test_cookie_and_bearer_together_are_refused(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read"])
    res = await cookie.get(f"{V1}/exercises", headers=_bearer(raw))
    assert res.status_code == 400
    assert _code(res) == "ERR_AGENT_CREDENTIALS"


async def test_third_token_part_is_refused_with_401(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read"])
    res = await bare.get(f"{V1}/exercises", headers=_bearer(f"{raw}.{raw.split('.')[1]}"))
    assert res.status_code == 401


async def test_expired_token_is_refused(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db)
    raw, _ = await _insert_token(
        db, teacher, ["exercises:read"], expires_at=datetime.now(tz=UTC) - timedelta(minutes=1)
    )
    res = await bare.get(f"{V1}/exercises", headers=_bearer(raw))
    assert res.status_code == 401
    assert _code(res) == "ERR_AGENT_TOKEN_EXPIRED"


async def test_revoked_token_stops_working(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    status, body = await _create(cookie, ["exercises:read"])
    raw = str(body["token"])
    assert (await bare.get(f"{V1}/exercises", headers=_bearer(raw))).status_code == 200
    gone = await cookie.delete(f"{TOKENS}/{body['agent_token']['id']}")  # type: ignore[index]
    assert gone.status_code == 204
    assert (await bare.get(f"{V1}/exercises", headers=_bearer(raw))).status_code == 401


async def test_admin_switching_agent_access_off_deletes_tokens(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare, admin = await client_factory(3)
    teacher = await _teacher(cookie, db)
    teacher_id = teacher.id
    raw = await _raw_token(cookie, ["exercises:read"])
    await sign_in(admin, db, unique_email("admin"), role="admin")

    res = await admin.patch(
        f"{V1}/admin/users/{teacher_id}/features", json={"agent_access": False}
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    rows = (
        await db.execute(select(AgentToken).where(AgentToken.teacher_id == teacher_id))
    ).scalars().all()
    assert rows == []
    assert (await bare.get(f"{V1}/exercises", headers=_bearer(raw))).status_code in (401, 403)


@pytest.mark.parametrize(
    ("student_data", "storage_mode"), [(False, "all-server"), (True, "hybrid")]
)
async def test_student_scopes_drop_out_without_switch_or_server_results(
    client_factory: ClientFactory, db: AsyncSession, student_data: bool, storage_mode: str
) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=student_data, storage_mode=storage_mode)
    raw, _ = await _insert_token(
        db, teacher, ["exercises:read", "results:read"], envelope=True
    )
    who = await bare.get(f"{V1}/agent/whoami", headers=_bearer(raw))
    assert who.status_code == 200, who.text
    assert who.json()["scopes"] == ["exercises:read", "results:read"]
    assert who.json()["effective_scopes"] == ["exercises:read"]
    env = await bare.get(f"{V1}/agent/envelope", headers=_bearer(raw))
    assert env.status_code == 403


@pytest.mark.parametrize(("student_data", "allowed"), [(True, True), (False, False)])
async def test_hybrid_results_read_still_reads_the_anonymised_statistics(
    client_factory: ClientFactory, db: AsyncSession, student_data: bool, allowed: bool
) -> None:
    """Regression (#480): statistics always live on the server, so hybrid mode alone no longer blocks them; the admin switch still does, and results stay blocked."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=student_data, storage_mode="hybrid")
    exam = await cookie.post(f"{V1}/exams", json={"title": "E", "retention_until": "2027-12-31"})
    exam_id = exam.json()["id"]
    raw, _ = await _insert_token(db, teacher, ["results:read"], envelope=True)

    for url in (f"{V1}/exams/{exam_id}/statistics", f"{V1}/statistics"):
        res = await bare.get(url, headers=_bearer(raw))
        assert res.status_code == (200 if allowed else 403), res.text
    scores = await bare.get(f"{V1}/exams/{exam_id}/scores", headers=_bearer(raw))
    assert scores.status_code == 403
    who = await bare.get(f"{V1}/agent/whoami", headers=_bearer(raw))
    assert who.json()["effective_scopes"] == []


async def test_scores_write_without_results_read_is_refused(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db, student_data=True)
    status, body = await _create(cookie, ["scores:write"])
    assert status == 400, body
    res = await cookie.post(
        TOKENS,
        json={"name": "t", "scopes": ["scores:write"], "confirmation": CONFIRM},
    )
    assert _code(res) == "ERR_AGENT_SCOPE_REQUIRES"


async def test_write_scopes_need_their_read_scopes(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """Regression (issue #378): the connector reads a row before every edit, so a write-only token's tools always failed."""
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db)
    for scopes in (["exercises:write"], ["exams:read", "exams:write"], ["exercises:read", "exams:write"]):
        status, body = await _create(cookie, scopes)
        assert status == 400, (scopes, body)
    status, body = await _create(cookie, ["exercises:read", "exams:read", "exams:write"])
    assert status == 201, body


async def test_bridge_of_another_major_version_is_refused(
    client_factory: ClientFactory, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read"])
    headers = {**_bearer(raw), agent_tokens.BRIDGE_HEADER: "2.0.0"}

    monkeypatch.setattr(settings, "APP_VERSION", "3.1.0")
    res = await bare.get(f"{V1}/exercises", headers=headers)
    assert res.status_code == 409
    assert _code(res) == "ERR_BRIDGE_INCOMPATIBLE"

    monkeypatch.setattr(settings, "APP_VERSION", "0.0.0")
    assert (await bare.get(f"{V1}/exercises", headers=headers)).status_code == 200


async def test_permanent_delete_is_refused_for_agents(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    raw = await _raw_token(cookie, ["exercises:read", "exercises:write"])
    res = await bare.delete(
        f"{V1}/exercises/{uuid.uuid4()}", params={"permanent": "true"}, headers=_bearer(raw)
    )
    assert res.status_code == 403
    assert _code(res) == "ERR_AGENT_SCOPE"


async def test_wrong_password_creates_no_token(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    teacher = await _teacher(cookie, db)
    teacher_id = teacher.id
    res = await cookie.post(
        TOKENS,
        json={
            "name": "t",
            "scopes": ["exercises:read"],
            "confirmation": {"factor": "password", "password": "Wrong-password-1!"},
        },
    )
    assert res.status_code == 403
    db.expire_all()
    rows = (
        await db.execute(select(AgentToken).where(AgentToken.teacher_id == teacher_id))
    ).scalars().all()
    assert rows == []


async def test_envelope_list_excludes_agent_wraps(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    teacher = await _teacher(cookie, db)
    await _insert_token(db, teacher, ["exercises:read"], envelope=True)
    res = await cookie.get(f"{V1}/keys/envelopes")
    assert res.status_code == 200, res.text
    assert all(e["kind"] != "agent" for e in res.json()["envelopes"])
    assert res.json()["envelopes"] == []


async def test_purge_expired_deletes_tokens_and_their_envelopes(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    teacher = await _teacher(cookie, db)
    teacher_id = teacher.id
    past = datetime.now(tz=UTC) - timedelta(days=1)
    _, old = await _insert_token(db, teacher, ["exercises:read"], expires_at=past, envelope=True)
    _, fresh = await _insert_token(db, teacher, ["exercises:read"], envelope=True)
    old_id, fresh_id = old.id, fresh.id

    assert await agent_tokens.purge_expired(db, datetime.now(tz=UTC), dry_run=True) >= 1
    assert await agent_tokens.purge_expired(db, datetime.now(tz=UTC)) >= 1
    await db.commit()
    db.expire_all()

    assert await db.get(AgentToken, old_id) is None
    assert await db.get(AgentToken, fresh_id) is not None
    creds = (
        await db.execute(
            select(KeyEnvelope.credential_id).where(
                KeyEnvelope.teacher_id == teacher_id, KeyEnvelope.kind == AGENT_KIND
            )
        )
    ).scalars().all()
    assert creds == [fresh_id.bytes]


async def test_whoami_hands_latex_packages_only_to_latex_scopes(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """The bridge builds documents like the app; `/user/latex-packages` stays closed to tokens (issue #361)."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    with_latex, _ = await _insert_token(db, teacher, ["exams:read"])
    without, _ = await _insert_token(db, teacher, ["library:shared"])
    packages = (await bare.get(f"{V1}/agent/whoami", headers=_bearer(with_latex))).json()
    assert packages["latex_packages"] == {"entries": [], "all_subject_packages": False}
    none = (await bare.get(f"{V1}/agent/whoami", headers=_bearer(without))).json()
    assert none["latex_packages"] is None
    refused = await bare.get(f"{V1}/user/latex-packages", headers=_bearer(with_latex))
    assert refused.status_code == 403


async def test_whoami_hands_the_retention_window(
    client_factory: ClientFactory, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Regression for issue #466: the bridge dated new exams with the built-in window; `/user/capabilities` is closed to tokens."""
    monkeypatch.setattr(settings, "RETENTION_MIN_DAYS", 7)
    monkeypatch.setattr(settings, "RETENTION_MAX_DAYS", 400)
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    token, _ = await _insert_token(db, teacher, ["exams:read"])
    who = (await bare.get(f"{V1}/agent/whoami", headers=_bearer(token))).json()
    assert (who["retention_min_days"], who["retention_max_days"]) == (7, 400)


async def test_write_tokens_may_update_groups_and_duplicate_exams(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    await _teacher(cookie, db)
    created = await cookie.post(
        f"{V1}/exercises",
        json={"id": str(uuid.uuid4()), "name": "Group", "latex_body": r"Text \BE{1}"},
    )
    assert created.status_code == 201, created.text
    group_id = created.json()["exercise_group_id"]
    exam_id = str(uuid.uuid4())
    retention = (datetime.now(tz=UTC) + timedelta(days=30)).date().isoformat()
    exam = await cookie.post(
        f"{V1}/exams", json={"id": exam_id, "title": "E", "retention_until": retention}
    )
    assert exam.status_code == 201, exam.text
    duplicate = {"retention_until": retention, "pseudonym_version": 2}

    reader = await _raw_token(cookie, ["exercises:read", "exams:read"])
    res = await bare.patch(
        f"{V1}/exercises/groups/{group_id}", json={"name": "X"}, headers=_bearer(reader)
    )
    assert res.status_code == 403
    assert _code(res) == "ERR_AGENT_SCOPE"
    res = await bare.post(f"{V1}/exams/{exam_id}/duplicate", json=duplicate, headers=_bearer(reader))
    assert res.status_code == 403
    assert _code(res) == "ERR_AGENT_SCOPE"

    writer = await _raw_token(
        cookie, ["exercises:read", "exercises:write", "exams:read", "exams:write"]
    )
    res = await bare.patch(
        f"{V1}/exercises/groups/{group_id}", json={"name": "Renamed"}, headers=_bearer(writer)
    )
    assert res.status_code == 200, res.text
    assert res.json()["name"] == "Renamed"
    res = await bare.post(f"{V1}/exams/{exam_id}/duplicate", json=duplicate, headers=_bearer(writer))
    assert res.status_code == 201, res.text
    assert res.json()["id"] != exam_id


async def test_results_token_gets_no_scans_or_annotations_from_the_list(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """Regression: the annotation layer leaked to `results:read` tokens."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    exam = await cookie.post(f"{V1}/exams", json={"title": "E", "retention_until": "2027-12-31"})
    exam_id = exam.json()["id"]
    iv = base64.b64encode(b"123456789012").decode()
    created = await cookie.post(
        f"{V1}/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": "e" * 64,
            "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
            "scan_iv_b64": iv,
            "annotation_ciphertext_b64": base64.b64encode(b"strokes").decode(),
            "annotation_iv_b64": iv,
        },
    )
    assert created.status_code == 201, created.text
    url = f"{V1}/exams/{exam_id}/submissions"

    results, _ = await _insert_token(db, teacher, ["results:read"], envelope=True)
    listed = await bare.get(url, headers=_bearer(results))
    assert listed.status_code == 200, listed.text
    row = listed.json()[0]
    assert row["annotation_ciphertext_b64"] is None
    assert row["has_annotations"] is True
    layers = await bare.get(url, params={"include_annotations": "true"}, headers=_bearer(results))
    assert layers.status_code == 403
    assert _code(layers) == "ERR_AGENT_SCOPE"

    scans, _ = await _insert_token(db, teacher, ["scans:read"], envelope=True)
    listed = await bare.get(url, params={"include_annotations": "true"}, headers=_bearer(scans))
    assert listed.status_code == 200, listed.text
    assert listed.json()[0]["annotation_ciphertext_b64"] is not None


async def test_annotations_write_needs_scans_read_and_scores_write(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db, student_data=True)
    res = await cookie.post(
        TOKENS,
        json={
            "name": "t",
            "scopes": ["annotations:write", "scans:read", "results:read"],
            "confirmation": CONFIRM,
        },
    )
    assert res.status_code == 400, res.text
    assert _code(res) == "ERR_AGENT_SCOPE_REQUIRES"
    listed = await cookie.get(TOKENS)
    info = {s["scope"]: s for s in listed.json()["scopes"]}
    assert info["annotations:write"]["requires"] == ["scans:read", "scores:write"]
    assert info["scores:write"]["requires"] == ["results:read"]
    assert info["exams:read"]["requires"] == []


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


async def test_annotation_layer_is_compare_and_set(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """The agent's layer write and the grade page's save never overwrite a layer they have not read."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    exam = await cookie.post(f"{V1}/exams", json={"title": "E", "retention_until": "2027-12-31"})
    exam_id = exam.json()["id"]
    first_iv = _b64(b"A" * 12)
    created = await cookie.post(
        f"{V1}/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": "f" * 64,
            "annotation_ciphertext_b64": _b64(b"teacher"),
            "annotation_iv_b64": first_iv,
        },
    )
    assert created.status_code == 201, created.text
    sub_id = created.json()["id"]
    url = f"{V1}/exams/{exam_id}/submissions/{sub_id}/annotations"
    agent_iv = _b64(b"B" * 12)
    body = {"annotation_ciphertext_b64": _b64(b"agent"), "annotation_iv_b64": agent_iv}

    reader, _ = await _insert_token(db, teacher, ["scans:read"], envelope=True)
    refused = await bare.put(url, json={**body, "if_annotation_iv_b64": first_iv}, headers=_bearer(reader))
    assert refused.status_code == 403

    scopes = ["results:read", "scans:read", "scores:write", "annotations:write"]
    writer, _ = await _insert_token(db, teacher, scopes, envelope=True)
    stale = await bare.put(url, json={**body, "if_annotation_iv_b64": None}, headers=_bearer(writer))
    assert stale.status_code == 412, stale.text
    assert _code(stale) == "ERR_ANNOTATIONS_CHANGED"
    ok = await bare.put(url, json={**body, "if_annotation_iv_b64": first_iv}, headers=_bearer(writer))
    assert ok.status_code == 200, ok.text
    assert ok.json()["annotation_iv_b64"] == agent_iv

    # The grade page still holds the first layer: its save must not wipe the agent's marks.
    save = {
        "id": sub_id,
        "pseudonym_hmac": "f" * 64,
        "annotation_ciphertext_b64": _b64(b"teacher2"),
        "annotation_iv_b64": _b64(b"C" * 12),
    }
    lost = await cookie.post(
        f"{V1}/exams/{exam_id}/submissions", json={**save, "if_annotation_iv_b64": first_iv}
    )
    assert lost.status_code == 412, lost.text
    merged = await cookie.post(
        f"{V1}/exams/{exam_id}/submissions", json={**save, "if_annotation_iv_b64": agent_iv}
    )
    assert merged.status_code == 201, merged.text
    stored = await cookie.get(f"{V1}/exams/{exam_id}/submissions/{sub_id}")
    assert stored.json()["annotation_iv_b64"] == save["annotation_iv_b64"]


async def test_gradebook_scopes_read_plan_and_suggest_and_delete_only_ungraded(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """Criterion sheet uses (issues #387, #440): read, items with `gradebook:write`, grades with `grades:suggest`, a stale write 412, items deleted only to the trash and only without grades."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    course_id = await _course(cookie)
    student_id = await _student(cookie)
    item_id = str(uuid.uuid4())
    item_url = f"{V1}/gradebook/items/{item_id}"
    stored = await cookie.put(item_url, json={**SEALED, "course_id": course_id})
    assert stored.status_code == 200, stored.text

    reader, _ = await _insert_token(db, teacher, ["gradebook:read"], envelope=True)
    for path in (
        "/courses",
        "/roster/students",
        "/roster/enrolments",
        "/gradebook/items",
        "/gradebook/entries",
    ):
        res = await bare.get(f"{V1}{path}", headers=_bearer(reader))
        assert res.status_code == 200, (path, res.text)
    entry_url = f"{V1}/gradebook/entries/{uuid.uuid4()}"
    entry = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (
        await bare.put(item_url, json={**SEALED, "course_id": course_id}, headers=_bearer(reader))
    ).status_code == 403
    assert (await bare.put(entry_url, json=entry, headers=_bearer(reader))).status_code == 403

    planner, _ = await _insert_token(
        db, teacher, ["gradebook:read", "gradebook:write", "rubrics:read"], envelope=True
    )
    stale = await bare.put(
        item_url,
        json={**SEALED, "course_id": course_id, "expected_updated_at": "2000-01-01T00:00:00Z"},
        headers=_bearer(planner),
    )
    assert stale.status_code == 412, stale.text
    assert _code(stale) == "ERR_SEALED_ROW_STALE"
    fresh = await bare.put(
        item_url,
        json={**SEALED, "course_id": course_id, "expected_updated_at": stored.json()["updated_at"]},
        headers=_bearer(planner),
    )
    assert fresh.status_code == 200, fresh.text
    assert (await bare.put(entry_url, json=entry, headers=_bearer(planner))).status_code == 403
    assert (await bare.delete(item_url, headers=_bearer(reader))).status_code == 403
    assert (
        await bare.delete(f"{item_url}?permanent=true", headers=_bearer(planner))
    ).status_code == 403
    spare_url = f"{V1}/gradebook/items/{uuid.uuid4()}"
    assert (await cookie.put(spare_url, json={**SEALED, "course_id": course_id})).status_code == 200
    # Closing the use's team sign-up link belongs to deleting it; reading or opening one does not.
    signup_url = f"{V1}/courses/{course_id}/sheet-shares/{'c' * 64}/signup"
    assert (await bare.delete(signup_url, headers=_bearer(planner))).status_code == 204
    assert (await bare.delete(signup_url, headers=_bearer(reader))).status_code == 403
    assert (await bare.get(signup_url, headers=_bearer(planner))).status_code == 403
    assert (await bare.delete(spare_url, headers=_bearer(planner))).status_code == 204

    grader, _ = await _insert_token(
        db, teacher, ["gradebook:read", "grades:suggest"], envelope=True
    )
    written = await bare.put(entry_url, json=entry, headers=_bearer(grader))
    assert written.status_code == 200, written.text
    assert (await bare.delete(entry_url, headers=_bearer(grader))).status_code == 403
    graded = await bare.delete(item_url, headers=_bearer(planner))
    assert graded.status_code == 409, graded.text
    assert _code(graded) == "ERR_GRADE_ITEM_HAS_GRADES"
    gone = await bare.put(
        f"{V1}/gradebook/entries/{uuid.uuid4()}",
        json={**entry, "expected_updated_at": written.json()["updated_at"]},
        headers=_bearer(grader),
    )
    assert gone.status_code == 412, gone.text


async def test_gradebook_write_scopes_need_their_read_scopes(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db, student_data=True)
    info = {s["scope"]: s for s in (await cookie.get(TOKENS)).json()["scopes"]}
    assert info["gradebook:write"]["requires"] == ["gradebook:read", "rubrics:read"]
    assert info["grades:suggest"]["requires"] == ["gradebook:read"]
    assert info["gradebook:read"]["student_data"] is True


async def test_seating_scopes_reseal_courses_and_edit_rooms_only_as_allowed(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    """Seating plans (issue #389): `seating:read` reads courses and rooms; `seating:write` reseals a course's details only with `expected_updated_at`, never its title or archive state."""
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    course_id = await _course(cookie)
    course_url = f"{V1}/courses/{course_id}"
    stored = next(c for c in (await cookie.get(f"{V1}/courses")).json() if c["id"] == course_id)
    room = {"id": "r1", "name": "Room", "cols": 2, "rows": 2, "front": "top", "cells": ["0,0"]}

    reader, _ = await _insert_token(db, teacher, ["seating:read"], envelope=True)
    for path in ("/courses", "/roster/students", "/roster/enrolments", "/rooms"):
        res = await bare.get(f"{V1}{path}", headers=_bearer(reader))
        assert res.status_code == 200, (path, res.text)
    assert (await bare.get(f"{V1}/gradebook/items", headers=_bearer(reader))).status_code == 403
    assert (await bare.put(f"{V1}/rooms/r1", json=room, headers=_bearer(reader))).status_code == 403
    reseal = {"details": SEALED, "expected_updated_at": stored["updated_at"]}
    assert (await bare.patch(course_url, json=reseal, headers=_bearer(reader))).status_code == 403

    writer, _ = await _insert_token(db, teacher, ["seating:read", "seating:write"], envelope=True)
    assert (await bare.put(f"{V1}/rooms/r1", json=room, headers=_bearer(writer))).status_code == 200
    assert (await bare.delete(f"{V1}/rooms/r1", headers=_bearer(writer))).status_code == 204
    for refused in (
        {"details": SEALED},
        {**reseal, "title": "Renamed"},
        {**reseal, "archived": True},
        {"details": None, "expected_updated_at": stored["updated_at"]},
    ):
        res = await bare.patch(course_url, json=refused, headers=_bearer(writer))
        assert res.status_code == 403, (refused, res.text)
    stale = await bare.patch(
        course_url,
        json={**reseal, "expected_updated_at": "2000-01-01T00:00:00Z"},
        headers=_bearer(writer),
    )
    assert stale.status_code == 412, stale.text
    assert _code(stale) == "ERR_SEALED_ROW_STALE"
    fresh = await bare.patch(course_url, json=reseal, headers=_bearer(writer))
    assert fresh.status_code == 200, fresh.text
    assert (await bare.delete(course_url, headers=_bearer(writer))).status_code == 403


async def test_participation_read_scope_reads_notes_but_never_writes(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    token, _ = await _insert_token(db, teacher, ["participation:read"], envelope=True)
    for path in ("/courses", "/roster/students", "/gradebook/items", "/participation/notes"):
        res = await bare.get(f"{V1}{path}", headers=_bearer(token))
        assert res.status_code == 200, (path, res.text)
    note_url = f"{V1}/participation/notes/{uuid.uuid4()}"
    assert (await bare.put(note_url, json=SEALED, headers=_bearer(token))).status_code == 403
    assert (await bare.delete(note_url, headers=_bearer(token))).status_code == 403
    assert (await bare.get(f"{V1}/gradebook/entries", headers=_bearer(token))).status_code == 403


async def test_seating_write_needs_seating_read(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    (cookie,) = await client_factory(1)
    await _teacher(cookie, db, student_data=True)
    info = {s["scope"]: s for s in (await cookie.get(TOKENS)).json()["scopes"]}
    assert info["seating:write"]["requires"] == ["seating:read"]
    assert info["participation:read"]["student_data"] is True


async def test_create_accepts_every_scope(client_factory: ClientFactory, db: AsyncSession) -> None:
    """Regression #416: the list cap was 16 while the dialog offers every scope."""
    cookie, _ = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    key_id = await current_key_id(db, teacher.id)
    if key_id is None:
        key_id = b"k" * 16
        db.add(
            KeyEnvelope(
                teacher_id=teacher.id, kind="password", kdf="argon2id", kdf_salt=bytes(16),
                kdf_params={}, wrapped_bundle=b"b" * 48, wrap_iv=bytes(12), key_id=key_id,
            )
        )
        await db.commit()
    envelope = {
        "kdf": "hkdf",
        "kdf_salt_b64": base64.b64encode(bytes(16)).decode(),
        "wrapped_bundle_b64": base64.b64encode(b"b" * 48).decode(),
        "wrap_iv_b64": base64.b64encode(bytes(12)).decode(),
        "key_id_b64": base64.b64encode(key_id).decode(),
    }
    status, body = await _create(cookie, list(agent_scopes.ALL_SCOPES), envelope=envelope)
    assert status == 201, body
