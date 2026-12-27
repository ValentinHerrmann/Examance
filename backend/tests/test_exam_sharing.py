"""Exam sharing and forks (issue #251, docs/dev/exam_sharing.md). The invariant under test: nothing one teacher does changes another teacher's exams or exercises; a fork only ever links its owner's rows and changes only on its owner's explicit resync."""
from __future__ import annotations

import uuid
from datetime import date, timedelta
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.middleware.rate_limit import limiter
from app.models.exam import Exam
from app.models.exam_exercise import ExamExercise
from app.models.exam_mc_group import ExamMcGroup
from app.models.exercise import Exercise
from app.models.teacher import Teacher
from app.services.exam_copy import KeptLink, relink_kept
from app.services.exam_sharing import EXAM_CONTENT_FIELDS

from .factors import sign_in

API = "/api/v1/exercises"
EXAMS = "/api/v1/exams"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


@pytest_asyncio.fixture
async def setup(client_factory, db: AsyncSession) -> dict[str, Any]:
    """Owner A shares an exam with one MC group and one exercise; B and C are other accounts."""
    a, b, c = await client_factory(3)
    suffix = uuid.uuid4().hex[:8]
    owner = await sign_in(a, db, f"exam-owner-{suffix}@example.com")
    other = await sign_in(b, db, f"exam-other-{suffix}@example.com")
    await sign_in(c, db, f"exam-third-{suffix}@example.com")
    ex = (await a.post(API, json={"name": "Brüche", "latex_body": "\\BE Teil A"})).json()
    exam = await _exam(a, ex["id"])
    shared = await a.put(f"{EXAMS}/{exam['id']}/sharing", json={"shared": True})
    assert shared.status_code == 200, shared.text
    return {"a": a, "b": b, "c": c, "owner": owner, "other": other, "ex": ex, "exam": exam,
            "share": shared.json()}


async def _exam(client: AsyncClient, exercise_id: str) -> dict[str, Any]:
    group_id = str(uuid.uuid4())
    resp = await client.post(
        EXAMS,
        json={
            "title": "Klassenarbeit",
            "retention_until": RETENTION,
            "klasse": "7b",
            "lehrernachname": "Muster",
            "page_breaks": [group_id],
            "mc_groups": [{"id": group_id, "title": "MC", "order_index": 1}],
            "exercise_links": [
                {"exercise_id": exercise_id, "order_index": 1, "mc_group_id": group_id, "sub_index": 0},
            ],
        },
    )
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


async def _fork(client: AsyncClient, exam_id: str) -> dict[str, Any]:
    resp = await client.post(f"{EXAMS}/shared/{exam_id}/copy", json={"retention_until": RETENTION})
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


async def _status(client: AsyncClient, exam_id: str) -> dict[str, Any]:
    (item,) = [s for s in (await client.get(f"{EXAMS}/sync-status")).json() if s["exam_id"] == exam_id]
    return dict(item)


@pytest.mark.asyncio
async def test_sharing_an_exam_shares_its_own_exercises_and_hides_the_owner(setup) -> None:
    a, b, ex = setup["a"], setup["b"], setup["ex"]
    assert setup["share"]["library_groups_shared"] == 1
    assert setup["share"]["exam"]["is_public"] is True
    assert (await a.get(f"{API}/{ex['id']}")).json()["is_shared"] is True
    (item,) = [i for i in (await b.get(f"{EXAMS}/shared")).json() if i["id"] == setup["exam"]["id"]]
    assert item["shared_by_email"] == setup["owner"].email
    assert item["lehrernachname"] == "Muster"
    assert "teacher_id" not in item
    assert "course_id" not in item
    assert item["network"]["role"] == "head"
    detail = (await b.get(f"{EXAMS}/shared/{setup['exam']['id']}")).json()
    assert [e["id"] for e in detail["exercises"]] == [ex["id"]]
    # Readable through the exam, never writable or linkable.
    assert (await b.get(f"{API}/{ex['id']}")).status_code == 200
    assert (await b.patch(f"{API}/{ex['id']}", json={"latex_body": "x"})).status_code == 404
    assert (await b.patch(f"{EXAMS}/{setup['exam']['id']}", json={"title": "x"})).status_code == 404


