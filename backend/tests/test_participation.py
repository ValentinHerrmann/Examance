"""Participation notes (issue #389): sealed rows with compare-and-set, trash and erasure."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.participation import ParticipationNote

from .factors import sign_in, unique_email
from .test_courses import SEALED, _course, _student

pytestmark = pytest.mark.asyncio

NOTES = "/api/v1/participation/notes"


async def _note(client: AsyncClient, course_id: str, student_id: str, **extra: object) -> dict:
    note_id = str(uuid.uuid4())
    resp = await client.put(
        f"{NOTES}/{note_id}", json={**SEALED, "course_id": course_id, "student_id": student_id, **extra}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_upsert_is_idempotent_and_created_at_is_stable(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("part-upsert"))
    course_id = await _course(client)
    student_id = await _student(client)
    first = await _note(client, course_id, student_id)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    again = await client.put(f"{NOTES}/{first['id']}", json=body)
    assert again.status_code == 200, again.text
    # SQLite hands back naive datetimes on a re-read, so compare without the zone suffix.
    assert again.json()["created_at"].removesuffix("Z") == first["created_at"].removesuffix("Z")
    assert again.json()["updated_at"].removesuffix("Z") >= first["updated_at"].removesuffix("Z")
    listed = (await client.get(f"{NOTES}?course_id={course_id}&student_id={student_id}")).json()
    assert [n["id"] for n in listed] == [first["id"]]
    other = await _student(client)
    assert (await client.get(f"{NOTES}?student_id={other}")).json() == []


async def test_stale_expected_updated_at_answers_412(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("part-412"))
    course_id = await _course(client)
    student_id = await _student(client)
    first = await _note(client, course_id, student_id)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    fresh = await client.put(
        f"{NOTES}/{first['id']}", json={**body, "expected_updated_at": first["updated_at"]}
    )
    assert fresh.status_code == 200, fresh.text
    stale = await client.put(
        f"{NOTES}/{first['id']}", json={**body, "expected_updated_at": first["updated_at"]}
    )
    assert stale.status_code == 412
    assert stale.headers["code"] == "ERR_SEALED_ROW_STALE"
    # An edit of a note erased on another device must not resurrect it.
    assert (await client.delete(f"{NOTES}/{first['id']}?permanent=true")).status_code == 204
    gone = await client.put(
        f"{NOTES}/{first['id']}", json={**body, "expected_updated_at": first["updated_at"]}
    )
    assert gone.status_code == 412


async def test_a_racing_first_write_of_one_id_answers_412_not_500(
    client: AsyncClient, db: AsyncSession
) -> None:
    from fastapi import HTTPException

    from app.services.sealed_rows import flush_or_stale

    await sign_in(client, db, unique_email("part-race"))
    course_id = await _course(client)
    student_id = await _student(client)
    first = await _note(client, course_id, student_id)
    stored = await db.get(ParticipationNote, uuid.UUID(first["id"]))
    assert stored is not None
    # The loser of two concurrent first writes inserts the id the winner already flushed.
    db.expunge(stored)
    db.add(
        ParticipationNote(
            id=stored.id,
            teacher_id=stored.teacher_id,
            course_id=stored.course_id,
            student_id=stored.student_id,
            payload_ciphertext=b"x",
            payload_iv=b"0" * 12,
            key_id=b"0" * 16,
        )
    )
    with pytest.raises(HTTPException) as caught:
        await flush_or_stale(db)
    assert caught.value.status_code == 412


async def test_a_note_never_changes_course_or_student(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("part-move"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    other_course = await _course(client, "10b")
    other_student = await _student(client)
    for keys in (
        {"course_id": other_course, "student_id": student_id},
        {"course_id": course_id, "student_id": other_student},
    ):
        resp = await client.put(f"{NOTES}/{note['id']}", json={**SEALED, **keys})
        assert resp.status_code == 404


async def test_notes_of_another_account_are_refused(client_factory, db: AsyncSession) -> None:
    alice, bob = await client_factory(2)
    await sign_in(alice, db, unique_email("part-a"))
    await sign_in(bob, db, unique_email("part-b"))
    course_id = await _course(alice)
    student_id = await _student(alice)
    note = await _note(alice, course_id, student_id)
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await bob.put(f"{NOTES}/{note['id']}", json=body)).status_code == 404
    assert (await bob.put(f"{NOTES}/{uuid.uuid4()}", json=body)).status_code == 404
    assert (await bob.get(NOTES)).json() == []
    assert (await bob.delete(f"{NOTES}/{note['id']}?permanent=true")).status_code == 404
    assert len((await alice.get(NOTES)).json()) == 1


async def test_the_server_results_gate_refuses_writes(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("part-gate"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    teacher.allow_server_results = False
    teacher.storage_mode = "hybrid"
    await db.commit()
    body = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"{NOTES}/{note['id']}", json=body)).status_code == 403
    # Reads and deletes stay open so a move or an erasure can still run.
    assert len((await client.get(NOTES)).json()) == 1
    assert (await client.delete(f"{NOTES}/{note['id']}?permanent=true")).status_code == 204


async def test_delete_is_permanent_only_and_leaves_no_trash(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("part-delete"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    group = str(uuid.uuid4())
    refused = await client.delete(f"{NOTES}/{note['id']}", headers={"X-Trash-Group": group})
    assert refused.status_code == 422
    assert refused.headers["code"] == "ERR_PERMANENT_REQUIRED"
    assert len((await client.get(NOTES)).json()) == 1
    erased = await client.delete(
        f"{NOTES}/{note['id']}?permanent=true", headers={"X-Trash-Group": group}
    )
    assert erased.status_code == 204
    assert (await client.get(NOTES)).json() == []
    assert (await client.post(f"/api/v1/trash/{group}/restore")).status_code == 404


async def test_course_delete_takes_the_notes_and_restores_them(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("part-course-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [n["id"] for n in (await client.get(NOTES)).json()] == [note["id"]]


async def test_student_delete_takes_the_notes_and_restores_them(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("part-student-trash"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    group = str(uuid.uuid4())
    resp = await client.delete(f"/api/v1/roster/students/{student_id}", headers={"X-Trash-Group": group})
    assert resp.status_code == 204, resp.text
    assert (await client.get(NOTES)).json() == []
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [n["id"] for n in (await client.get(NOTES)).json()] == [note["id"]]


async def test_purge_server_student_data_erases_notes_and_their_trash(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, unique_email("part-purge"))
    course_id = await _course(client)
    student_id = await _student(client)
    await _note(client, course_id, student_id)
    trashed = await _course(client, "10c")
    kept = await _note(client, trashed, student_id)
    group = str(uuid.uuid4())
    assert (
        await client.delete(f"/api/v1/courses/{trashed}", headers={"X-Trash-Group": group})
    ).status_code == 204
    assert kept["id"]
    assert (await client.post("/api/v1/user/purge-server-student-data")).status_code == 200
    assert (await client.get(NOTES)).json() == []
    # The trashed course stays restorable as its title, without the notes.
    assert (await client.post(f"/api/v1/trash/{group}/restore")).status_code == 200
    assert (await client.get(NOTES)).json() == []


async def test_erasing_a_student_strips_their_notes_from_trashed_courses(
    client: AsyncClient, db: AsyncSession
) -> None:
    # Regression guard: a trashed course must not keep an erased student's sealed notes.
    await sign_in(client, db, unique_email("part-erase"))
    course_id = await _course(client)
    anna = await _student(client)
    ben = await _student(client)
    await _note(client, course_id, anna)
    keep = await _note(client, course_id, ben)
    group = str(uuid.uuid4())
    assert (
        await client.delete(f"/api/v1/courses/{course_id}", headers={"X-Trash-Group": group})
    ).status_code == 204
    erased = await client.delete(f"/api/v1/roster/students/{anna}?permanent=true")
    assert erased.status_code == 204, erased.text
    restored = await client.post(f"/api/v1/trash/{group}/restore")
    assert restored.status_code == 200, restored.text
    assert [n["id"] for n in (await client.get(NOTES)).json()] == [keep["id"]]


async def test_only_a_fresh_note_can_be_erased(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, unique_email("part-fresh"))
    course_id = await _course(client)
    student_id = await _student(client)
    note = await _note(client, course_id, student_id)
    row = await db.get(ParticipationNote, uuid.UUID(note["id"]))
    assert row is not None
    # The server's receipt time decides, never the client's clock.
    row.created_at = datetime.now(UTC) - timedelta(minutes=106)
    await db.commit()
    refused = await client.delete(f"{NOTES}/{note['id']}?permanent=true")
    assert refused.status_code == 422
    assert refused.headers["code"] == "ERR_NOTE_NOT_FRESH"
    assert len((await client.get(NOTES)).json()) == 1
