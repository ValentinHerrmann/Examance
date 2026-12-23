"""Scores, grades and annotation layers name when an agent token last wrote them (docs/dev/agent_bridge.md "Who wrote last")."""
from __future__ import annotations

import base64
import uuid
from datetime import datetime
from typing import Any

from httpx import AsyncClient
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas import trash as trash_schemas
from tests.conftest import ClientFactory
from tests.test_agent_tokens import _bearer, _insert_token, _teacher
from tests.test_courses import SEALED, _course, _student
from tests.test_trash import _groups

V1 = "/api/v1"
SCOPES = ["results:read", "scans:read", "scores:write", "annotations:write", "gradebook:read", "grades:suggest"]


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def _score(exercise_id: str, iv: bytes) -> dict[str, Any]:
    return {"exercise_id": exercise_id, "payload_ciphertext_b64": _b64(b"sealed"), "payload_iv_b64": _b64(iv * 12)}


async def _paper(cookie: AsyncClient, exercises: int) -> tuple[str, list[str]]:
    """An exam with free-text exercises and one submission with a layer: (submission URL, exercise ids)."""
    ids = []
    for n in range(exercises):
        made = await cookie.post(f"{V1}/exercises", json={"name": f"A{n}", "latex_body": "x", "max_points": 5})
        assert made.status_code == 201, made.text
        ids.append(made.json()["id"])
    links = [{"exercise_id": ex, "order_index": i} for i, ex in enumerate(ids, 1)]
    exam = await cookie.post(f"{V1}/exams", json={"title": "E", "retention_until": "2027-12-31", "exercise_links": links})
    assert exam.status_code == 201, exam.text
    exam_id = exam.json()["id"]
    created = await cookie.post(
        f"{V1}/exams/{exam_id}/submissions",
        json={"pseudonym_hmac": "a" * 64, "annotation_ciphertext_b64": _b64(b"layer"), "annotation_iv_b64": _b64(b"A" * 12)},
    )
    assert created.status_code == 201, created.text
    assert created.json()["annotation_agent_at"] is None
    return f"{V1}/exams/{exam_id}/submissions/{created.json()['id']}", ids


async def _times(cookie: AsyncClient, url: str) -> dict[str, str | None]:
    rows = (await cookie.get(f"{url}/scores")).json()
    return {r["exercise_id"]: r["agent_token_at"] for r in rows}


async def test_scores_name_their_last_writer(client_factory: ClientFactory, db: AsyncSession) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    url, (first, second) = await _paper(cookie, 2)
    raw, _ = await _insert_token(db, teacher, SCOPES, envelope=True)

    own = await cookie.put(f"{url}/scores", json={"scores": [_score(first, b"1"), _score(second, b"1")]})
    assert own.status_code == 200, own.text
    assert await _times(cookie, url) == {first: None, second: None}

    written = await bare.put(f"{url}/scores", json={"scores": [_score(first, b"2")]}, headers=_bearer(raw))
    assert written.status_code == 200, written.text
    times = await _times(cookie, url)
    assert times[second] is None, "an unlisted row keeps its writer"
    assert datetime.fromisoformat(str(times[first])).year >= 2026
    exam_wide = await cookie.get(f"{url.split('/submissions')[0]}/scores")
    assert {r["exercise_id"]: r["agent_token_at"] for r in exam_wide.json()} == times

    assert (await cookie.put(f"{url}/scores", json={"scores": [_score(first, b"3")]})).status_code == 200
    assert await _times(cookie, url) == {first: None, second: None}


async def test_writer_fields_are_read_only(client_factory: ClientFactory, db: AsyncSession) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    url, (exercise,) = await _paper(cookie, 1)
    raw, _ = await _insert_token(db, teacher, SCOPES, envelope=True)
    row = {**_score(exercise, b"2"), "agent_token_at": None}
    await bare.put(f"{url}/scores", json={"scores": [row]}, headers=_bearer(raw))
    assert (await _times(cookie, url))[exercise] is not None


