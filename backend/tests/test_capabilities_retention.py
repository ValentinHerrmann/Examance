"""The retention window reaches the client through /user/capabilities (#466)."""
from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from tests.test_api import _create_teacher_and_login


@pytest.mark.asyncio
async def test_capabilities_carry_the_retention_window(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "RETENTION_MIN_DAYS", 7)
    monkeypatch.setattr(settings, "RETENTION_MAX_DAYS", 730)
    await _create_teacher_and_login(client, db, "retentionwindow@example.com")
    resp = await client.get("/api/v1/user/capabilities")
    assert resp.status_code == 200
    assert resp.json()["retention_min_days"] == 7
    assert resp.json()["retention_max_days"] == 730
