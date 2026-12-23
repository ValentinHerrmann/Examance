"""App modules a teacher switches off or an admin blocks (issue #219)."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.teacher import Teacher
from app.services import app_modules
from tests.conftest import ClientFactory

from .factors import sign_in
from .test_courses import SEALED, _course
from .test_training import URL as DONATION_URL
from .test_training import _sample


def _email() -> str:
    return f"modules-{uuid.uuid4().hex[:8]}@example.com"


def _states(body: dict[str, object]) -> dict[str, dict[str, object]]:
    modules = body["modules"]
    assert isinstance(modules, list)
    return {m["name"]: m for m in modules}


def test_switching_a_module_on_turns_on_everything_it_needs() -> None:
    assert app_modules.normalise_choices({}, {"omr": True}) == {
        "omr": True,
        "scans": True,
        "grading": True,
    }
    # Objections need sending and on-screen grading.
    merged = app_modules.normalise_choices({}, {"objections": True})
    assert {name for name, on in merged.items() if on} == {
        "objections",
        "result_sharing",
        "onscreen_grading",
        "scans",
        "grading",
    }


def test_switching_a_module_off_answers_everything_that_needs_it() -> None:
    merged = app_modules.normalise_choices({"grading": True}, {"scans": False})
    assert merged["omr"] is False
    assert merged["onscreen_grading"] is False
    assert merged["objections"] is False
    assert "analytics" not in merged
    assert "result_sharing" not in merged


def test_contradictory_change_switches_off() -> None:
    merged = app_modules.normalise_choices({}, {"omr": True, "scans": False})
    assert merged["scans"] is False
    assert merged["omr"] is False


def test_unknown_names_are_ignored() -> None:
    assert app_modules.normalise_choices({"gone": True}, {"nope": True}) == {}
    assert app_modules.clean_blocked(["omr", "nope", "courses", "omr"]) == ["courses", "omr"]


def test_block_covers_everything_that_needs_it() -> None:
    teacher = Teacher(email="t@example.com", role="teacher", blocked_modules=["courses"])
    assert app_modules.blocked_modules(teacher) == {
        "collected_grades",
        "courses",
        "gradebook",
        "participation",
        "seating_plans",
        "sheet_planning",
        "team_signup",
    }
    # The criterion-sheet library needs no course.
    assert not app_modules.module_blocked(teacher, "criterion_sheets")


def test_module_with_two_needs_is_off_when_either_is_off() -> None:
    teacher = Teacher(email="t@example.com", role="teacher", module_choices={"onscreen_grading": False})
    states = {s["name"]: s for s in app_modules.module_states(teacher)}
    assert states["objections"]["needs"] == ["result_sharing", "onscreen_grading"]
    assert states["objections"]["parent"] == "result_sharing"
    assert states["objections"]["enabled"] is False
    assert states["result_sharing"]["enabled"] is True
    assert states["omr"]["enabled"] is True


def test_question_waits_for_snooze_and_skips_modules_whose_needs_are_off() -> None:
    now = datetime.now(UTC)
    teacher = Teacher(email="t@example.com", role="teacher")
    assert app_modules.question_due(teacher, now)
    teacher.modules_snoozed_until = now + timedelta(days=1)
    assert not app_modules.question_due(teacher, now)
    teacher.modules_snoozed_until = None
    teacher.module_choices = {name: True for name in app_modules.MODULES}
    assert not app_modules.question_due(teacher, now)
    # A module added by a later release whose need the teacher switched off: not asked about.
    teacher.module_choices = {name: True for name in app_modules.MODULES if name != "omr"}
    teacher.module_choices["scans"] = False
    assert not app_modules.question_due(teacher, now)


@pytest.mark.asyncio
async def test_new_account_is_asked_and_everything_is_on(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, _email())
    body = (await client.get("/api/v1/user/capabilities")).json()
    assert body["modules_question"] is True
    states = _states(body)
    assert list(states) == list(app_modules.MODULES)
    assert all(s["enabled"] and s["choice"] is None for s in states.values())


@pytest.mark.asyncio
async def test_choices_round_trip_and_answer_the_question(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, _email())
    choices = {name: True for name in app_modules.MODULES} | {"scans": False}
    res = await client.put("/api/v1/user/modules", json={"choices": choices})
    assert res.status_code == 200
    body = res.json()
    assert body["modules_question"] is False
    states = _states(body)
    assert states["scans"]["enabled"] is False
    # What needs scans follows.
    assert states["omr"]["choice"] is False
    assert states["objections"]["choice"] is False
    assert states["grading"]["enabled"] is True


@pytest.mark.asyncio
async def test_snooze_hides_the_question(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, _email())
    res = await client.post("/api/v1/user/modules/snooze")
    assert res.status_code == 200
    assert res.json()["modules_question"] is False


@pytest.mark.asyncio
async def test_admin_block_reaches_the_account(client_factory: ClientFactory, db: AsyncSession) -> None:
    teacher_client, admin = await client_factory(2)
    teacher = await sign_in(teacher_client, db, _email())
    await sign_in(admin, db, _email(), role="admin")
    res = await admin.patch(
        f"/api/v1/admin/users/{teacher.id}/features", json={"blocked_modules": ["grading", "nope"]}
    )
    assert res.status_code == 200, res.text
    assert res.json()["features"]["blocked_modules"] == ["grading"]
    states = _states((await teacher_client.get("/api/v1/user/capabilities")).json())
    assert states["grading"]["blocked"] is True
    assert states["omr"]["blocked"] is True
    assert states["omr"]["enabled"] is False
    assert states["courses"]["blocked"] is False


@pytest.mark.asyncio
async def test_blocked_omr_refuses_donations(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, _email())
    teacher.blocked_modules = ["omr"]
    await db.commit()
    res = await client.post(DONATION_URL, json={"samples": [_sample()]})
    assert res.status_code == 403
    assert res.headers.get("code") == "ERR_FEATURE_NOT_ALLOWED"


@pytest.mark.asyncio
async def test_own_choice_is_never_enforced(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, _email())
    await client.put("/api/v1/user/modules", json={"choices": {"omr": False}})
    res = await client.post(DONATION_URL, json={"samples": [_sample()]})
    assert res.status_code == 204


@pytest.mark.asyncio
async def test_grade_rows_stay_writable_while_one_of_their_modules_is_allowed(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await sign_in(client, db, _email())
    course_id = await _course(client)
    teacher.blocked_modules = ["gradebook", "participation"]
    await db.commit()
    body = {**SEALED, "course_id": course_id}
    # Criterion sheets still write grade rows.
    assert (await client.put(f"/api/v1/gradebook/items/{uuid.uuid4()}", json=body)).status_code == 200
    teacher.blocked_modules = ["gradebook", "participation", "criterion_sheets"]
    await db.commit()
    res = await client.put(f"/api/v1/gradebook/items/{uuid.uuid4()}", json=body)
    assert res.status_code == 403
    assert res.headers.get("code") == "ERR_FEATURE_NOT_ALLOWED"
    assert res.json()["detail"]["module"] == "gradebook"


@pytest.mark.asyncio
async def test_a_refused_write_names_the_blocked_module_but_not_the_storage_switch(
    client: AsyncClient, db: AsyncSession
) -> None:
    """The app keeps the change and tells the teacher the real reason, so the two refusals must differ."""
    teacher = await sign_in(client, db, _email())
    course_id = await _course(client)
    until = (datetime.now(UTC) + timedelta(days=30)).date().isoformat()
    created = await client.post("/api/v1/exams", json={"title": "E", "retention_until": until, "exercise_links": []})
    assert created.status_code == 201, created.text
    exam = created.json()["id"]
    scan = {
        "id": str(uuid.uuid4()),
        "pseudonym_hmac": "a" * 64,
        "scan_ciphertext_b64": "eA==",
        "scan_iv_b64": "eA==",
    }
    writes = [
        ("scans", "POST", f"/api/v1/exams/{exam}/submissions", scan),
        (
            "participation",
            "PUT",
            f"/api/v1/participation/notes/{uuid.uuid4()}",
            {**SEALED, "course_id": course_id, "student_id": str(uuid.uuid4())},
        ),
        ("courses", "PUT", f"/api/v1/roster/students/{uuid.uuid4()}", SEALED),
    ]
    for module, method, url, body in writes:
        teacher.blocked_modules = [module]
        await db.commit()
        res = await client.request(method, url, json=body)
        assert res.status_code == 403, (module, res.text)
        assert res.headers.get("code") == "ERR_FEATURE_NOT_ALLOWED"
        assert res.json()["detail"]["module"] == module
    teacher.allow_server_results = False
    teacher.storage_mode = "hybrid"
    await db.commit()
    for _module, method, url, body in writes:
        res = await client.request(method, url, json=body)
        assert res.status_code == 403, res.text
        assert isinstance(res.json()["detail"], str)
