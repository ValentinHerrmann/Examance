"""Compare-and-set on PATCH /exams/{id} (#465): a writer that read the exam earlier never overwrites a newer change."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .factors import sign_in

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