@pytest.mark.asyncio
async def test_withheld_code_refuses_sharing(setup, db: AsyncSession) -> None:
    a = setup["a"]
    other = (await a.post(API, json={"name": "Ohne Code", "latex_body": "\\BE x"})).json()
    exam = await _exam(a, other["id"])
    await db.execute(update(Exercise).where(Exercise.id == uuid.UUID(other["id"])).values(code_withheld=True))
    await db.commit()
    resp = await a.put(f"{EXAMS}/{exam['id']}/sharing", json={"shared": True})
    assert resp.status_code == 400
    assert resp.headers.get("code") == "ERR_EXAM_SHARE_WITHHELD"
    assert resp.json()["detail"]["exercises"] == ["Ohne Code"]
    bulk = await a.post(f"{EXAMS}/sharing/bulk", json={"exam_ids": [exam["id"]], "shared": True})
    assert bulk.json()["skipped_withheld"] == [exam["id"]]


@pytest.mark.asyncio
async def test_a_fork_links_only_own_rows_and_survives_the_parent(setup, db: AsyncSession) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    fork = await _fork(b, exam["id"])
    assert fork["title"] == exam["title"]
    assert fork["copied_from_exam_id"] == exam["id"]
    assert fork["course_id"] is None
    assert fork["is_public"] is False
    (own,) = fork["exercises"]
    assert own["id"] != ex["id"]
    rows = await db.scalars(
        select(Exercise.teacher_id)
        .join(ExamExercise, ExamExercise.exercise_id == Exercise.id)
        .where(ExamExercise.exam_id == uuid.UUID(fork["id"]))
    )
    assert set(rows) == {setup["other"].id}
    # MC group and page break follow the new ids.
    assert fork["mc_groups"][0]["member_ids"] == [own["id"]]
    assert fork["versions"][0]["page_breaks"] == [fork["mc_groups"][0]["id"]]
    assert (await _status(b, fork["id"])) == {
        "exam_id": fork["id"],
        "state": "up_to_date",
        "locally_modified": False,
        "proposable": False,
    }

    # The parent's edit, unshare and delete never reach the fork.
    await a.patch(f"{API}/{ex['id']}", json={"latex_body": "\\BE geändert"})
    assert (await _status(b, fork["id"]))["state"] == "update_available"
    await a.put(f"{EXAMS}/{exam['id']}/sharing", json={"shared": False})
    assert (await _status(b, fork["id"]))["state"] == "source_unavailable"
    assert (await a.delete(f"{EXAMS}/{exam['id']}")).status_code == 204
    kept = (await b.get(f"{EXAMS}/{fork['id']}")).json()
    assert kept["exercises"][0]["latex_body"] == "\\BE Teil A"


@pytest.mark.asyncio
async def test_forking_reuses_an_unchanged_exercise_fork(setup) -> None:
    b, ex, exam = setup["b"], setup["ex"], setup["exam"]
    copied = await b.post(f"{API}/{ex['id']}/copy")
    (row,) = copied.json()["exercises"]
    fork = await _fork(b, exam["id"])
    assert fork["exercises"][0]["id"] == row["id"]


@pytest.mark.asyncio
async def test_forks_are_grouped_under_the_original(setup) -> None:
    b, c, exam = setup["b"], setup["c"], setup["exam"]
    fork = await _fork(b, exam["id"])
    assert (await b.put(f"{EXAMS}/{fork['id']}/sharing", json={"shared": True})).status_code == 200
    # The database is shared across tests: look only at this exam's network.
    listed = [i for i in (await c.get(f"{EXAMS}/shared")).json() if i["network"]["root_id"] == exam["id"]]
    assert [i["id"] for i in listed] == [exam["id"]]
    assert listed[0]["network"]["unchanged_forks"] == 1
    await b.patch(f"{EXAMS}/{fork['id']}", json={"topic": "Neu"})
    listed = {i["id"]: i for i in (await c.get(f"{EXAMS}/shared")).json()}
    assert listed[fork["id"]]["network"]["role"] == "fork"
    assert listed[fork["id"]]["network"]["root_id"] == listed[exam["id"]]["network"]["root_id"]
    assert listed[fork["id"]]["network"]["forked_from_email"] == setup["owner"].email
    # Unlink: the fork becomes an original of its own network; the parent is untouched.
    assert (await b.delete(f"{EXAMS}/{fork['id']}/source")).status_code == 204
    listed = {i["id"]: i for i in (await c.get(f"{EXAMS}/shared")).json()}
    assert listed[fork["id"]]["network"]["role"] == "head"