async def test_layer_and_scores_keep_their_writer_through_the_trash(
    client_factory: ClientFactory, db: AsyncSession
) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    url, (exercise,) = await _paper(cookie, 1)
    raw, _ = await _insert_token(db, teacher, SCOPES, envelope=True)
    layer = {"annotation_ciphertext_b64": _b64(b"agent"), "annotation_iv_b64": _b64(b"B" * 12), "if_annotation_iv_b64": _b64(b"A" * 12)}
    marked = await bare.put(f"{url}/annotations", json=layer, headers=_bearer(raw))
    assert marked.status_code == 200, marked.text
    layer_time = marked.json()["annotation_agent_at"]
    assert layer_time is not None
    await bare.put(f"{url}/scores", json={"scores": [_score(exercise, b"2")]}, headers=_bearer(raw))
    before = await _times(cookie, url)

    assert (await cookie.delete(f"{url}/grading")).status_code == 204
    assert (await cookie.get(url)).json()["annotation_agent_at"] is None
    (group,) = await _groups(cookie)
    restored = await cookie.post(f"{V1}/trash/{group['group_id']}/restore")
    assert restored.status_code == 200, restored.text
    assert (await cookie.get(url)).json()["annotation_agent_at"] == layer_time
    assert await _times(cookie, url) == before

    listed = (await cookie.get(url.rsplit("/", 1)[0])).json()
    assert listed[0]["annotation_agent_at"] == layer_time
    # The time stays through every save until the teacher looked through the sheet.
    base = {"id": url.rsplit("/", 1)[1], "pseudonym_hmac": "a" * 64}
    collection = url.rsplit("/", 1)[0]
    assert (await cookie.post(collection, json={**base, "total_score": 3})).json()["annotation_agent_at"] == layer_time
    own = {"annotation_ciphertext_b64": _b64(b"own"), "annotation_iv_b64": _b64(b"C" * 12)}
    for body in (own, {**own, "if_annotation_iv_b64": _b64(b"C" * 12)}):
        sent = await cookie.post(collection, json={**base, **body})
        assert sent.status_code == 201, sent.text
        assert sent.json()["annotation_agent_at"] == layer_time
    checked = {**own, "if_annotation_iv_b64": _b64(b"C" * 12), "annotations_checked": True}
    assert (await cookie.post(collection, json={**base, **checked})).json()["annotation_agent_at"] is None


async def test_a_deleted_layer_has_no_writer(client_factory: ClientFactory, db: AsyncSession) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    url, _ = await _paper(cookie, 1)
    raw, _ = await _insert_token(db, teacher, SCOPES, envelope=True)
    layer = {"annotation_ciphertext_b64": _b64(b"agent"), "annotation_iv_b64": _b64(b"B" * 12), "if_annotation_iv_b64": _b64(b"A" * 12)}
    assert (await bare.put(f"{url}/annotations", json=layer, headers=_bearer(raw))).json()["annotation_agent_at"] is not None
    collection, sub_id = url.rsplit("/", 1)
    cleared = await cookie.post(collection, json={"id": sub_id, "pseudonym_hmac": "a" * 64, "clear_annotations": True})
    assert cleared.status_code == 201, cleared.text
    assert cleared.json()["annotation_agent_at"] is None


def test_trash_rows_with_a_seal_carry_the_writer() -> None:
    """Taking results over from the trash reads these rows, so each model of a sealed row names the last writer."""
    for model in vars(trash_schemas).values():
        if isinstance(model, type) and issubclass(model, BaseModel) and "payload_iv_b64" in model.model_fields:
            assert "agent_token_at" in model.model_fields, model.__name__


async def test_grades_name_their_last_writer(client_factory: ClientFactory, db: AsyncSession) -> None:
    cookie, bare = await client_factory(2)
    teacher = await _teacher(cookie, db, student_data=True)
    course_id, student_id = await _course(cookie), await _student(cookie)
    item_id = str(uuid.uuid4())
    await cookie.put(f"{V1}/gradebook/items/{item_id}", json={**SEALED, "course_id": course_id})
    raw, _ = await _insert_token(db, teacher, SCOPES, envelope=True)
    url = f"{V1}/gradebook/entries/{uuid.uuid4()}"
    body = {**SEALED, "item_id": item_id, "student_id": student_id}

    written = await bare.put(url, json=body, headers=_bearer(raw))
    assert written.status_code == 200, written.text
    assert written.json()["agent_token_at"] is not None
    assert (await cookie.get(f"{V1}/gradebook/entries")).json()[0]["agent_token_at"] is not None
    assert (await cookie.put(url, json=body)).json()["agent_token_at"] is None
    assert (await cookie.get(f"{V1}/gradebook/entries")).json()[0]["agent_token_at"] is None
