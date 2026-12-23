"""Gradebook: grade items and grade entries (issue #375)."""
from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .factors import sign_in, unique_email
from .test_courses import SEALED, _course, _student

pytestmark = pytest.mark.asyncio


async def _item(client: AsyncClient, course_id: str) -> str:
    item_id = str(uuid.uuid4())
    resp = await client.put(
        f"/api/v1/gradebook/items/{item_id}", json={**SEALED, "course_id": course_id}
    )
    assert resp.status_code == 200, resp.text
    return item_id


async def test_item_and_entry_upserts_are_idempotent(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("grades-upsert"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    entry_id = str(uuid.uuid4())
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    for _ in range(2):
        resp = await client.put(f"/api/v1/gradebook/entries/{entry_id}", json=body)
        assert resp.status_code == 200, resp.text
    entries = (await client.get(f"/api/v1/gradebook/entries?course_id={course_id}")).json()
    assert [e["id"] for e in entries] == [entry_id]
    # One grade per item and student: a second entry id for the same pair is refused.
    dup = await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)
    assert dup.status_code == 409
    other = await _course(client, "10b")
    assert (await client.get(f"/api/v1/gradebook/items?course_id={other}")).json() == []
    # An item never moves to another course.
    moved = await client.put(
        f"/api/v1/gradebook/items/{item_id}", json={**SEALED, "course_id": other}
    )
    assert moved.status_code == 404


async def test_gradebook_rows_of_another_account_are_refused(
    client_factory, db: AsyncSession
) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("grades-a"))
    await sign_in(bob, db, unique_email("grades-b"))
    course_id = await _course(alice)
    student_id = await _student(alice)
    item_id = await _item(alice, course_id)
    foreign_item = await bob.put(
        f"/api/v1/gradebook/items/{item_id}", json={**SEALED, "course_id": course_id}
    )
    assert foreign_item.status_code == 404
    entry = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await bob.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=entry)).status_code == 404
    assert (await bob.get("/api/v1/gradebook/items")).json() == []


async def test_item_delete_goes_to_trash_with_its_grades(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("grades-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(
        f"/api/v1/gradebook/items/{item_id}", headers={"X-Trash-Group": group}
    )
    assert resp.status_code == 204
    assert (await client.get("/api/v1/gradebook/entries")).json() == []
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert len((await client.get("/api/v1/gradebook/entries")).json()) == 1


async def test_course_delete_takes_the_gradebook_and_restores_it(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("grades-course-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [i["id"] for i in (await client.get("/api/v1/gradebook/items")).json()] == [item_id]
    assert len((await client.get("/api/v1/gradebook/entries")).json()) == 1


async def test_purge_server_student_data_erases_the_gradebook(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("grades-purge"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    resp = await client.post("/api/v1/user/purge-server-student-data")
    assert resp.status_code == 200, resp.text
    assert (await client.get("/api/v1/gradebook/items")).json() == []
    assert (await client.get("/api/v1/gradebook/entries")).json() == []


async def test_erasing_a_student_strips_their_grades_from_trashed_items(
    client: AsyncClient, db: AsyncSession
) -> None:
    # Regression: a trashed grade item kept an erased student's sealed grade until it expired.
    await sign_in(client, db, unique_email("grades-erase"))
    course_id = await _course(client)
    anna = await _student(client)
    ben = await _student(client)
    item_id = await _item(client, course_id)
    for sid in (anna, ben):
        body = {**SEALED, "item_id": item_id, "student_id": sid}
        assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(
        f"/api/v1/gradebook/items/{item_id}", headers={"X-Trash-Group": group}
    )
    assert resp.status_code == 204
    erased = await client.delete(f"/api/v1/roster/students/{anna}?permanent=true")
    assert erased.status_code == 204, erased.text
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [e["student_id"] for e in (await client.get("/api/v1/gradebook/entries")).json()] == [ben]


async def test_purge_server_student_data_empties_the_gradebook_trash(
    client: AsyncClient, db: AsyncSession
) -> None:
    # Regression: the purge left trashed grade items with their grades on the server.
    await sign_in(client, db, unique_email("grades-purge-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(
        f"/api/v1/gradebook/items/{item_id}", headers={"X-Trash-Group": group}
    )
    assert resp.status_code == 204
    ids = (await client.get("/api/v1/trash/results")).json()
    resp = await client.post("/api/v1/user/purge-server-student-data", json={"trash_entries": ids})
    assert resp.status_code == 200, resp.text
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 404


async def test_purge_server_student_data_keeps_a_trashed_course_as_its_title(
    client: AsyncClient, db: AsyncSession
) -> None:
    # Regression: the purge erased trashed courses for good, though course titles stay on the server.
    await sign_in(client, db, unique_email("grades-purge-course"))
    course_id = await _course(client)
    student_id = await _student(client)
    item_id = await _item(client, course_id)
    body = {**SEALED, "item_id": item_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/gradebook/entries/{uuid.uuid4()}", json=body)).status_code == 200
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    ids = (await client.get("/api/v1/trash/results")).json()
    resp = await client.post("/api/v1/user/purge-server-student-data", json={"trash_entries": ids})
    assert resp.status_code == 200, resp.text
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert course_id in [c["id"] for c in (await client.get("/api/v1/courses")).json()]
    assert (await client.get("/api/v1/gradebook/items")).json() == []
    assert (await client.get("/api/v1/gradebook/entries")).json() == []


async def test_a_racing_first_item_write_answers_409_not_500(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Issue #387: a grade and the item's settings may both create a new item; the loser's insert clash must not be a 500."""
    from unittest.mock import AsyncMock

    from sqlalchemy.exc import IntegrityError

    from app.services import sealed_rows

    await sign_in(client, db, unique_email("grades-race"))
    course_id = await _course(client)
    real = sealed_rows.flush_or_conflict

    async def clash(session: AsyncSession, detail: str, code: str) -> None:
        fail = AsyncMock(side_effect=IntegrityError("INSERT", {}, Exception("duplicate key")))
        monkeypatch.setattr(session, "flush", fail)
        await real(session, detail, code)

    monkeypatch.setattr(sealed_rows, "flush_or_conflict", clash)
    resp = await client.put(
        f"/api/v1/gradebook/items/{uuid.uuid4()}", json={**SEALED, "course_id": course_id}
    )
    assert resp.status_code == 409
    assert resp.headers.get("code") == "ERR_GRADE_ITEM_EXISTS"
