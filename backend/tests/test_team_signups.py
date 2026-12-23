"""Team sign-up links (issue #434): one class link per sheet use, each student submitted once, codes spent once, uniform 404s."""
from __future__ import annotations

import base64
import hashlib
import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.teacher import Teacher
from app.models.team_signup import TeamSignupLink
from app.services import team_signups

from .factors import sign_in

SCOPE = "c" * 64
A, B, C = "a" * 64, "b" * 64, "e" * 64


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


async def _course(client: AsyncClient) -> str:
    course_id = str(uuid.uuid4())
    resp = await client.post("/api/v1/courses", json={"id": course_id, "title": "10a Mathe"})
    assert resp.status_code == 201, resp.text
    return course_id


def _base(course_id: str) -> str:
    return f"/api/v1/courses/{course_id}/sheet-shares/{SCOPE}/signup"


def _link(lookup: bytes, **extra: object) -> dict[str, object]:
    return {
        "id": str(uuid.uuid4()),
        "lookup_hash": hashlib.sha256(lookup).hexdigest(),
        "wrapped_key_b64": _b64(os.urandom(60)),
        "header": {"iv_b64": _b64(os.urandom(12)), "ciphertext_b64": _b64(b"header")},
        "min_size": 2,
        "max_size": 3,
        "expires_at": (datetime.now(UTC) + timedelta(days=14)).isoformat(),
        **extra,
    }


def _team(lookup: bytes, members: list[str], code: str | None = None) -> dict[str, object]:
    return {
        "lookup_b64": _b64(lookup),
        "id": str(uuid.uuid4()),
        "members": members,
        "code": code,
        "iv_b64": _b64(os.urandom(12)),
        "ciphertext_b64": _b64(b"team"),
    }


