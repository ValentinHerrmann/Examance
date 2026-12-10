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
from .test_training import URL as DONATION_URL
from .test_training import _sample


def _email() -> str:
    return f"modules-{uuid.uuid4().hex[:8]}@example.com"


def _states(body: dict[str, object]) -> dict[str, dict[str, object]]:
    modules = body["modules"]
    assert isinstance(modules, list)
    return {m["name"]: m for m in modules}


def test_switching_a_child_on_turns_its_parents_on() -> None:
    assert app_modules.normalise_choices({}, {"omr": True}) == {
        "omr": True,
        "scan_grading": True,
        "grading": True,
    }


def test_switching_a_parent_off_answers_every_child() -> None:
    merged = app_modules.normalise_choices({"grading": True}, {"grading": False})
    assert merged["scan_grading"] is False
    assert merged["omr"] is False
    assert merged["analytics"] is False


def test_unknown_names_are_ignored() -> None:
    assert app_modules.normalise_choices({"gone": True}, {"nope": True}) == {}
    assert app_modules.clean_blocked(["omr", "nope", "courses", "omr"]) == ["courses", "omr"]


def test_block_covers_children() -> None:
    teacher = Teacher(email="t@example.com", role="teacher", blocked_modules=["courses"])
    assert app_modules.blocked_modules(teacher) == {"courses", "gradebook", "participation"}


def test_question_waits_for_snooze_and_skips_modules_under_a_parent_that_is_off() -> None:
    now = datetime.now(UTC)
    teacher = Teacher(email="t@example.com", role="teacher")
    assert app_modules.question_due(teacher, now)
    teacher.modules_snoozed_until = now + timedelta(days=1)
    assert not app_modules.question_due(teacher, now)
    teacher.modules_snoozed_until = None
    teacher.module_choices = {name: True for name in app_modules.MODULES}
    assert not app_modules.question_due(teacher, now)
    # A module added by a later release, under a parent the teacher switched off: not asked about.
    teacher.module_choices = {name: True for name in app_modules.MODULES if name != "omr"}
    teacher.module_choices["scan_grading"] = False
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
    choices = {name: True for name in app_modules.MODULES} | {"scan_grading": False}
    res = await client.put("/api/v1/user/modules", json={"choices": choices})
    assert res.status_code == 200
    body = res.json()
    assert body["modules_question"] is False
    states = _states(body)
    assert states["scan_grading"]["enabled"] is False
    # The child follows its parent.
    assert states["omr"]["choice"] is False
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
