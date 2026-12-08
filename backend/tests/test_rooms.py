"""Tests for the account's room layouts (seating plans)."""
from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.rooms import MAX_ROOMS

from .factors import sign_in, unique_email

pytestmark = pytest.mark.asyncio

URL = "/api/v1/user/rooms"


def _room(room_id: str = "r1", **extra: object) -> dict[str, object]:
    return {"id": room_id, "name": " Room 101 ", "cols": 3, "rows": 2, "front": "top", "cells": ["0,0", "2,1"], **extra}


async def test_crud(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("rooms-crud"))
    assert (await client.get(URL)).json() == {"rooms": []}
    put = await client.put(f"{URL}/r1", json=_room())
    assert put.status_code == 200
    assert put.json()["name"] == "Room 101"
    await client.put(f"{URL}/r2", json=_room("r2", name="Lab"))
    await client.put(f"{URL}/r1", json=_room(cells=[]))
    rooms = (await client.get(URL)).json()["rooms"]
    assert [(r["id"], r["cells"]) for r in rooms] == [("r1", []), ("r2", ["0,0", "2,1"])]
    assert (await client.delete(f"{URL}/r1")).status_code == 204
    assert (await client.delete(f"{URL}/r1")).status_code == 204
    assert [r["id"] for r in (await client.get(URL)).json()["rooms"]] == ["r2"]


@pytest.mark.parametrize(
    "room",
    [
        _room(cells=["3,0"]),
        _room(cells=["0,0", "0,0"]),
        _room(cells=["a,b"]),
        _room(cols=21),
        _room(name="x" * 61),
        _room(name="  "),
        _room(front="left"),
    ],
)
async def test_rejects_invalid(client: AsyncClient, db: AsyncSession, room: dict[str, object]) -> None:
    await sign_in(client, db, unique_email("rooms-bad"))
    assert (await client.put(f"{URL}/r1", json=room)).status_code == 422


async def test_id_mismatch(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("rooms-mismatch"))
    resp = await client.put(f"{URL}/other", json=_room())
    assert resp.status_code == 422
    assert resp.headers.get("code") == "ERR_ROOM_ID_MISMATCH"


async def test_limit(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("rooms-limit"))
    for i in range(MAX_ROOMS):
        assert (await client.put(f"{URL}/r{i}", json=_room(f"r{i}"))).status_code == 200
    resp = await client.put(f"{URL}/extra", json=_room("extra"))
    assert resp.status_code == 409
    assert resp.headers.get("code") == "ERR_ROOM_LIMIT"
    # Replacing an existing room still works at the cap.
    assert (await client.put(f"{URL}/r0", json=_room("r0", name="New"))).status_code == 200


async def test_admin_is_refused(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("rooms-admin"), role="admin")
    resp = await client.get(URL)
    assert resp.status_code == 403
    assert resp.headers.get("code") == "ERR_TEACHER_ROLE_REQUIRED"
