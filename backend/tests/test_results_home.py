"""Where an account's results live (docs/dev/storage_modes.md): a hybrid account's server copy takes results only while the browser moves them or takes a person out; everything else of the account keeps working."""
from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app
from app.models.teacher import Teacher
from app.services.capabilities import RESULTS_WRITE_HEADER, require_server_results_writable

from .factors import sign_in, unique_email
from .test_courses import SEALED, _course, _student
from .test_exam_statistics import _body as stats_body
from .test_exercise_scores import IV_B64, _exam_with_submission
from .test_registration import _student_payload
from .test_trash import _groups, _score

MOVE = {RESULTS_WRITE_HEADER: "move"}
ERASURE = {RESULTS_WRITE_HEADER: "erasure"}
IN_BROWSER = "ERR_RESULTS_IN_BROWSER"

# Every route the gate guards as a dependency; `/courses` checks only its sealed details, see below.
GATED = {
    ("POST", "/api/v1/exams/{exam_id}/students"),
    ("POST", "/api/v1/exams/{exam_id}/submissions"),
    ("PATCH", "/api/v1/exams/{exam_id}/submissions/{sub_id}/score"),
    ("PUT", "/api/v1/exams/{exam_id}/submissions/{sub_id}/annotations"),
    ("PUT", "/api/v1/exams/{exam_id}/submissions/{submission_id}/scores"),
    ("PUT", "/api/v1/exams/{exam_id}/submissions/{submission_id}/grading-review"),
    ("POST", "/api/v1/exams/{exam_id}/pseudonyms/rekey"),
    ("PUT", "/api/v1/roster/students/{student_id}"),
    ("PUT", "/api/v1/roster/enrolments/{enrolment_id}"),
    ("PUT", "/api/v1/gradebook/items/{item_id}"),
    ("PUT", "/api/v1/gradebook/entries/{entry_id}"),
    ("PUT", "/api/v1/participation/notes/{note_id}"),
}


