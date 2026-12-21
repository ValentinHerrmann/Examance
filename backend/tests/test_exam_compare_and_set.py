"""Compare-and-set on PATCH /exams/{id} (#465): a writer that read the exam earlier never overwrites a newer change."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .factors import sign_in
from .test_exam_contributions import PROPOSALS, _changed_fork, _propose
from .test_exam_sharing import _fork, setup  # noqa: F401

EXAMS = "/api/v1/exams"
EXERCISES = "/api/v1/exercises"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


@pytest.mark.asyncio
async def test_stale_expected_updated_at_is_refused(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "exam-cas@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    read_at = exam["updated_at"]
    assert read_at

    first = await client.patch(f"{EXAMS}/{exam['id']}", json={"title": "Teacher", "expected_updated_at": read_at})
    assert first.status_code == 200, first.text
    assert first.json()["updated_at"] != read_at

    stale = await client.patch(f"{EXAMS}/{exam['id']}", json={"title": "Agent", "expected_updated_at": read_at})
    assert stale.status_code == 412, stale.text
    assert stale.headers.get("code") == "ERR_SEALED_ROW_STALE"
    assert (await client.get(f"{EXAMS}/{exam['id']}")).json()["title"] == "Teacher"


@pytest.mark.asyncio
async def test_link_only_edit_moves_updated_at(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "exam-cas-links@example.com")
    ex = (await client.post(EXERCISES, json={"name": "Eins", "latex_body": "\\BE"})).json()["id"]
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    linked = await client.patch(
        f"{EXAMS}/{exam['id']}", json={"exercise_links": [{"exercise_id": ex, "order_index": 1}]}
    )
    assert linked.status_code == 200, linked.text
    stale = await client.patch(
        f"{EXAMS}/{exam['id']}", json={"exercise_links": [], "expected_updated_at": exam["updated_at"]}
    )
    assert stale.status_code == 412, stale.text


@pytest.mark.asyncio
async def test_without_expected_updated_at_writes_as_before(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "exam-cas-legacy@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    assert (await client.patch(f"{EXAMS}/{exam['id']}", json={"title": "A"})).status_code == 200
    assert (await client.patch(f"{EXAMS}/{exam['id']}", json={"title": "B"})).status_code == 200


@pytest.mark.asyncio
async def test_resync_moves_updated_at(setup) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    fork = await _fork(b, exam["id"])
    read_at = (await b.get(f"{EXAMS}/{fork['id']}")).json()["updated_at"]
    await a.patch(f"{EXERCISES}/{ex['id']}", json={"latex_body": "\\BE Teil A neu"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    (item,) = preview["exercises"]
    body = {"source_fingerprint": preview["source"]["fingerprint"], "take_exercise_ids": [item["source_exercise_id"]]}
    assert (await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)).status_code == 200
    stale = await b.patch(f"{EXAMS}/{fork['id']}", json={"exercise_links": [], "expected_updated_at": read_at})
    assert stale.status_code == 412, stale.text


@pytest.mark.asyncio
async def test_accepting_a_proposal_in_place_moves_updated_at(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    read_at = (await a.get(f"{EXAMS}/{exam['id']}")).json()["updated_at"]
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    # No header field: only the structure changes, so no exam column moves the stamp by itself.
    body = {"mode": "in_place", "fields": [], "part_ids": [p["id"] for p in detail["parts"]]}
    assert (await a.post(f"{PROPOSALS}/{sent['id']}/accept", json=body)).status_code == 200
    stale = await a.patch(f"{EXAMS}/{exam['id']}", json={"exercise_links": [], "expected_updated_at": read_at})
    assert stale.status_code == 412, stale.text
