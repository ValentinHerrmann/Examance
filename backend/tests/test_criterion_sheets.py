"""Criterion sheets: the account library, sharing, copy and resync (issue #387)."""
from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.teacher import Teacher

from .factors import sign_in, unique_email

pytestmark = pytest.mark.asyncio

URL = "/api/v1/criterion-sheets"


def _content(title: str = "Vollständigkeit", factor: float = 2) -> dict[str, Any]:
    return {
        "mode": "points",
        "levels": [0, 1, 2, 3],
        "grades": [
            {
                "id": "g1",
                "title": "1. Note",
                "sections": [
                    {
                        "id": "s1",
                        "title": "Anforderungsanalyse",
                        "teamMode": "common",
                        "rows": [
                            {
                                "id": "r1",
                                "kind": "criterion",
                                "title": title,
                                "levelTexts": ["Fehlt", "Große Lücken", "Kleine Lücken", "Vollständig"],
                                "factor": factor,
                            },
                            {"id": "r2", "kind": "criterion", "title": "Pünktlichkeit", "factor": -5},
                            {"id": "r3", "kind": "comment", "title": "Bemerkung", "scored": True},
                        ],
                    }
                ],
            }
        ],
    }


async def _create(client: AsyncClient, name: str = "Projekt", **kw: Any) -> dict[str, Any]:
    resp = await client.post(URL, json={"name": name, "content": _content(**kw)})
    assert resp.status_code == 201, resp.text
    body: dict[str, Any] = resp.json()
    return body


async def test_crud_keeps_camel_case_content_and_refuses_foreign_rows(
    client_factory, db: AsyncSession
) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("sheet-a"))
    await sign_in(bob, db, unique_email("sheet-b"))
    sheet = await _create(alice)
    row = sheet["content"]["grades"][0]["sections"][0]["rows"][0]
    assert row["levelTexts"][3] == "Vollständig"
    assert sheet["content"]["grades"][0]["sections"][0]["teamMode"] == "common"
    patched = await alice.patch(f"{URL}/{sheet['id']}", json={"name": "Projekt 2"})
    assert patched.json()["name"] == "Projekt 2"
    assert [s["id"] for s in (await alice.get(URL)).json()] == [sheet["id"]]
    assert (await bob.get(f"{URL}/{sheet['id']}")).status_code == 404
    assert (await bob.patch(f"{URL}/{sheet['id']}", json={"name": "x"})).status_code == 404
    assert (await bob.delete(f"{URL}/{sheet['id']}")).status_code == 404
    # Unshared sheets are not visible to others.
    assert sheet["id"] not in [s["id"] for s in (await bob.get(f"{URL}/shared")).json()]


async def test_content_with_duplicate_ids_or_falling_levels_is_refused(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("sheet-invalid"))
    content = _content()
    content["grades"][0]["sections"][0]["rows"][1]["id"] = "r1"
    assert (await client.post(URL, json={"name": "x", "content": content})).status_code == 422
    content = _content()
    content["levels"] = [0, 2, 1]
    assert (await client.post(URL, json={"name": "x", "content": content})).status_code == 422