def _gated_routes() -> set[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for ctx in iter_route_contexts(create_app().routes):
        route = ctx.original_route
        if isinstance(route, APIRoute) and ctx.path_format:
            calls = {d.call for d in route.dependant.dependencies}
            if require_server_results_writable in calls:
                found |= {(method, ctx.path_format) for method in ctx.methods or ()}
    return found


async def _set_mode(db: AsyncSession, teacher: Teacher, mode: str | None, **switches: bool) -> None:
    teacher.storage_mode = mode
    for name, value in switches.items():
        setattr(teacher, name, value)
    await db.commit()


def test_the_list_of_result_routes_is_complete() -> None:
    assert _gated_routes() == GATED


@pytest.mark.asyncio
async def test_hybrid_results_are_kept_out_except_during_a_move(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, unique_email("home-gate"))
    await _set_mode(db, teacher, "hybrid")
    for method, path in sorted(GATED):
        url = path
        for part in ("exam_id", "sub_id", "submission_id", "student_id", "enrolment_id", "item_id", "entry_id", "note_id"):
            url = url.replace("{" + part + "}", str(uuid.uuid4()))
        refused = await client.request(method, url, json={})
        # A 5xx, so every version of the web app keeps a queued write instead of dropping it.
        assert (refused.status_code, refused.headers.get("code")) == (503, IN_BROWSER), path
        for headers in (MOVE, ERASURE):
            passed = await client.request(method, url, json={}, headers=headers)
            assert passed.headers.get("code") != IN_BROWSER, path
            assert passed.status_code < 500, path
    unknown = await client.put(f"/api/v1/roster/students/{uuid.uuid4()}", json=SEALED, headers={RESULTS_WRITE_HEADER: "x"})
    assert unknown.status_code == 503


async def _teacher(db: AsyncSession, email: str) -> Teacher:
    return (await db.execute(select(Teacher).where(Teacher.email == email))).scalar_one()


async def _write_all(client: AsyncClient, exam_id: str, exercise_id: str, headers: dict[str, str]) -> None:
    """Every write of a move to the server, twice: an interrupted move simply runs again."""
    exam, pseudonym = f"/api/v1/exams/{exam_id}", uuid.uuid4().hex * 2
    sub_id, student_id, item_id = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    course_id = await _course(client)
    owned = {**SEALED, "course_id": course_id}
    row = {"payload_ciphertext_b64": SEALED["payload_ciphertext_b64"], "payload_iv_b64": IV_B64}
    writes: list[tuple[str, str, dict[str, Any]]] = [
        ("PATCH", f"/api/v1/courses/{course_id}", {"details": SEALED}),
        ("PUT", f"/api/v1/roster/students/{student_id}", SEALED),
        ("PUT", f"/api/v1/roster/enrolments/{uuid.uuid4()}", {**owned, "student_id": student_id}),
        ("PUT", f"/api/v1/gradebook/items/{item_id}", owned),
        ("PUT", f"/api/v1/gradebook/entries/{uuid.uuid4()}", {**SEALED, "item_id": item_id, "student_id": student_id}),
        ("PUT", f"/api/v1/participation/notes/{uuid.uuid4()}", {**owned, "student_id": student_id}),
        ("POST", f"{exam}/pseudonyms/rekey", {"from_version": 1, "to_version": 2, "pairs": [{"old": "a" * 64, "new": uuid.uuid4().hex * 2}]}),
        ("POST", f"{exam}/students", {**_student_payload(), "pseudonym_hmac": pseudonym, "pseudonym_version": 2}),
        ("POST", f"{exam}/submissions", {"id": sub_id, "pseudonym_hmac": pseudonym, "pseudonym_version": 2, "total_score": -1.5}),
        ("PUT", f"{exam}/submissions/{sub_id}/scores", {"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]}),
        ("PUT", f"{exam}/submissions/{sub_id}/grading-review", row),
    ]
    for _ in range(2):
        for method, url, body in writes:
            resp = await client.request(method, url, json=body, headers=headers)
            assert resp.status_code in (200, 201), f"{method} {url}: {resp.text}"


@pytest.mark.parametrize(("mode", "headers"), [("hybrid", MOVE), (None, {}), (None, MOVE), ("all-server", {}), ("all-server", MOVE)])
@pytest.mark.asyncio
async def test_a_move_stores_every_kind_before_the_mode_changes(
    client: AsyncClient, db: AsyncSession, mode: str | None, headers: dict[str, str]
) -> None:
    email = unique_email("home-move")
    exam_id, exercise_id, _ = await _exam_with_submission(client, db, email)
    await _set_mode(db, await _teacher(db, email), mode)
    await _write_all(client, exam_id, exercise_id, headers)
    changed = await client.put("/api/v1/user/storage-mode", json={"mode": "all-server", "expected": mode})
    assert changed.status_code == 200, changed.text


@pytest.mark.asyncio
async def test_moving_to_the_browser_takes_writes_until_the_mode_changes(client: AsyncClient, db: AsyncSession) -> None:
    """A revoked account keeps writing too until its results are out; afterwards the switch refuses even a move."""
    email = unique_email("home-out")
    exam_id, exercise_id, _ = await _exam_with_submission(client, db, email)
    teacher = await _teacher(db, email)
    await _set_mode(db, teacher, "all-server", allow_server_results=False)
    await _write_all(client, exam_id, exercise_id, {})
    assert (await client.put("/api/v1/user/storage-mode", json={"mode": "hybrid", "expected": "all-server"})).status_code == 200
    url = f"/api/v1/exams/{exam_id}/students"
    assert (await client.post(url, json=_student_payload(), headers=MOVE)).status_code == 403
    assert (await client.get(url)).status_code == 200
    assert (await client.post("/api/v1/user/purge-server-student-data")).status_code == 200


@pytest.mark.asyncio
async def test_what_a_hybrid_account_still_writes_to_the_server(client: AsyncClient, db: AsyncSession) -> None:
    """Exams, courses without details, statistics, scan layouts and every delete are no results writes."""
    email = unique_email("home-open")
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, email)
    course_id = await _course(client)
    assert (await client.patch(f"/api/v1/courses/{course_id}", json={"details": SEALED})).status_code == 200
    await _set_mode(db, await _teacher(db, email), "hybrid")
    refused = await client.patch(f"/api/v1/courses/{course_id}", json={"title": "x", "details": SEALED})
    assert refused.headers.get("code") == IN_BROWSER
    created = {"id": str(uuid.uuid4()), "title": "11b", "details": SEALED}
    assert (await client.post("/api/v1/courses", json=created)).headers.get("code") == IN_BROWSER
    for method, url, body in (
        ("PATCH", f"/api/v1/courses/{course_id}", {"title": "10b", "archived": True}),
        ("PATCH", f"/api/v1/courses/{course_id}", {"details": None}),
        ("PATCH", f"/api/v1/exams/{exam_id}", {"title": "Neu"}),
        ("PUT", f"/api/v1/exams/{exam_id}/statistics", stats_body()),
        ("GET", f"/api/v1/exams/{exam_id}/submissions", None),
        ("DELETE", f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores/{exercise_id}", None),
        ("DELETE", f"/api/v1/exams/{exam_id}/submissions/{sub_id}?permanent=true", None),
        ("DELETE", f"/api/v1/exams/{exam_id}/students/{'a' * 64}?permanent=true", None),
        ("DELETE", f"/api/v1/exams/{exam_id}", None),
    ):
        resp = await client.request(method, url, json=body)
        assert resp.status_code in (200, 201, 204), f"{method} {url}: {resp.text}"


@pytest.mark.parametrize("server_results", [True, False])
@pytest.mark.asyncio
async def test_a_hybrid_restore_brings_the_exam_and_leaves_its_results_in_the_trash(
    client: AsyncClient, db: AsyncSession, server_results: bool
) -> None:
    email = unique_email("home-trash")
    exam_id, exercise_id, sub_id = await _exam_with_submission(client, db, email)
    scores = await _score(client, exam_id, sub_id, exercise_id)
    teacher = await _teacher(db, email)
    await _set_mode(db, teacher, "hybrid", allow_server_results=server_results)
    assert (await client.delete(f"/api/v1/exams/{exam_id}")).status_code == 204
    (group,) = await _groups(client)
    url = f"/api/v1/trash/{group['group_id']}/restore"
    for restored in ({"exams", "exam_exercises"}, set()):
        body = (await client.post(url)).json()
        assert restored <= set(body["restored"])
        assert not {"student_identities", "scan_submissions", "exercise_scores"} & set(body["restored"])
        kept = {(s["table"], s["reason"]) for s in body["skipped"]}
        assert kept == {(t, "results_in_browser") for t in ("student_identities", "scan_submissions", "exercise_scores")}
    assert [e["id"] for e in (await client.get(f"/api/v1/exams/{exam_id}/exercises")).json()] == [exercise_id]
    # Back on the server, the rest comes back from the same entry.
    await _set_mode(db, teacher, "all-server")
    body = (await client.post(url)).json()
    assert body["skipped"] == []
    assert len((await client.get(scores)).json()) == 1
    assert await _groups(client) == []


async def _trashed_course(client: AsyncClient, db: AsyncSession, email: str) -> tuple[Teacher, str, str]:
    teacher = await sign_in(client, db, email)
    course_id, student_id = await _course(client), await _student(client)
    enrolment = {**SEALED, "course_id": course_id, "student_id": student_id}
    assert (await client.put(f"/api/v1/roster/enrolments/{uuid.uuid4()}", json=enrolment)).status_code == 200
    assert (await client.patch(f"/api/v1/courses/{course_id}", json={"details": SEALED})).status_code == 200
    await _set_mode(db, teacher, "hybrid")
    assert (await client.delete(f"/api/v1/courses/{course_id}")).status_code == 204
    (group,) = await _groups(client)
    body = (await client.post(f"/api/v1/trash/{group['group_id']}/restore")).json()
    assert body["restored"] == {"courses": 1}
    assert {(s["table"], s["reason"]) for s in body["skipped"]} == {
        ("course_enrolments", "results_in_browser"), ("courses", "results_in_browser"),
    }
    (course,) = (await client.get("/api/v1/courses")).json()
    assert course["details"] is None
    return teacher, course_id, str(group["group_id"])


@pytest.mark.asyncio
async def test_a_hybrid_restore_brings_the_course_without_its_details(client: AsyncClient, db: AsyncSession) -> None:
    teacher, _, group = await _trashed_course(client, db, unique_email("home-course"))
    await _set_mode(db, teacher, "all-server")
    body = (await client.post(f"/api/v1/trash/{group}/restore")).json()
    assert body["skipped"] == []
    (course,) = (await client.get("/api/v1/courses")).json()
    assert course["details"]["payload_ciphertext_b64"] == SEALED["payload_ciphertext_b64"]
    assert len((await client.get("/api/v1/roster/enrolments")).json()) == 1


@pytest.mark.asyncio
async def test_deleting_the_server_copy_also_erases_details_waiting_in_the_trash(client: AsyncClient, db: AsyncSession) -> None:
    await _trashed_course(client, db, unique_email("home-purge"))
    ids = (await client.get("/api/v1/trash/results")).json()
    resp = await client.post("/api/v1/user/purge-server-student-data", json={"trash_entries": ids})
    assert resp.status_code == 200, resp.text
    assert await _groups(client) == []
