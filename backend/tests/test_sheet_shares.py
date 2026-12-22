"""Filled criterion sheets sent to students (issue #427): shares and delivery statuses scoped to a course's sheet use."""
from __future__ import annotations

import asyncio
import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.result_delivery import ResultDelivery
from app.models.result_share import ResultShare
from app.models.teacher import Teacher
from app.services import account_mail

from .factors import sign_in
from .test_result_shares import _b64, _share

SCOPE = "c" * 64
OTHER_SCOPE = "d" * 64
STUDENT = "e" * 64


async def _course(client: AsyncClient) -> str:
    course_id = str(uuid.uuid4())
    resp = await client.post("/api/v1/courses", json={"id": course_id, "title": "10a Mathe"})
    assert resp.status_code == 201, resp.text
    return course_id


def _base(course_id: str, scope: str = SCOPE) -> str:
    return f"/api/v1/courses/{course_id}/sheet-shares/{scope}"


@pytest.mark.asyncio
async def test_sheet_share_is_scoped_to_its_use_and_opens_like_a_result(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "sheet-share@example.com")
    course_id = await _course(client)
    lookup = os.urandom(32)
    body = _share(lookup, student=STUDENT)
    created = await client.post(_base(course_id), json=body)
    assert created.status_code == 201, created.text
    assert [s["id"] for s in (await client.get(_base(course_id))).json()] == [body["id"]]
    assert (await client.get(_base(course_id, OTHER_SCOPE))).json() == []

    # The same student in another use of the course gets a separate link.
    other = _share(os.urandom(32), student=STUDENT)
    assert (await client.post(_base(course_id, OTHER_SCOPE), json=other)).status_code == 201
    assert len((await client.get(_base(course_id))).json()) == 1

    # An id held by another owner is refused instead of moved.
    stolen = {**_share(os.urandom(32), student="f" * 64), "id": body["id"]}
    assert (await client.post(_base(course_id, OTHER_SCOPE), json=stolen)).status_code == 409

    client.cookies.clear()
    opened = await client.post(f"/api/v1/shares/{body['id']}/open", json={"lookup_b64": _b64(lookup)})
    assert opened.status_code == 200, opened.text
    objection = await client.post(
        f"/api/v1/shares/{body['id']}/review",
        json={"lookup_b64": _b64(lookup), "iv_b64": _b64(os.urandom(12)), "ciphertext_b64": _b64(b"x")},
    )
    assert objection.status_code == 404


@pytest.mark.asyncio
async def test_sheet_share_refuses_objections_and_foreign_courses(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "sheet-owner@example.com")
    course_id = await _course(client)
    reviewed = {
        **_share(os.urandom(32), student=STUDENT),
        "review_until": (datetime.now(UTC) + timedelta(days=3)).isoformat(),
    }
    assert (await client.post(_base(course_id), json=reviewed)).status_code == 400
    assert (await client.get(_base(str(uuid.uuid4())))).status_code == 404
    assert (await client.get(f"/api/v1/courses/{course_id}/sheet-shares/not-hex")).status_code == 422

    await sign_in(client, db, "sheet-intruder@example.com")
    assert (await client.get(_base(course_id))).status_code == 404


@pytest.mark.asyncio
async def test_sheet_shares_revoke_and_go_with_the_course(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "sheet-revoke@example.com")
    course_id = await _course(client)
    first = _share(os.urandom(32), student=STUDENT)
    second = _share(os.urandom(32), student="f" * 64)
    for body in (first, second):
        assert (await client.post(_base(course_id), json=body)).status_code == 201
    assert (await client.delete(_base(course_id) + f"?student_key={STUDENT}")).status_code == 204
    assert [s["id"] for s in (await client.get(_base(course_id))).json()] == [second["id"]]

    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    left = (await db.execute(select(ResultShare).where(ResultShare.course_id == uuid.UUID(course_id)))).all()
    assert left == []


@pytest.mark.asyncio
async def test_sheet_mail_uses_sheet_wording_and_records_status(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    teacher = await sign_in(client, db, "sheet-mail@example.com")
    await db.execute(update(Teacher).where(Teacher.id == teacher.id).values(allow_result_delivery=True))
    await db.commit()
    monkeypatch.setattr("app.routers.integrations.mail_configured", lambda: True)
    sent: list[account_mail.Mail] = []

    async def fake_send(mail: account_mail.Mail) -> bool:
        await asyncio.sleep(0)
        sent.append(mail)
        return True

    monkeypatch.setattr(account_mail, "send", fake_send)
    course_id = await _course(client)
    expires = (datetime.now(UTC) + timedelta(days=30)).isoformat()
    body: dict[str, object] = {
        "sheet_course_id": course_id,
        "sheet_scope_key": SCOPE,
        "exam_title": "Referat",
        "locale": "de",
        "kind": "sheet",
        "recipients": [
            {
                "email": "student@example.com",
                "student_key": STUDENT,
                "url": "http://localhost:5173/result#abc",
                "expires_at": expires,
            }
        ],
    }
    # A sheet mail must name the sheet, and a sheet owner must send the sheet wording.
    assert (await client.post("/api/v1/integrations/mail/results", json={**body, "kind": "result"})).status_code == 400
    # The student needs a live link of this sheet use.
    unlinked = await client.post("/api/v1/integrations/mail/results", json=body)
    assert unlinked.json() == {"sent": 0, "failed": [0], "unlinked": [0], "unclear": []}
    assert sent == []
    share = _share(os.urandom(32), student=STUDENT)
    assert (await client.post(_base(course_id), json=share)).status_code == 201
    resp = await client.post("/api/v1/integrations/mail/results", json=body)
    assert resp.status_code == 200, resp.text
    assert sent[0].subject == "Dein Bewertungsraster: Referat"

    statuses = (await client.get(_base(course_id) + "/deliveries")).json()
    assert [(s["student_key"], s["status"]) for s in statuses] == [(STUDENT, "sent")]
    assert (await client.get(_base(course_id, OTHER_SCOPE) + "/deliveries")).json() == []
    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    left = select(ResultDelivery).where(ResultDelivery.course_id == uuid.UUID(course_id))
    assert (await db.execute(left)).all() == []


@pytest.mark.asyncio
async def test_deleted_roster_student_loses_sheet_links_in_every_course(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "sheet-roster@example.com")
    first, second = await _course(client), await _course(client)
    for course_id, scope in ((first, SCOPE), (second, OTHER_SCOPE)):
        assert (await client.post(_base(course_id, scope), json=_share(os.urandom(32), student=STUDENT))).status_code == 201
    kept = _share(os.urandom(32), student="f" * 64)
    assert (await client.post(_base(first), json=kept)).status_code == 201

    assert (await client.delete(f"/api/v1/sheet-shares/students/{STUDENT}")).status_code == 204
    assert [s["id"] for s in (await client.get(_base(first))).json()] == [kept["id"]]
    assert (await client.get(_base(second, OTHER_SCOPE))).json() == []