async def test_grades_sheet_edit_with_a_zero_weight_is_refused(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Row weights must be > 0 on an edit (#467); a create still takes an old sheet, so a backup restores."""
    await sign_in(client, db, unique_email("sheet-weight"))
    content = _content()
    content["mode"] = "grades"
    content["grades"][0]["sections"][0]["rows"][0]["weight"] = 0
    old = await client.post(URL, json={"name": "x", "content": content})
    assert old.status_code == 201
    assert (await client.get(f"{URL}/{old.json()['id']}")).status_code == 200
    for weight in (0, -1):
        content["grades"][0]["sections"][0]["rows"][0]["weight"] = weight
        assert (await client.patch(f"{URL}/{old.json()['id']}", json={"content": content})).status_code == 422
    content["grades"][0]["sections"][0]["rows"][0]["weight"] = 0.5
    assert (await client.patch(f"{URL}/{old.json()['id']}", json={"content": content})).status_code == 200


async def test_patch_with_a_stale_expected_updated_at_is_refused(
    client: AsyncClient, db: AsyncSession
) -> None:
    """The connector's read-modify-write never overwrites a sheet changed meanwhile (#440)."""
    await sign_in(client, db, unique_email("sheet-stale"))
    sheet = await _create(client)
    url = f"{URL}/{sheet['id']}"
    stale = await client.patch(url, json={"name": "B", "expected_updated_at": "2000-01-01T00:00:00Z"})
    assert stale.status_code == 412, stale.text
    assert stale.headers.get("code") == "ERR_SEALED_ROW_STALE"
    ok = await client.patch(url, json={"name": "B", "expected_updated_at": sheet["updated_at"]})
    assert ok.status_code == 200, ok.text
    assert ok.json()["name"] == "B"


async def test_delete_goes_to_the_trash_and_restores(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("sheet-trash"))
    sheet = await _create(client)
    group = str(uuid.uuid4())
    resp = await client.delete(f"{URL}/{sheet['id']}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    assert (await client.get(URL)).json() == []
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    back = (await client.get(URL)).json()
    assert [s["id"] for s in back] == [sheet["id"]]
    assert back[0]["content"] == sheet["content"]


async def test_share_copy_and_resync(client_factory, db: AsyncSession) -> None:
    owner, other = await client_factory(2)
    await sign_in(owner, db, unique_email("sheet-owner"))
    await sign_in(other, db, unique_email("sheet-other"))
    sheet = await _create(owner)
    shared = await owner.put(f"{URL}/{sheet['id']}/sharing", json={"shared": True})
    assert shared.json()["is_public"] is True
    assert sheet["id"] in [s["id"] for s in (await other.get(f"{URL}/shared")).json()]
    # A foreign sheet is read only through the shared list and copied, never edited.
    assert (await other.patch(f"{URL}/{sheet['id']}", json={"name": "x"})).status_code == 404
    copy = (await other.post(f"{URL}/{sheet['id']}/copy")).json()
    assert copy["copied_from_id"] == sheet["id"]
    # A fork may be shared again (issue #251); unchanged, it only counts under its original.
    forked = await other.put(f"{URL}/{copy['id']}/sharing", json={"shared": True})
    assert forked.status_code == 200, forked.text
    assert copy["id"] not in [s["id"] for s in (await owner.get(f"{URL}/shared")).json()]
    # The source changes: the copy sees an update and takes it.
    await owner.patch(f"{URL}/{sheet['id']}", json={"content": _content(title="Vollständig?")})
    listed = (await other.get(URL)).json()
    assert listed[0]["update_available"] is True
    synced = await other.post(f"{URL}/{copy['id']}/resync", json={})
    assert synced.status_code == 200, synced.text
    assert synced.json()["content"]["grades"][0]["sections"][0]["rows"][0]["title"] == "Vollständig?"
    assert (await other.get(URL)).json()[0]["update_available"] is False
    # A copy changed since its last sync needs force.
    await other.patch(f"{URL}/{copy['id']}", json={"content": _content(factor=3)})
    await owner.patch(f"{URL}/{sheet['id']}", json={"content": _content(factor=1)})
    conflict = await other.post(f"{URL}/{copy['id']}/resync", json={})
    assert conflict.status_code == 409
    forced = await other.post(f"{URL}/{copy['id']}/resync", json={"force": True})
    assert forced.json()["content"]["grades"][0]["sections"][0]["rows"][0]["factor"] == 1


async def test_resync_takes_only_the_previewed_source(client_factory, db: AsyncSession) -> None:
    """Owner decision on #477: a source edited after the preview is refused, so the teacher previews again."""
    owner, other = await client_factory(2)
    await sign_in(owner, db, unique_email("sheet-preview-owner"))
    await sign_in(other, db, unique_email("sheet-preview-other"))
    sheet = await _create(owner)
    await owner.put(f"{URL}/{sheet['id']}/sharing", json={"shared": True})
    copy = (await other.post(f"{URL}/{sheet['id']}/copy")).json()
    await owner.patch(f"{URL}/{sheet['id']}", json={"content": _content(title="Neu")})
    preview = await other.get(f"{URL}/{copy['id']}/resync-preview")
    assert preview.status_code == 200, preview.text
    seen = preview.json()
    assert seen["locally_modified"] is False
    assert seen["source_content"]["grades"][0]["sections"][0]["rows"][0]["title"] == "Neu"
    # The source changes after the preview: refused, nothing taken.
    await owner.patch(f"{URL}/{sheet['id']}", json={"content": _content(title="Später")})
    stale = await other.post(f"{URL}/{copy['id']}/resync", json={"source_fingerprint": seen["source_fingerprint"]})
    assert stale.status_code == 409
    assert stale.headers.get("code") == "ERR_CRITERION_SHEET_SOURCE_CHANGED"
    assert (await other.get(URL)).json()[0]["content"]["grades"][0]["sections"][0]["rows"][0]["title"] == "Vollständigkeit"
    # The fresh preview's fingerprint is taken.
    again = (await other.get(f"{URL}/{copy['id']}/resync-preview")).json()
    taken = await other.post(f"{URL}/{copy['id']}/resync", json={"source_fingerprint": again["source_fingerprint"]})
    assert taken.status_code == 200, taken.text
    assert taken.json()["content"]["grades"][0]["sections"][0]["rows"][0]["title"] == "Später"
    # A local edit shows in the preview; the source check comes before the force check.
    await other.patch(f"{URL}/{copy['id']}", json={"content": _content(factor=3)})
    assert (await other.get(f"{URL}/{copy['id']}/resync-preview")).json()["locally_modified"] is True
    stale = await other.post(f"{URL}/{copy['id']}/resync", json={"source_fingerprint": seen["source_fingerprint"], "force": True})
    assert stale.headers.get("code") == "ERR_CRITERION_SHEET_SOURCE_CHANGED"


async def test_sharing_needs_the_switch_on_both_sides(client_factory, db: AsyncSession) -> None:
    owner_client, other_client = await client_factory(2)
    owner = await sign_in(owner_client, db, unique_email("sheet-gate-owner"))
    other = await sign_in(other_client, db, unique_email("sheet-gate-other"))
    sheet = await _create(owner_client)
    await owner_client.put(f"{URL}/{sheet['id']}/sharing", json={"shared": True})
    await db.execute(update(Teacher).where(Teacher.id == owner.id).values(allow_exercise_sharing=False))
    await db.commit()
    assert sheet["id"] not in [s["id"] for s in (await other_client.get(f"{URL}/shared")).json()]
    assert (await other_client.post(f"{URL}/{sheet['id']}/copy")).status_code == 404
    await db.execute(update(Teacher).where(Teacher.id == other.id).values(allow_exercise_sharing=False))
    await db.commit()
    assert (await other_client.get(f"{URL}/shared")).status_code == 403


def _without_none(value: Any) -> Any:
    """The export carries the stored content, which leaves out the None defaults the API response fills in."""
    if isinstance(value, dict):
        return {k: _without_none(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_without_none(v) for v in value]
    return value


async def test_account_export_carries_own_criterion_sheets(client_factory, db: AsyncSession) -> None:
    """Regression: the GDPR account export lists the account's own sheets with their content, never another account's."""
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("sheet-export-a"))
    await sign_in(bob, db, unique_email("sheet-export-b"))
    sheet = await _create(alice, "Referat")
    await _create(bob, "Fremd")
    exported = (await alice.get("/api/v1/user/me/export")).json()["criterion_sheets"]
    assert [s["id"] for s in exported] == [sheet["id"]]
    assert exported[0]["name"] == "Referat"
    assert exported[0]["content"] == _without_none(sheet["content"])
    assert exported[0]["is_public"] is False
