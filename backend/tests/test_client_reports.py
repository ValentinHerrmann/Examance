"""Anonymous error reports from the student pages: accepted only in their narrow shape, logged without the client's address, never stored."""
from __future__ import annotations

import logging

import pytest
from httpx import AsyncClient

URL = "/api/v1/client-reports"
REPORT = {
    "page": "result",
    "stage": "open",
    "error": "ApiError: 0 ERR_NETWORK",
    "status": None,
    "browser": "Safari 16 iOS 16",
    "version": "0.10.4",
}


@pytest.mark.asyncio
async def test_a_report_is_logged_on_one_line(client: AsyncClient, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING, logger="app.routers.client_reports"):
        resp = await client.post(URL, json={**REPORT, "error": "TypeError: x\nforged line"})
    assert resp.status_code == 204
    lines = [r.getMessage() for r in caplog.records if r.name == "app.routers.client_reports"]
    assert len(lines) == 1
    assert "page=result stage=open" in lines[0]
    assert "\n" not in lines[0]
    assert "127.0.0.1" not in lines[0]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change",
    [
        {"page": "exams"},
        {"stage": "anything"},
        {"error": "x" * 161},
        {"browser": "x" * 81},
        {"status": 900},
        {"url": "https://examance.de/result#id.token"},
    ],
)
async def test_anything_outside_the_shape_is_refused(client: AsyncClient, change: dict[str, object]) -> None:
    assert (await client.post(URL, json={**REPORT, **change})).status_code == 422
