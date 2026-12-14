"""Exam versions: A/B groups and retakes inside one exam (issues #339, #348)."""
from __future__ import annotations

import base64
import secrets
import uuid
from datetime import date, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.scan_submission import ScanSubmission

from .factors import sign_in

EXAMS = "/api/v1/exams"
EXERCISES = "/api/v1/exercises"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


def _version(label: str, kind: str = "group", order: int = 0, **extra: Any) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "label": label, "kind": kind, "order_index": order, **extra}


async def _exercise(client: AsyncClient, name: str) -> str:
    resp = await client.post(EXERCISES, json={"name": name, "latex_body": "\\BE"})
    assert resp.status_code == 201, resp.text
    return str(resp.json()["id"])


@pytest.mark.asyncio
async def test_new_exam_gets_version_a(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "versions-default@example.com")
    ex = await _exercise(client, "Eins")
    resp = await client.post(
        EXAMS, json={"title": "SA", "retention_until": RETENTION, "page_breaks": [ex],
                     "exercise_links": [{"exercise_id": ex, "order_index": 1}]},
    )
    assert resp.status_code == 201, resp.text
    exam = resp.json()
    (version,) = exam["versions"]
    assert (version["label"], version["kind"], version["page_breaks"]) == ("A", "group", [ex])
    assert exam["exercises"][0]["version_id"] == version["id"]
    assert exam["page_codes"] is False


@pytest.mark.asyncio
async def test_one_exercise_in_two_versions_and_page_codes_forced(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "versions-two@example.com")
    ex, alt = await _exercise(client, "Eins"), await _exercise(client, "Zwei")
    a, b = _version("A"), _version("B", order=1)
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    resp = await client.patch(
        f"{EXAMS}/{exam['id']}",
        json={
            "versions": [a, b],
            "exercise_links": [
                {"exercise_id": ex, "version_id": a["id"], "order_index": 1},
                {"exercise_id": ex, "version_id": b["id"], "order_index": 1},
                {"exercise_id": alt, "version_id": b["id"], "order_index": 2},
            ],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert [v["label"] for v in body["versions"]] == ["A", "B"]
    assert sorted((e["version_id"], e["id"]) for e in body["exercises"]) == sorted(
        [(a["id"], ex), (b["id"], ex), (b["id"], alt)]
    )
    assert body["page_codes"] is True


@pytest.mark.asyncio
async def test_version_rules_are_enforced(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "versions-rules@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}"
    assert (await client.patch(url, json={"versions": []})).status_code == 422
    five = [_version(label, order=i) for i, label in enumerate("ABCD")] + [_version("A")]
    assert (await client.patch(url, json={"versions": five})).status_code == 422
    assert (await client.patch(url, json={"versions": [_version("N", kind="group")]})).status_code == 422
    unknown = {"exercise_id": await _exercise(client, "X"), "version_id": str(uuid.uuid4())}
    keep = exam["versions"]
    resp = await client.patch(url, json={"versions": keep, "exercise_links": [unknown]})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_version_with_results_cannot_be_dropped(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "versions-results@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}"
    a = exam["versions"][0]
    retake = _version("N", kind="retake", order=1, datum="12.03.2027")
    assert (await client.patch(url, json={"versions": [a, retake]})).status_code == 200
    # Unique per run: the test database keeps committed rows, and other tests look a fixed pseudonym up with scalar_one().
    pseudonym = secrets.token_hex(32)
    student = await client.post(
        f"{url}/students",
        json={
            "pseudonym_hmac": pseudonym,
            "pii_ciphertext_b64": base64.b64encode(b"pii").decode(),
            "iv_b64": base64.b64encode(b"123456789012").decode(),
            "encryption_salt_b64": base64.b64encode(b"1234567890123456").decode(),
        },
    )
    assert student.status_code == 201, student.text
    sub = await client.post(
        f"{url}/submissions",
        json={"pseudonym_hmac": pseudonym, "version_id": retake["id"],
              "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
              "scan_iv_b64": base64.b64encode(b"123456789012").decode()},
    )
    assert sub.status_code == 201, sub.text
    assert sub.json()["version_id"] == retake["id"]
    resp = await client.patch(url, json={"versions": [a]})
    assert resp.status_code == 409
    assert resp.headers.get("code") == "ERR_VERSION_HAS_RESULTS"
    foreign = await client.post(
        f"{url}/submissions",
        json={"pseudonym_hmac": pseudonym, "version_id": str(uuid.uuid4())},
    )
    assert foreign.status_code == 422


async def _submit(client: AsyncClient, url: str, version_id: str) -> str:
    """One student with one submission in *version_id*; returns the submission id."""
    pseudonym = secrets.token_hex(32)
    student = await client.post(
        f"{url}/students",
        json={
            "pseudonym_hmac": pseudonym,
            "pii_ciphertext_b64": base64.b64encode(b"pii").decode(),
            "iv_b64": base64.b64encode(b"123456789012").decode(),
            "encryption_salt_b64": base64.b64encode(b"1234567890123456").decode(),
        },
    )
    assert student.status_code == 201, student.text
    sub = await client.post(
        f"{url}/submissions",
        json={"pseudonym_hmac": pseudonym, "version_id": version_id,
              "scan_ciphertext_b64": base64.b64encode(b"scan").decode(),
              "scan_iv_b64": base64.b64encode(b"123456789012").decode()},
    )
    assert sub.status_code == 201, sub.text
    return str(sub.json()["id"])


@pytest.mark.asyncio
async def test_swapping_two_labels_saves(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, f"versions-swap-{uuid.uuid4().hex[:8]}@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}"
    a, b = exam["versions"][0], _version("B", order=1)
    assert (await client.patch(url, json={"versions": [a, b]})).status_code == 200
    swapped = [{**a, "label": "B"}, {**b, "label": "A"}]
    resp = await client.patch(url, json={"versions": swapped})
    assert resp.status_code == 200, resp.text
    labels = {v["id"]: v["label"] for v in resp.json()["versions"]}
    assert labels == {a["id"]: "B", b["id"]: "A"}


@pytest.mark.asyncio
async def test_a_trashed_submission_keeps_its_version(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, f"versions-trash-{uuid.uuid4().hex[:8]}@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}"
    a, b = exam["versions"][0], _version("B", order=1)
    assert (await client.patch(url, json={"versions": [a, b]})).status_code == 200
    sub_id = await _submit(client, url, b["id"])
    assert (await client.delete(f"{url}/submissions/{sub_id}")).status_code == 204
    resp = await client.patch(url, json={"versions": [a]})
    assert resp.status_code == 409
    assert resp.headers.get("code") == "ERR_VERSION_HAS_RESULTS"


@pytest.mark.asyncio
async def test_a_paper_without_version_keeps_the_first(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, f"versions-null-{uuid.uuid4().hex[:8]}@example.com")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    url = f"{EXAMS}/{exam['id']}"
    a, b = exam["versions"][0], _version("B", order=1)
    assert (await client.patch(url, json={"versions": [a, b]})).status_code == 200
    sub_id = await _submit(client, url, a["id"])
    await db.execute(update(ScanSubmission).where(ScanSubmission.id == uuid.UUID(sub_id)).values(version_id=None))
    await db.commit()
    resp = await client.patch(url, json={"versions": [b]})
    assert resp.status_code == 409
    assert resp.headers.get("code") == "ERR_VERSION_HAS_RESULTS"
