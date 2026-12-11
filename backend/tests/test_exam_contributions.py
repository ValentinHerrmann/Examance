"""Exam proposals (issue #251, docs/dev/exam_sharing.md): a fork's picked parts reach the parent's author only as an immutable snapshot; accepting writes only the author's rows, keeps graded links in place and leaves the contributor's rows alone."""
from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup

from .test_exam_sharing import API, EXAMS, RETENTION, _fork, _status, setup  # noqa: F401

PROPOSALS = "/api/v1/exam-contributions"


async def _changed_fork(a: AsyncClient, b: AsyncClient, exam: dict[str, Any]) -> dict[str, Any]:
    """B forks, edits the forked exercise, adds an own exercise and changes the topic."""
    fork = await _fork(b, exam["id"])
    own = fork["exercises"][0]
    edited = await b.patch(f"{API}/{own['id']}", json={"latex_body": "\\BE Teil A besser"})
    assert edited.status_code == 200, edited.text
    added = (await b.post(API, json={"name": "Zusatz", "latex_body": "\\BE Zusatz"})).json()
    version = fork["versions"][0]["id"]
    links = [
        {"exercise_id": own["id"], "version_id": version, "order_index": 1},
        {"exercise_id": added["id"], "version_id": version, "order_index": 2},
    ]
    patched = await b.patch(f"{EXAMS}/{fork['id']}", json={"topic": "Brüche besser", "exercise_links": links})
    assert patched.status_code == 200, patched.text
    return {"fork": fork, "own": own, "added": added}


async def _propose(b: AsyncClient, fork_id: str, **extra: Any) -> dict[str, Any]:
    offer = (await b.get(f"{EXAMS}/{fork_id}/proposable")).json()
    body = {"header": offer["header"], "exercise_ids": [p["own_exercise_id"] for p in offer["exercises"]], **extra}
    resp = await b.post(f"{EXAMS}/{fork_id}/contributions", json=body)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


@pytest.mark.asyncio
async def test_a_fork_offers_header_changed_and_added_exercises(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    assert (await _status(b, state["fork"]["id"]))["proposable"] is True
    offer = (await b.get(f"{EXAMS}/{state['fork']['id']}/proposable")).json()
    assert offer["header"] is True
    kinds = {p["own_exercise_id"]: p["kind"] for p in offer["exercises"]}
    assert kinds == {state["own"]["id"]: "version", state["added"]["id"]: "group"}
    # The author's own exam offers nothing: it has no parent.
    assert (await a.get(f"{EXAMS}/{exam['id']}/proposable")).json()["source_available"] is False


@pytest.mark.asyncio
async def test_the_snapshot_does_not_follow_later_fork_edits(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"], message="Bitte ansehen")
    await b.patch(f"{API}/{state['own']['id']}", json={"latex_body": "\\BE später"})
    (item,) = [p for p in (await a.get(PROPOSALS)).json() if p["id"] == sent["id"]]
    assert item["counterpart_email"] == setup["other"].email
    assert item["message"] == "Bitte ansehen"
    assert item["own_exam_id"] == exam["id"]
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    assert detail["header"]["topic"] == "Brüche besser"
    bodies = sorted(p["latex_body"] for p in detail["parts"])
    assert bodies == ["\\BE Teil A besser", "\\BE Zusatz"]
    # Parts are never listed or decided as exercise proposals.
    assert all(p["kind"] != "group" for p in (await a.get("/api/v1/exercises/contributions")).json())
    part = detail["parts"][0]["id"]
    assert (await a.get(f"/api/v1/exercises/contributions/{part}")).status_code == 404


@pytest.mark.asyncio
async def test_accept_in_place_keeps_graded_links_and_never_touches_the_fork(setup, db: AsyncSession) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    body = {
        "mode": "in_place",
        "header": True,
        "part_ids": [p["id"] for p in detail["parts"]],
        # Graded in A's browser: the original keeps linking the row its scores point at.
        "keep_exercise_ids": [ex["id"]],
    }
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json=body)
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "accepted"
    assert done.json()["result_exam_id"] == exam["id"]
    result = (await a.get(f"{EXAMS}/{exam['id']}")).json()
    assert result["topic"] == "Brüche besser"
    linked = {e["id"]: e for e in result["exercises"]}
    assert ex["id"] in linked
    (added,) = [e for e in linked.values() if e["id"] != ex["id"]]
    assert added["latex_body"] == "\\BE Zusatz"
    rows = await db.scalars(select(Exercise).where(Exercise.id.in_([uuid.UUID(i) for i in linked])))
    assert {r.teacher_id for r in rows} == {setup["owner"].id}
    # The changed exercise became a new version in A's library; the added one a new group of A.
    current = await db.scalar(
        select(Exercise).where(
            Exercise.exercise_group_id == uuid.UUID(ex["exercise_group_id"]), Exercise.is_current.is_(True)
        )
    )
    assert current is not None
    assert current.latex_body == "\\BE Teil A besser"
    group = await db.get(ExerciseGroup, uuid.UUID(added["exercise_group_id"]))
    assert group is not None
    assert group.teacher_id == setup["owner"].id
    # B's fork is untouched until B updates it.
    fork = (await b.get(f"{EXAMS}/{state['fork']['id']}")).json()
    assert {e["id"] for e in fork["exercises"]} == {state["own"]["id"], state["added"]["id"]}
    again = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json=body)
    assert again.status_code == 409
    assert again.headers.get("code") == "ERR_CONTRIBUTION_DECIDED"


