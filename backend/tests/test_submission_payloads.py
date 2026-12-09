"""Lean submission payloads (issue #414): annotation layers only on request, scans as raw bytes."""
from __future__ import annotations

import base64
import os
import secrets
from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .factors import sign_in

EXAMS = "/api/v1/exams"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


async def _exam_with_submission(client: AsyncClient, scan: bytes | None, layer: bytes | None) -> tuple[str, str, bytes]:
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    iv = os.urandom(12)
    body: dict[str, object] = {"pseudonym_hmac": secrets.token_hex(32)}
    if scan is not None:
        body |= {"scan_ciphertext_b64": _b64(scan), "scan_iv_b64": _b64(iv)}
    if layer is not None:
        body |= {"annotation_ciphertext_b64": _b64(layer), "annotation_iv_b64": _b64(os.urandom(12))}
    resp = await client.post(f"{EXAMS}/{exam['id']}/submissions", json=body)
    assert resp.status_code == 201, resp.text
    return str(exam["id"]), str(resp.json()["id"]), iv


@pytest.mark.asyncio
async def test_list_leaves_annotation_layers_out_unless_asked(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "payload-annotations@example.com")
    exam_id, sub_id, _ = await _exam_with_submission(client, b"scan", b"sealed-layer")
    url = f"{EXAMS}/{exam_id}/submissions"

    (lean,) = (await client.get(url)).json()
    assert lean["annotation_ciphertext_b64"] is None
    assert lean["has_annotations"] is True
    # The IV stays: it names the layer, so a client knows when its cached copy is stale.
    assert lean["annotation_iv_b64"]
    assert lean["scan_ciphertext_b64"] is None

    (full,) = (await client.get(url, params={"include_annotations": "true"})).json()
    assert base64.b64decode(full["annotation_ciphertext_b64"]) == b"sealed-layer"
    assert full["has_annotations"] is True

    one = (await client.get(f"{url}/{sub_id}", params={"include_scan": "false"})).json()
    assert one["scan_ciphertext_b64"] is None
    assert one["has_scan"] is True
    assert base64.b64decode(one["annotation_ciphertext_b64"]) == b"sealed-layer"
    # By default a single submission still carries its scan.
    assert base64.b64decode((await client.get(f"{url}/{sub_id}")).json()["scan_ciphertext_b64"]) == b"scan"


@pytest.mark.asyncio
async def test_list_without_layer_reports_none(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "payload-no-layer@example.com")
    exam_id, _, _ = await _exam_with_submission(client, b"scan", None)
    (row,) = (await client.get(f"{EXAMS}/{exam_id}/submissions")).json()
    assert row["has_annotations"] is False
    assert row["annotation_iv_b64"] is None


@pytest.mark.asyncio
async def test_scan_endpoint_returns_raw_bytes_and_iv(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "payload-scan@example.com")
    scan = os.urandom(4096)
    exam_id, sub_id, iv = await _exam_with_submission(client, scan, None)
    url = f"{EXAMS}/{exam_id}/submissions/{sub_id}/scan"

    resp = await client.get(url, headers={"Accept-Encoding": "gzip"})
    assert resp.status_code == 200, resp.text
    assert resp.content == scan
    assert base64.b64decode(resp.headers["x-scan-iv"]) == iv
    assert resp.headers["cache-control"] == "no-store"
    assert resp.headers["content-type"] == "application/vnd.examance.sealed"
    # Ciphertext does not compress; the middleware leaves it alone.
    assert "content-encoding" not in resp.headers

    no_scan_exam, no_scan_sub, _ = await _exam_with_submission(client, None, None)
    assert (await client.get(f"{EXAMS}/{no_scan_exam}/submissions/{no_scan_sub}/scan")).status_code == 404

    # Another teacher reaches neither the exam nor the scan.
    await sign_in(client, db, "payload-scan-other@example.com")
    assert (await client.get(url)).status_code == 404