@pytest.mark.asyncio
async def test_each_student_can_be_submitted_once_until_the_teacher_frees_them(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "signup-owner@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _link(lookup)
    put = await client.put(_base(course_id), json=body)
    assert put.status_code == 200, put.text
    link_id = body["id"]
    cookies = dict(client.cookies)

    client.cookies.clear()
    opened = await client.post(f"/api/v1/signups/{link_id}/open", json={"lookup_b64": _b64(lookup)})
    assert opened.status_code == 200, opened.text
    assert opened.json()["taken"] == []
    url = f"/api/v1/signups/{link_id}/submit"
    assert (await client.post(url, json=_team(lookup, [A]))).status_code == 422
    assert (await client.post(url, json=_team(lookup, [A, B]))).status_code == 204
    # B is taken: the whole team is refused and C stays free.
    assert (await client.post(url, json=_team(lookup, [B, C]))).status_code == 409
    taken = (await client.post(f"/api/v1/signups/{link_id}/open", json={"lookup_b64": _b64(lookup)})).json()
    assert taken["taken"] == [A, B]

    client.cookies.update(cookies)
    got = (await client.get(_base(course_id))).json()
    assert len(got["submissions"]) == 1
    assert got["claims"] == [A, B]
    sub_id = got["submissions"][0]["id"]
    assert (await client.delete(_base(course_id) + f"/submissions/{sub_id}")).status_code == 204
    change = {"add": [C], "remove": [B]}
    assert (await client.post(_base(course_id) + "/claims", json=change)).status_code == 204
    got = (await client.get(_base(course_id))).json()
    assert got["submissions"] == []
    assert got["claims"] == [A, C]


@pytest.mark.asyncio
async def test_codes_are_spent_once_and_closing_answers_404(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "signup-codes@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _link(lookup, codes_required=True)
    assert (await client.put(_base(course_id), json=body)).status_code == 200
    link_id = uuid.UUID(str(body["id"]))
    hashes = [team_signups.code_hash(link_id, "ABCDEFGH")]
    assert (await client.post(_base(course_id) + "/codes", json={"code_hashes": hashes})).json() == 1
    cookies = dict(client.cookies)

    client.cookies.clear()
    open_url = f"/api/v1/signups/{link_id}/open"
    for code in (None, "WRONG-CODE"):
        refused = await client.post(open_url, json={"lookup_b64": _b64(lookup), "code": code})
        assert refused.status_code == 403
        assert "header" not in refused.text
    opened = await client.post(open_url, json={"lookup_b64": _b64(lookup), "code": "abcd efgh"})
    assert opened.status_code == 200
    # Opening checks the code without spending it.
    assert (await client.post(open_url, json={"lookup_b64": _b64(lookup), "code": "ABCDEFGH"})).status_code == 200
    url = f"/api/v1/signups/{link_id}/submit"
    assert (await client.post(url, json=_team(lookup, [A, B]))).status_code == 403
    # Without a code even a wrong team size answers only "code needed".
    assert (await client.post(url, json=_team(lookup, [A, A]))).status_code == 403
    assert (await client.post(url, json=_team(lookup, [A, B], "WRONG-CODE"))).status_code == 403
    assert (await client.post(url, json=_team(lookup, [A, B], "abcd-efgh"))).status_code == 204
    assert (await client.post(url, json=_team(lookup, [C, "f" * 64], "ABCD-EFGH"))).status_code == 403

    client.cookies.update(cookies)
    assert (await client.delete(_base(course_id))).status_code == 204
    client.cookies.clear()
    opened = await client.post(f"/api/v1/signups/{link_id}/open", json={"lookup_b64": _b64(lookup)})
    assert opened.status_code == 404
    assert opened.headers.get("code") == "ERR_SIGNUP_NOT_FOUND"


@pytest.mark.asyncio
async def test_wrong_link_expired_link_and_switched_off_account_look_alike(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await sign_in(client, db, "signup-off@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _link(lookup)
    assert (await client.put(_base(course_id), json=body)).status_code == 200
    link_id = body["id"]
    open_url = f"/api/v1/signups/{link_id}/open"
    assert (await client.post(open_url, json={"lookup_b64": _b64(os.urandom(32))})).status_code == 404

    await db.execute(update(Teacher).where(Teacher.id == teacher.id).values(allow_student_signup=False))
    await db.commit()
    assert (await client.post(open_url, json={"lookup_b64": _b64(lookup)})).status_code == 404
    assert (await client.get(_base(course_id))).status_code == 200  # the owner still sees and closes it

    await db.execute(update(Teacher).where(Teacher.id == teacher.id).values(allow_student_signup=True))
    mine = TeamSignupLink.id == uuid.UUID(str(link_id))
    await db.execute(
        update(TeamSignupLink).where(mine).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await db.commit()
    assert (await client.post(open_url, json={"lookup_b64": _b64(lookup)})).status_code == 404
    assert await team_signups.purge_expired(db, datetime.now(UTC)) >= 1
    assert (await db.execute(select(TeamSignupLink).where(mine))).all() == []


@pytest.mark.asyncio
async def test_a_new_link_replaces_the_old_one_and_goes_with_the_course(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "signup-replace@example.com")
    course_id = await _course(client)
    first_lookup = os.urandom(32)
    first = _link(first_lookup)
    assert (await client.put(_base(course_id), json=first)).status_code == 200
    bad = _link(os.urandom(32), min_size=4, max_size=2)
    assert (await client.put(_base(course_id), json=bad)).status_code == 422
    second = _link(os.urandom(32))
    assert (await client.put(_base(course_id), json=second)).json()["id"] == second["id"]
    opened = await client.post(
        f"/api/v1/signups/{first['id']}/open", json={"lookup_b64": _b64(first_lookup)}
    )
    assert opened.status_code == 404

    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    mine = TeamSignupLink.course_id == uuid.UUID(course_id)
    assert (await db.execute(select(TeamSignupLink).where(mine))).all() == []

    await sign_in(client, db, "signup-intruder@example.com")
    assert (await client.get(_base(course_id))).status_code == 404


@pytest.mark.asyncio
async def test_blocked_module_refuses_a_new_link(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, "signup-module@example.com")
    course_id = await _course(client)
    # Blocking criterion sheets blocks planning and the sign-up link that need them (issue #219).
    await db.execute(update(Teacher).where(Teacher.id == teacher.id).values(blocked_modules=["criterion_sheets"]))
    await db.commit()
    resp = await client.put(_base(course_id), json=_link(os.urandom(32)))
    assert resp.status_code == 403
    assert resp.headers.get("code") == "ERR_FEATURE_NOT_ALLOWED"


@pytest.mark.asyncio
async def test_a_repeated_submission_succeeds_again_without_a_second_team(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Regression: a phone that lost the first answer and sent the same team again was told a member is "already taken"."""
    await sign_in(client, db, "signup-repeat@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _link(lookup, codes_required=True)
    assert (await client.put(_base(course_id), json=body)).status_code == 200
    link_id = uuid.UUID(str(body["id"]))
    hashes = [team_signups.code_hash(link_id, "ABCDEFGH")]
    assert (await client.post(_base(course_id) + "/codes", json={"code_hashes": hashes})).json() == 1
    cookies = dict(client.cookies)

    client.cookies.clear()
    url = f"/api/v1/signups/{link_id}/submit"
    team = _team(lookup, [A, B], "ABCD-EFGH")
    assert (await client.post(url, json=team)).status_code == 204
    # Same id again, its code already spent: accepted, nothing new stored.
    assert (await client.post(url, json=team)).status_code == 204
    # A different id for the same members is still refused.
    assert (await client.post(url, json={**team, "id": str(uuid.uuid4())})).status_code in (403, 409)

    client.cookies.update(cookies)
    got = (await client.get(_base(course_id))).json()
    assert len(got["submissions"]) == 1
    assert got["claims"] == [A, B]


@pytest.mark.asyncio
@pytest.mark.parametrize("off", [{"allow_student_signup": False}, {"blocked_modules": ["team_signup"]}])
async def test_a_switched_off_link_takes_no_teams_and_can_still_be_read_and_closed(
    client: AsyncClient, db: AsyncSession, off: dict[str, object]
) -> None:
    teacher = await sign_in(client, db, f"signup-off-{uuid.uuid4().hex[:8]}@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _link(lookup)
    assert (await client.put(_base(course_id), json=body)).status_code == 200
    public = f"/api/v1/signups/{body['id']}"
    waiting = _team(lookup, [A, B])
    assert (await client.post(f"{public}/submit", json=waiting)).status_code == 204
    await db.execute(update(Teacher).where(Teacher.id == teacher.id).values(**off))
    await db.commit()

    for url, sent in ((f"{public}/open", {"lookup_b64": _b64(lookup)}), (f"{public}/submit", _team(lookup, [C, "f" * 64]))):
        refused = await client.post(url, json=sent)
        assert (refused.status_code, refused.headers.get("code")) == (404, "ERR_SIGNUP_NOT_FOUND")
    link = await client.get(_base(course_id))
    assert [s["id"] for s in link.json()["submissions"]] == [waiting["id"]]
    assert (await client.delete(f"{_base(course_id)}/submissions/{waiting['id']}")).status_code == 204
    assert (await client.delete(_base(course_id))).status_code == 204
    assert (await client.get(_base(course_id))).json() is None
    assert (await client.put(_base(course_id), json=_link(os.urandom(32)))).status_code == 403