@pytest.mark.asyncio
async def test_accept_as_new_exam_leaves_the_original_alone(setup) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    (added,) = [p for p in detail["parts"] if p["kind"] == "group"]
    body = {"mode": "new_exam", "part_ids": [added["id"]], "retention_until": RETENTION}
    done = (await a.post(f"{PROPOSALS}/{sent['id']}/accept", json=body)).json()
    new_id = done["result_exam_id"]
    assert new_id not in (None, exam["id"])
    original = (await a.get(f"{EXAMS}/{exam['id']}")).json()
    assert [e["id"] for e in original["exercises"]] == [ex["id"]]
    assert original["topic"] == exam["topic"]
    created = (await a.get(f"{EXAMS}/{new_id}")).json()
    assert created["copied_from_exam_id"] is None
    bodies = sorted(e["latex_body"] for e in created["exercises"])
    assert bodies == ["\\BE Teil A", "\\BE Zusatz"]


@pytest.mark.asyncio
async def test_a_stale_proposal_warns_and_can_still_be_accepted(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    await a.patch(f"{EXAMS}/{exam['id']}", json={"klasse": "8a"})
    (item,) = [p for p in (await a.get(PROPOSALS)).json() if p["id"] == sent["id"]]
    assert item["stale"] is True
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={"mode": "in_place", "header": True})
    assert done.status_code == 200, done.text
    assert (await a.get(f"{EXAMS}/{exam['id']}")).json()["topic"] == "Brüche besser"


@pytest.mark.asyncio
async def test_withdraw_reject_and_outsiders(setup) -> None:
    a, b, c, exam = setup["a"], setup["b"], setup["c"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    first = await _propose(b, state["fork"]["id"])
    # A newer proposal from the same fork replaces the older one.
    second = await _propose(b, state["fork"]["id"])
    statuses = {p["id"]: p["status"] for p in (await b.get(PROPOSALS, params={"direction": "outgoing"})).json()}
    assert statuses[first["id"]] == "withdrawn"
    assert statuses[second["id"]] == "pending"
    assert (await c.get(f"{PROPOSALS}/{second['id']}")).status_code == 404
    assert (await b.post(f"{PROPOSALS}/{second['id']}/reject", json={})).status_code == 404
    rejected = await a.post(f"{PROPOSALS}/{second['id']}/reject", json={"note": "Passt nicht"})
    assert rejected.status_code == 204
    detail = (await b.get(f"{PROPOSALS}/{second['id']}")).json()
    assert detail["status"] == "rejected"
    assert detail["decision_note"] == "Passt nicht"
    assert detail["header"] is None
    assert all(p["latex_body"] is None for p in detail["parts"])
    assert (await a.post(f"{PROPOSALS}/{second['id']}/accept", json={"mode": "in_place", "header": True})).status_code == 409


@pytest.mark.asyncio
async def test_resync_takes_the_merged_text(setup) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    fork = await _fork(b, exam["id"])
    await a.patch(f"{API}/{ex['id']}", json={"latex_body": "\\BE Teil A neu"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    (item,) = preview["exercises"]
    body = {
        "source_fingerprint": preview["source"]["fingerprint"],
        "take_exercise_ids": [item["source_exercise_id"]],
        "overrides": {item["source_exercise_id"]: {"latex_body": "\\BE gemischt"}},
    }
    result = (await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)).json()
    (linked,) = result["exercises"]
    assert linked["latex_body"] == "\\BE gemischt"
    assert (await a.get(f"{API}/{ex['id']}")).json()["latex_body"] == "\\BE Teil A neu"
    untaken = {**body, "take_exercise_ids": [], "force": True}
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    untaken["source_fingerprint"] = preview["source"]["fingerprint"]
    assert (await b.post(f"{EXAMS}/{fork['id']}/resync", json=untaken)).status_code == 422
