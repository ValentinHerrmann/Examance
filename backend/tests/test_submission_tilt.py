"""The tilted-page count on a submission (docs/dev/omr.md "Tilted pages"): set, kept when absent, cleared by an explicit null."""
from __future__ import annotations

import base64
import secrets
from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.submission import MAX_TILTED_PAGES

from .factors import sign_in

EXAMS = "/api/v1/exams"
RETENTION = (date.today() + timedelta(days=365)).isoformat()


@pytest.mark.asyncio
async def test_tilted_pages_set_kept_and_cleared(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "tilted-pages@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}/submissions"
    pseudonym = secrets.token_hex(32)
    scan = {
        "pseudonym_hmac": pseudonym,
        "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
        "scan_iv_b64": base64.b64encode(b"123456789012").decode(),
    }
    created = await client.post(url, json={**scan, "tilted_pages": 2})
    assert created.status_code == 201, created.text
    sub_id = created.json()["id"]
    assert created.json()["tilted_pages"] == 2

    # A save that does not name the count (a grading save) keeps it.
    kept = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "total_score": 3})
    assert kept.status_code == 201, kept.text
    assert (await client.get(f"{url}/{sub_id}")).json()["tilted_pages"] == 2
    listed = (await client.get(url)).json()
    assert [s["tilted_pages"] for s in listed if s["id"] == sub_id] == [2]

    reviewed = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "tilted_pages": 0})
    assert reviewed.json()["tilted_pages"] == 0

    cleared = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "tilted_pages": None})
    assert cleared.status_code == 201, cleared.text
    assert (await client.get(f"{url}/{sub_id}")).json()["tilted_pages"] is None

    negative = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "tilted_pages": -1})
    assert negative.status_code == 422

    # Regression: the count is bounded, so a client cannot store an absurd (or int-overflowing) value.
    huge = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "tilted_pages": MAX_TILTED_PAGES + 1})
    assert huge.status_code == 422
    at_limit = await client.post(url, json={"id": sub_id, "pseudonym_hmac": pseudonym, "tilted_pages": MAX_TILTED_PAGES})
    assert at_limit.status_code == 201, at_limit.text