@pytest.mark.asyncio
async def test_resync_keeps_graded_exercises_and_checks_the_review(setup) -> None:
    a, b, ex, exam = setup["a"], setup["b"], setup["ex"], setup["exam"]
    fork = await _fork(b, exam["id"])
    own_id = fork["exercises"][0]["id"]
    await a.patch(f"{API}/{ex['id']}", json={"latex_body": "\\BE Teil A neu"})
    await a.patch(f"{EXAMS}/{exam['id']}", json={"topic": "Brüche 2"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    assert preview["state"] == "update_available"
    assert "topic" in preview["changed_fields"]
    (item,) = preview["exercises"]
    assert item["kind"] == "changed"
    assert item["own_exercise_id"] == own_id

    stale = await b.post(f"{EXAMS}/{fork['id']}/resync", json={"source_fingerprint": "0" * 64})
    assert stale.status_code == 409
    assert stale.headers.get("code") == "ERR_EXAM_SOURCE_CHANGED"

    body = {
        "source_fingerprint": preview["source"]["fingerprint"],
        "take_exercise_ids": [item["source_exercise_id"]],
        "keep_exercise_ids": [own_id],
        "fields": preview["changed_fields"],
    }
    done = await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)
    assert done.status_code == 200, done.text
    result = done.json()
    assert result["topic"] == "Brüche 2"
    # Graded in the browser: the row stays, so its scores still point at it.
    assert [e["id"] for e in result["exercises"]] == [own_id]

    # Not graded: a new version of the own row is linked; the parent's row never is.
    await a.patch(f"{API}/{ex['id']}", json={"latex_body": "\\BE Teil A neuer"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    (item,) = preview["exercises"]
    body = {"source_fingerprint": preview["source"]["fingerprint"],
            "take_exercise_ids": [item["source_exercise_id"]], "force": True}
    result = (await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)).json()
    (linked,) = result["exercises"]
    assert linked["id"] not in (own_id, item["source_exercise_id"])
    assert linked["latex_body"] == "\\BE Teil A neuer"


@pytest.mark.asyncio
async def test_resync_keeps_a_version_with_submissions_whole(setup) -> None:
    # Regression: in hybrid mode the server sees no submissions, so a version the parent lacks was deleted.
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    fork = await _fork(b, exam["id"])
    own_id = fork["exercises"][0]["id"]
    first = fork["versions"][0]
    extra = {"id": str(uuid.uuid4()), "label": "B", "kind": "group", "order_index": 1}
    versions = [{k: first[k] for k in ("id", "label", "kind", "order_index")}, extra]
    links = [
        {"exercise_id": own_id, "version_id": first["id"], "order_index": 1},
        {"exercise_id": own_id, "version_id": extra["id"], "order_index": 1},
    ]
    patched = await b.patch(f"{EXAMS}/{fork['id']}", json={"versions": versions, "exercise_links": links})
    assert patched.status_code == 200, patched.text
    await a.patch(f"{EXAMS}/{exam['id']}", json={"topic": "Neu"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    body = {"source_fingerprint": preview["source"]["fingerprint"], "keep_version_ids": [extra["id"]], "force": True}
    result = (await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)).json()
    assert extra["id"] in [v["id"] for v in result["versions"]]
    assert (extra["id"], own_id) in [(e["version_id"], e["id"]) for e in result["exercises"]]


@pytest.mark.asyncio
async def test_a_changed_fork_needs_force(setup) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    fork = await _fork(b, exam["id"])
    await b.patch(f"{EXAMS}/{fork['id']}", json={"topic": "Meins"})
    await a.patch(f"{EXAMS}/{exam['id']}", json={"topic": "Seins"})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    assert preview["locally_modified"] is True
    body = {"source_fingerprint": preview["source"]["fingerprint"]}
    refused = await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)
    assert refused.status_code == 409
    assert refused.headers.get("code") == "ERR_EXAM_LOCALLY_MODIFIED"
    forced = await b.post(f"{EXAMS}/{fork['id']}/resync", json={**body, "fields": ["topic"], "force": True})
    assert forced.json()["topic"] == "Seins"


@pytest.mark.asyncio
async def test_switch_and_pause_hide_shared_exams(setup, db: AsyncSession) -> None:
    a, b, exam = setup["a"], setup["b"], setup["exam"]
    await a.put(f"{API}/sharing/pause", json={"paused": True})
    assert exam["id"] not in [i["id"] for i in (await b.get(f"{EXAMS}/shared")).json()]
    assert (await b.get(f"{EXAMS}/shared/{exam['id']}")).status_code == 404
    await a.put(f"{API}/sharing/pause", json={"paused": False})
    await db.execute(update(Teacher).where(Teacher.id == setup["other"].id).values(allow_exercise_sharing=False))
    await db.commit()
    assert (await b.get(f"{EXAMS}/shared")).status_code == 403


@pytest.mark.asyncio
async def test_share_default_is_returned_with_the_capabilities(setup) -> None:
    a = setup["a"]
    assert (await a.put(f"{EXAMS}/sharing/default", json={"share_new_exams": False})).status_code == 204
    assert (await a.get("/api/v1/user/capabilities")).json()["share_new_exams"] is False


# Every `Exam` column is either carried by a fork (content) or private to its owner's row.
_NOT_CONTENT = {
    "id", "teacher_id", "compilation_status", "created_at", "updated_at", "retention_until", "deleted_at",
    "results_purged_at", "pseudonym_version", "course_id", "step_checks", "is_favorite",
    "archived_at", "is_public", "shared_at", "share_asked_at", "copied_from_exam_id",
    "synced_fingerprint", "network_root_id",
}


def test_content_fields_match_the_exam_columns() -> None:
    columns = set(Exam.__table__.columns.keys())
    assert set(EXAM_CONTENT_FIELDS) | _NOT_CONTENT == columns
    assert not set(EXAM_CONTENT_FIELDS) & _NOT_CONTENT


@pytest.mark.asyncio
async def test_an_update_keeps_the_forks_own_exercises_and_asks_about_removals(setup) -> None:
    # Regression: an update used to rebuild the fork from the parent's structure alone, dropping the fork's own exercises.
    a, b, ex = setup["a"], setup["b"], setup["ex"]
    second = (await a.post(API, json={"name": "Dezimal", "latex_body": "\\BE Teil B"})).json()
    links = [{"exercise_id": ex["id"], "order_index": 1}, {"exercise_id": second["id"], "order_index": 2}]
    exam = (await a.post(EXAMS, json={"title": "Zwei", "retention_until": RETENTION, "exercise_links": links})).json()
    await a.put(f"{EXAMS}/{exam['id']}/sharing", json={"shared": True})
    fork = await _fork(b, exam["id"])
    own = (await b.post(API, json={"name": "Meins", "latex_body": "\\BE Meins"})).json()
    version = fork["versions"][0]["id"]
    mine = [{"exercise_id": e["id"], "version_id": version, "order_index": e["order_index"]} for e in fork["exercises"]]
    mine.append({"exercise_id": own["id"], "version_id": version, "order_index": 3})
    assert (await b.patch(f"{EXAMS}/{fork['id']}", json={"exercise_links": mine})).status_code == 200
    # A drops "Dezimal" and renames the exam.
    kept = [{"exercise_id": ex["id"], "version_id": exam["versions"][0]["id"], "order_index": 1}]
    await a.patch(f"{EXAMS}/{exam['id']}", json={"title": "Eins", "exercise_links": kept})
    preview = (await b.get(f"{EXAMS}/{fork['id']}/resync-preview")).json()
    assert preview["changed_fields"] == ["title"]
    removed = {i["own_exercise_id"]: i["droppable"] for i in preview["exercises"] if i["kind"] == "removed"}
    second_own = next(e["id"] for e in fork["exercises"] if e["name"] == "Dezimal")
    assert removed == {second_own: True, own["id"]: False}
    choice = {"fields": [], "structure": False, "drop_exercise_ids": [second_own]}
    dry = await b.post(f"{EXAMS}/{fork['id']}/resync/merge-preview", json=choice)
    assert dry.status_code == 200, dry.text
    assert sorted(e["name"] for e in dry.json()["exercises"]) == ["Brüche", "Meins"]
    assert dry.json()["title"] == "Zwei"
    assert len((await b.get(f"{EXAMS}/{fork['id']}")).json()["exercises"]) == 3
    body = {"source_fingerprint": preview["source"]["fingerprint"], "force": True, **choice}
    # Only exercises the parent removed may be dropped.
    refused = await b.post(f"{EXAMS}/{fork['id']}/resync", json={**body, "drop_exercise_ids": [own["id"]]})
    assert refused.status_code == 422
    result = (await b.post(f"{EXAMS}/{fork['id']}/resync", json=body)).json()
    assert result["title"] == "Zwei"
    assert sorted(e["name"] for e in result["exercises"]) == ["Brüche", "Meins"]


@pytest.mark.asyncio
async def test_a_kept_graded_link_returns_in_its_mc_block_after_the_last_item(setup, db: AsyncSession) -> None:
    # Regression: a rebuild re-added graded links without their MC block and at a clashing position.
    a, ex, exam = setup["a"], setup["ex"], setup["exam"]
    exam_id, version_id = uuid.UUID(exam["id"]), uuid.UUID(exam["versions"][0]["id"])
    (old_group,) = exam["mc_groups"]
    other = (await a.post(API, json={"name": "Neu", "latex_body": "\\BE Neu"})).json()
    # The rebuilt version: the structure placed only the other exercise, at the graded one's old position.
    await db.execute(delete(ExamExercise).where(ExamExercise.exam_id == exam_id))
    await db.execute(delete(ExamMcGroup).where(ExamMcGroup.exam_id == exam_id))
    db.add(ExamExercise(exam_id=exam_id, version_id=version_id, exercise_id=uuid.UUID(other["id"]), order_index=1))
    await db.flush()
    kept = KeptLink(version_id, uuid.UUID(ex["id"]), 1, 0, uuid.UUID(old_group["id"]), "MC", "")
    await relink_kept(exam_id, [kept], db)
    link = (
        await db.execute(select(ExamExercise).where(ExamExercise.exercise_id == uuid.UUID(ex["id"]),
                                                    ExamExercise.exam_id == exam_id))
    ).scalar_one()
    group = await db.get(ExamMcGroup, link.mc_group_id)
    assert group is not None
    assert (group.title, group.version_id) == ("MC", version_id)
    assert (link.order_index, group.order_index, link.sub_index) == (2, 2, 0)


@pytest.mark.asyncio
async def test_the_shared_list_is_limited_per_account(setup, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(limiter, "enabled", True)
    limiter.reset()
    try:
        codes = [(await setup["b"].get(f"{EXAMS}/shared")).status_code for _ in range(61)]
        assert codes == [200] * 60 + [429]
        # A colleague behind the same connection keeps their own count.
        assert (await setup["c"].get(f"{EXAMS}/shared")).status_code == 200
    finally:
        limiter.reset()


@pytest.mark.asyncio
@pytest.mark.parametrize("retention", ["9999-12-31", "2001-01-01"])
async def test_a_fork_keeps_to_the_retention_window(setup, retention: str) -> None:
    resp = await setup["b"].post(f"{EXAMS}/shared/{setup['exam']['id']}/copy", json={"retention_until": retention})
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_a_shared_exam_takes_no_exercise_with_withheld_code(setup, db: AsyncSession) -> None:
    a, b, exam, ex = setup["a"], setup["b"], setup["exam"], setup["ex"]
    fork = await _fork(b, exam["id"])
    other = (await a.post(API, json={"name": "Ohne Code", "latex_body": None, "code_withheld": True})).json()
    links = {"exercise_links": [{"exercise_id": ex["id"], "order_index": 1}, {"exercise_id": other["id"], "order_index": 2}]}
    refused = await a.patch(f"{EXAMS}/{exam['id']}", json=links)
    assert (refused.status_code, refused.headers.get("code")) == (400, "ERR_EXAM_SHARE_WITHHELD")

    # An exam holding one does not count as shared, and stays editable.
    row = (await db.execute(select(ExamExercise).where(ExamExercise.exam_id == uuid.UUID(exam["id"])))).scalars().one()
    db.add(ExamExercise(exam_id=row.exam_id, version_id=row.version_id, exercise_id=uuid.UUID(other["id"]), order_index=2))
    await db.commit()
    assert (await a.patch(f"{EXAMS}/{exam['id']}", json=links)).status_code == 200
    assert exam["id"] not in [e["id"] for e in (await b.get(f"{EXAMS}/shared")).json()]
    assert (await b.get(f"{EXAMS}/shared/{exam['id']}")).status_code == 404
    assert (await b.get(f"{API}/{other['id']}")).status_code == 404
    assert (await _status(b, fork["id"]))["state"] == "source_unavailable"
    only = {"exercise_links": links["exercise_links"][:1]}
    assert (await a.patch(f"{EXAMS}/{exam['id']}", json=only)).status_code == 200
    assert (await b.get(f"{EXAMS}/shared/{exam['id']}")).status_code == 200
