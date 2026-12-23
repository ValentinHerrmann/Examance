"""Exam proposals (issue #251, docs/dev/exam_sharing.md): a fork's picked parts reach the parent's author only as an immutable snapshot; accepting writes only the author's rows, keeps graded links in place and leaves the contributor's rows alone."""
from __future__ import annotations

import base64
import uuid
from typing import Any
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam_contribution import ExamContribution
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.services import account_deletion, trash
from app.services.exam_contributions import EXAM_ERASED_NOTE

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
    body = {
        "fields": offer["fields"],
        "structure": offer["structure"],
        "exercise_ids": [p["own_exercise_id"] for p in offer["exercises"]],
        "removed_ids": [r["source_exercise_id"] for r in offer["removed"]],
        **extra,
    }
    resp = await b.post(f"{EXAMS}/{fork_id}/contributions", json=body)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


@pytest.mark.asyncio
async def test_a_fork_offers_changed_fields_and_added_exercises(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    assert (await _status(b, state["fork"]["id"]))["proposable"] is True
    offer = (await b.get(f"{EXAMS}/{state['fork']['id']}/proposable")).json()
    assert offer["fields"] == ["topic"]
    assert offer["removed"] == []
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
        "fields": ["topic"],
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
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={"mode": "in_place", "fields": ["topic"]})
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
    assert (await a.post(f"{PROPOSALS}/{second['id']}/accept", json={"mode": "in_place", "fields": ["topic"]})).status_code == 409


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


async def _two_exercise_exam(a: AsyncClient, ex: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """A second shared exam of A with two plain exercises, so order and removals can change."""
    second = (await a.post(API, json={"name": "Dezimal", "latex_body": "\\BE Teil B"})).json()
    exam = (
        await a.post(
            EXAMS,
            json={
                "title": "Zweiteilig",
                "retention_until": RETENTION,
                "klasse": "7b",
                "exercise_links": [
                    {"exercise_id": ex["id"], "order_index": 1},
                    {"exercise_id": second["id"], "order_index": 2},
                ],
            },
        )
    ).json()
    assert (await a.put(f"{EXAMS}/{exam['id']}/sharing", json={"shared": True})).status_code == 200
    return exam, second


@pytest.mark.asyncio
async def test_parts_are_picked_one_by_one(setup) -> None:
    a, b, ex = setup["a"], setup["b"], setup["ex"]
    exam, second = await _two_exercise_exam(a, ex)
    fork = await _fork(b, exam["id"])
    first_own = next(e for e in fork["exercises"] if e["name"] == "Brüche")
    added = (await b.post(API, json={"name": "Neu", "latex_body": "\\BE Neu"})).json()
    version = fork["versions"][0]["id"]
    # B drops "Dezimal", puts the new exercise first and changes the class (a course field) and the topic.
    links = [
        {"exercise_id": added["id"], "version_id": version, "order_index": 1},
        {"exercise_id": first_own["id"], "version_id": version, "order_index": 2},
    ]
    patched = await b.patch(f"{EXAMS}/{fork['id']}", json={"klasse": "7c", "topic": "Gemischt", "exercise_links": links})
    assert patched.status_code == 200, patched.text
    offer = (await b.get(f"{EXAMS}/{fork['id']}/proposable")).json()
    assert set(offer["fields"]) == {"klasse", "topic"}
    assert [r["source_exercise_id"] for r in offer["removed"]] == [second["id"]]
    sent = await _propose(b, fork["id"])
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    assert detail["removed"] == [{"source_exercise_id": second["id"], "name": "Dezimal"}]
    (part,) = detail["parts"]
    # The author takes the topic and the new exercise, but neither the class nor the removal nor the order.
    choice = {"fields": ["topic"], "part_ids": [part["id"]]}
    preview = await a.post(f"{PROPOSALS}/{sent['id']}/merge-preview", json=choice)
    assert preview.status_code == 200, preview.text
    shown = preview.json()
    assert shown["klasse"] == "7b"
    assert shown["topic"] == "Gemischt"
    assert [e["name"] for e in sorted(shown["exercises"], key=lambda e: e["order_index"])] == ["Neu", "Brüche", "Dezimal"]
    assert next(e for e in shown["exercises"] if e["name"] == "Neu")["contribution_part_id"] == part["id"]
    # A dry run: the original is unchanged and the proposal still pending.
    assert (await a.get(f"{EXAMS}/{exam['id']}")).json()["topic"] != "Gemischt"
    assert (await b.post(f"{PROPOSALS}/{sent['id']}/merge-preview", json=choice)).status_code == 404
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={**choice, "mode": "in_place"})
    assert done.status_code == 200, done.text
    result = (await a.get(f"{EXAMS}/{exam['id']}")).json()
    assert result["klasse"] == "7b"
    assert result["topic"] == "Gemischt"
    ordered = sorted(result["exercises"], key=lambda e: e["order_index"])
    assert [e["name"] for e in ordered] == ["Neu", "Brüche", "Dezimal"]


@pytest.mark.asyncio
async def test_a_taken_removal_and_order_leave_the_original(setup) -> None:
    a, b, ex = setup["a"], setup["b"], setup["ex"]
    exam, second = await _two_exercise_exam(a, ex)
    fork = await _fork(b, exam["id"])
    version = fork["versions"][0]["id"]
    second_own = next(e for e in fork["exercises"] if e["name"] == "Dezimal")
    links = [{"exercise_id": second_own["id"], "version_id": version, "order_index": 1}]
    assert (await b.patch(f"{EXAMS}/{fork['id']}", json={"exercise_links": links})).status_code == 200
    preview = await b.post(f"{EXAMS}/{fork['id']}/contributions/merge-preview", json={"removed_ids": [ex["id"]]})
    assert preview.status_code == 200, preview.text
    assert [e["name"] for e in preview.json()["exercises"]] == ["Dezimal"]
    sent = await _propose(b, fork["id"])
    # A field the proposal did not offer cannot be taken.
    bad = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={"mode": "in_place", "fields": ["title"]})
    assert bad.status_code == 400
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={"mode": "in_place", "removed_ids": [ex["id"]]})
    assert done.status_code == 200, done.text
    assert [e["id"] for e in (await a.get(f"{EXAMS}/{exam['id']}")).json()["exercises"]] == [second["id"]]


@pytest.mark.asyncio
async def test_a_proposed_logo_can_be_viewed_and_accepted(setup) -> None:
    # Regression (#452): the deferred logo bytes were lazy-loaded in an async session and failed with 500.
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    fork = await _fork(b, exam["id"])
    png = b"\x89PNG\r\n\x1a\n" + b"proposed-logo"
    put = await b.put(f"{EXAMS}/{fork['id']}/logo", json={"mode": "custom", "content_b64": base64.b64encode(png).decode()})
    assert put.status_code == 200, put.text
    sent = await _propose(b, fork["id"])
    logo = await a.get(f"{PROPOSALS}/{sent['id']}/logo")
    assert logo.status_code == 200, logo.text
    assert logo.content == png
    assert logo.headers["content-type"] == "image/png"
    assert logo.headers["content-disposition"] == 'inline; filename="examance-logo.png"'
    assert logo.headers["cache-control"] == "no-store"
    assert logo.headers["content-security-policy"] == "sandbox; default-src 'none'"
    done = await a.post(f"{PROPOSALS}/{sent['id']}/accept", json={"mode": "in_place", "fields": ["logo"]})
    assert done.status_code == 200, done.text
    assert (await a.get(f"{EXAMS}/{exam['id']}/logo/file")).content == png


@pytest.mark.asyncio
async def test_a_trashed_original_keeps_its_proposals_for_a_restore(setup) -> None:
    """Regression for issue #475: deleting the original silently erased the pending proposals sent to it."""
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    assert (await a.delete(f"{EXAMS}/{exam['id']}")).status_code == 204
    assert (await a.get(f"{PROPOSALS}/{sent['id']}")).status_code == 404

    (group,) = (await a.get("/api/v1/trash")).json()["groups"]
    restored = await a.post(f"/api/v1/trash/{group['group_id']}/restore")
    assert restored.status_code == 200, restored.text
    assert restored.json()["skipped"] == []
    assert restored.json()["restored"]["exam_contributions"] == 1
    detail = (await a.get(f"{PROPOSALS}/{sent['id']}")).json()
    assert detail["status"] == "pending"
    assert detail["header"]["topic"] == "Brüche besser"
    assert sorted(p["latex_body"] for p in detail["parts"]) == ["\\BE Teil A besser", "\\BE Zusatz"]


@pytest.mark.asyncio
async def test_an_original_erased_from_the_trash_closes_its_proposals(setup) -> None:
    """Regression for issue #475: erasing the trashed original for good made the proposals sent to it vanish; the contributor now sees them closed."""
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    assert (await a.delete(f"{EXAMS}/{exam['id']}")).status_code == 204
    (group,) = (await a.get("/api/v1/trash")).json()["groups"]
    assert (await a.delete(f"/api/v1/trash/{group['group_id']}")).status_code == 204

    (mine,) = [p for p in (await b.get(PROPOSALS, params={"direction": "outgoing"})).json() if p["id"] == sent["id"]]
    assert (mine["status"], mine["target_gone"]) == ("rejected", True)
    assert mine["decision_note"] == EXAM_ERASED_NOTE
    assert mine["part_count"] == 2
    detail = (await b.get(f"{PROPOSALS}/{sent['id']}")).json()
    assert detail["header"] is None
    assert [p["status"] for p in detail["parts"]] == ["rejected", "rejected"]
    assert all(p["latex_body"] is None for p in detail["parts"])


@pytest.mark.asyncio
async def test_account_deletion_does_not_bring_back_the_proposals_it_erases(setup, db: AsyncSession, monkeypatch) -> None:
    """The owner's trash goes with the account: its proposals are not inserted again only to be cascaded away (#481)."""
    a, b, exam, owner = setup["a"], setup["b"], setup["exam"], setup["owner"]
    state = await _changed_fork(a, b, exam)
    sent = await _propose(b, state["fork"]["id"])
    assert (await a.delete(f"{EXAMS}/{exam['id']}")).status_code == 204

    monkeypatch.setattr(trash, "_keep_proposal_records", AsyncMock(side_effect=AssertionError("proposal records kept for a deleted owner")))
    await account_deletion.delete_account(db, owner, actor=owner)
    await db.commit()
    assert await db.scalar(select(ExamContribution).where(ExamContribution.id == uuid.UUID(sent["id"]))) is None


@pytest.mark.asyncio
async def test_a_proposal_saved_as_a_new_exam_keeps_to_the_retention_window(setup) -> None:
    a, b = setup["a"], setup["b"]
    fork = await _changed_fork(a, b, setup["exam"])
    proposal = await _propose(b, fork["fork"]["id"])
    body = {"mode": "new_exam", "retention_until": "9999-12-31"}
    assert (await a.post(f"/api/v1/exam-contributions/{proposal['id']}/accept", json=body)).status_code == 422
