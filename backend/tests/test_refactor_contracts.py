"""Behaviour of the exam/exercise/submission routes that shared helpers now produce. Pins what the hand-written per-route code did: null handling of PATCH, the fields a duplicate copies, what an exam embeds of an exercise, group cascades and the upload size rules."""
from __future__ import annotations

import base64
import uuid
from datetime import date, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.main import app
from app.services.blob_validation import (
    UploadRejected,
    UploadTooLarge,
    check_upload,
    upload_http_error,
)
from app.services.latex_resources import MAX_RESOURCE_BYTES, ResourceError, validate_resource
from app.services.logo import LogoError, decode_logo

from .factors import sign_in

EXAMS = "/api/v1/exams"
EXERCISES = "/api/v1/exercises"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


async def _exam(client: AsyncClient, **extra: Any) -> dict[str, Any]:
    resp = await client.post(
        EXAMS, json={"title": "Original", "retention_until": RETENTION, **extra}
    )
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


@pytest.mark.asyncio
async def test_exam_patch_null_keeps_plain_columns_but_clears_the_topic(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "patch-null@example.com")
    exam = await _exam(
        client,
        grade="7",
        klasse="7a",
        topic="Optik",
        info_text="note",
        grading_key={"a": 1},
        name_line=True,
        mc_correction_hint=True,
    )
    url = f"{EXAMS}/{exam['id']}"
    nulls = dict.fromkeys(
        ("title", "latex_template", "grade", "klasse", "info_text", "grading_key", "name_line", "mc_correction_hint")
    )

    body = (await client.patch(url, json={**nulls, "topic": None})).json()
    assert (body["title"], body["grade"], body["klasse"]) == ("Original", "7", "7a")
    assert (body["info_text"], body["grading_key"], body["name_line"]) == ("note", {"a": 1}, True)
    assert body["mc_correction_hint"] is True
    assert body["topic"] is None  # null (or blank) clears the topic

    # Falsy values are values, and a field that is not sent stays as it was.
    body = (
        await client.patch(url, json={"info_text": "", "name_line": False, "grading_key": {}})
    ).json()
    assert (body["info_text"], body["name_line"], body["grading_key"]) == ("", False, {})
    assert (body["grade"], body["klasse"]) == ("7", "7a")


@pytest.mark.asyncio
async def test_exam_patch_clears_the_special_columns_only_when_sent(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "patch-special@example.com")
    notes = {"title": "Zusatz", "description": "", "min_height_cm": 2.0, "max_height_cm": 5.0}
    exam = await _exam(
        client,
        page_breaks=["a", "b"],
        extra_notes=notes,
    )
    url = f"{EXAMS}/{exam['id']}"

    untouched = (await client.patch(url, json={"nr": "2"})).json()
    # Older clients' breaks land on the first version (issues #339, #348).
    assert untouched["versions"][0]["page_breaks"] == ["a", "b"]
    # A client that omits `fill` (issue #228) keeps the rest-of-page area on.
    assert untouched["extra_notes"] == {**notes, "fill": True}

    heading_only = (await client.patch(url, json={"extra_notes": {**notes, "fill": False}})).json()
    assert heading_only["extra_notes"] == {**notes, "fill": False}

    cleared = (
        await client.patch(url, json={"page_breaks": [], "extra_notes": None})
    ).json()
    assert (cleared["versions"][0]["page_breaks"], cleared["extra_notes"]) == (None, None)


@pytest.mark.asyncio
async def test_exam_booklet_offset_round_trips_within_bounds(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "booklet-offset@example.com")
    exam = await _exam(client)
    url = f"{EXAMS}/{exam['id']}"
    assert exam["booklet_offset_mm"] == 0

    # Issue #228: the shift that centres imposed A3 sheets on an off-centre printer.
    body = (await client.patch(url, json={"booklet_offset_mm": -2.5})).json()
    assert body["booklet_offset_mm"] == -2.5
    assert (await client.patch(url, json={"booklet_offset_mm": 11})).status_code == 422


@pytest.mark.asyncio
async def test_exam_duplicate_copies_every_header_field(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "dup-fields@example.com")
    notes = {"title": "Zusatz", "description": "d", "min_height_cm": 2.0, "max_height_cm": 5.0}
    exam = await _exam(
        client,
        latex_template="\\documentclass{article}",
        testart="KA",
        grade="7",
        klasse="7a",
        datum="1.1.2026",
        duration_minutes=45,
        reading_minutes=5,
        nr="3",
        fach="Physik",
        topic="Optik",
        lehrernachname="Muster",
        info_text="note",
        grading_key={"a": [1, 2]},
        name_line=True,
        mc_correction_hint=True,
        extra_notes=notes,
    )
    resp = await client.post(f"{EXAMS}/{exam['id']}/duplicate", json={"retention_until": RETENTION})
    assert resp.status_code == 201, resp.text
    copy = resp.json()

    assert copy["id"] != exam["id"]
    assert copy["title"] == "Original (Kopie)"
    # Versions get fresh ids on purpose (a copy never shares them); everything else about them is copied.
    skipped = {"id", "title", "created_at", "updated_at", "exercises", "mc_groups", "versions"}
    assert {k: v for k, v in copy.items() if k not in skipped} == {
        k: v for k, v in exam.items() if k not in skipped
    }
    without_id = [{k: v for k, v in version.items() if k != "id"} for version in exam["versions"]]
    assert [{k: v for k, v in version.items() if k != "id"} for version in copy["versions"]] == without_id
    assert {v["id"] for v in copy["versions"]}.isdisjoint({v["id"] for v in exam["versions"]})


@pytest.mark.asyncio
async def test_exam_working_time_can_be_cleared(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "duration@example.com")
    exam = await _exam(client, duration_minutes=45)
    assert exam["duration_minutes"] == 45
    kept = await client.patch(f"{EXAMS}/{exam['id']}", json={"nr": "2"})
    assert kept.json()["duration_minutes"] == 45
    cleared = await client.patch(f"{EXAMS}/{exam['id']}", json={"duration_minutes": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["duration_minutes"] is None
    reading = await client.patch(f"{EXAMS}/{exam['id']}", json={"reading_minutes": 10})
    assert reading.json()["reading_minutes"] == 10
    cleared = await client.patch(f"{EXAMS}/{exam['id']}", json={"reading_minutes": None})
    assert cleared.json()["reading_minutes"] is None


@pytest.mark.asyncio
async def test_exam_embeds_exercises_without_share_state(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "embed@example.com")
    ex = (await client.post(EXERCISES, json={"name": "Aufgabe", "latex_body": "\\BE x"})).json()
    shared = await client.put(f"{EXERCISES}/{ex['id']}/sharing", json={"shared": True})
    assert shared.status_code == 200, shared.text
    assert shared.json()[0]["is_shared"] is True

    exam = await _exam(client, exercise_links=[{"exercise_id": ex["id"], "order_index": 4}])
    embedded = (await client.get(f"{EXAMS}/{exam['id']}")).json()["exercises"][0]
    assert (embedded["order_index"], embedded["mc_group_id"], embedded["sub_index"]) == (
        4,
        None,
        None,
    )
    assert (embedded["is_shared"], embedded["shared_at"]) == (False, None)
    assert embedded["copied_from_exercise_id"] is None
    listed = (await client.get(f"{EXAMS}/{exam['id']}/exercises")).json()
    assert listed == [embedded]


@pytest.mark.asyncio
async def test_exercise_patch_null_keeps_values_and_cascades_group_metadata(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "ex-patch@example.com")
    first = (
        await client.post(
            EXERCISES, json={"name": "Brüche", "latex_body": "\\BE a", "grade": "6"}
        )
    ).json()
    sister = (
        await client.post(
            f"{EXERCISES}/{first['id']}/new-variant",
            json={"latex_body": "\\BE b", "variant_key": "B"},
        )
    ).json()

    patched = await client.patch(
        f"{EXERCISES}/{first['id']}",
        json={"name": "Dezimalzahlen", "grade": None, "topic_tag": "Zahlen", "penalty": None},
    )
    assert patched.status_code == 200, patched.text
    assert (patched.json()["name"], patched.json()["grade"]) == ("Dezimalzahlen", "6")

    # The group and every variant follow the metadata; the other variant's content stays.
    other = (await client.get(f"{EXERCISES}/{sister['id']}")).json()
    assert (other["name"], other["topic_tag"], other["grade"]) == ("Dezimalzahlen", "Zahlen", "6")
    assert other["latex_body"] == "\\BE b"

    group = await client.patch(
        f"{EXERCISES}/groups/{first['exercise_group_id']}", json={"subject": "Mathe", "name": None}
    )
    assert group.status_code == 200, group.text
    assert (group.json()["name"], group.json()["subject"]) == ("Dezimalzahlen", "Mathe")
    assert (await client.get(f"{EXERCISES}/{sister['id']}")).json()["subject"] == "Mathe"
    missing = await client.patch(f"{EXERCISES}/groups/{uuid.uuid4()}", json={"name": "x"})
    assert missing.status_code == 404


async def _call(client: AsyncClient, method: str, url: str) -> Any:
    body = {"json": {"total_score": 1}} if method == "patch" else {}
    return await getattr(client, method)(url, **body)


@pytest.mark.asyncio
async def test_submission_routes_hide_foreign_and_deleted_submissions(
    client_factory, db: AsyncSession
) -> None:
    owner, other = await client_factory(2)
    await sign_in(owner, db, "sub-owner@example.com")
    await sign_in(other, db, "sub-other@example.com")
    exam = await _exam(owner)
    base = f"{EXAMS}/{exam['id']}/submissions"
    pseudonym = "a" * 64
    await owner.post(
        f"{EXAMS}/{exam['id']}/students",
        json={
            "pseudonym_hmac": pseudonym,
            "pii_ciphertext_b64": base64.b64encode(b"pii").decode(),
            "iv_b64": base64.b64encode(b"0" * 12).decode(),
            "encryption_salt_b64": base64.b64encode(b"1" * 16).decode(),
        },
    )
    # Without a scan the stored IV is empty: GET answers "" for it, the score route null.
    made = await owner.post(base, json={"pseudonym_hmac": pseudonym})
    assert made.status_code == 201, made.text
    sub_id = made.json()["id"]
    assert (made.json()["has_scan"], made.json()["scan_iv_b64"]) == (False, None)

    got = (await owner.get(f"{base}/{sub_id}")).json()
    assert (got["scan_iv_b64"], got["scan_ciphertext_b64"], got["has_scan"]) == ("", None, False)
    scored = await owner.patch(f"{base}/{sub_id}/score", json={"total_score": 7.5})
    assert scored.json()["total_score"] == 7.5
    assert scored.json()["scan_iv_b64"] is None

    foreign = f"{EXAMS}/{exam['id']}/submissions/{sub_id}"
    for method, url in (("get", foreign), ("patch", f"{foreign}/score"), ("delete", foreign)):
        resp = await _call(other, method, url)
        assert resp.status_code == 404, (method, resp.text)
        assert resp.headers.get("code") == "ERR_EXAM_NOT_FOUND"

    assert (await owner.delete(foreign)).status_code == 204
    for method, url in (
        ("get", foreign),
        ("patch", f"{foreign}/score"),
        ("delete", foreign),
        ("delete", f"{foreign}/grading"),
    ):
        resp = await _call(owner, method, url)
        assert resp.status_code == 404, (method, resp.text)
        assert resp.json()["detail"] == "Submission not found."


@pytest.mark.asyncio
async def test_resource_upload_size_rules_keep_their_codes(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "res-size@example.com")
    ex = (await client.post(EXERCISES, json={"name": "A", "latex_body": "\\BE x"})).json()
    url = f"{EXERCISES}/{ex['id']}/resources"

    empty = await client.post(url, json={"filename": "e.png", "content_b64": ""})
    assert empty.status_code == 400
    assert empty.headers["code"] == "ERR_UPLOAD_EMPTY"  # header only; detail text unchanged

    too_big = base64.b64encode(b"x" * (MAX_RESOURCE_BYTES + 1)).decode()
    big = await client.post(url, json={"filename": "big.png", "content_b64": too_big})
    assert big.status_code == 413
    assert big.headers["code"] == "ERR_PAYLOAD_TOO_LARGE"

    ok = await client.post(url, json={"filename": "ok.png", "content_b64": "aGk="})
    assert ok.status_code == 201, ok.text


def test_check_upload_rejects_empty_and_oversized_content() -> None:
    check_upload(b"x", 1, "The file")
    with pytest.raises(UploadRejected, match="The file is empty"):
        check_upload(b"", 1, "The file")
    with pytest.raises(UploadTooLarge, match="larger than 2 MB"):
        check_upload(b"x" * (2 * 1024 * 1024 + 1), 2 * 1024 * 1024, "The file")

    assert upload_http_error(UploadRejected("empty")).status_code == 400
    too_large = upload_http_error(UploadTooLarge("big"))
    assert (too_large.status_code, too_large.headers) == (413, {"code": "ERR_PAYLOAD_TOO_LARGE"})


def test_callers_keep_their_own_exception_types() -> None:
    with pytest.raises(LogoError):
        decode_logo("")
    too_big_logo = base64.b64encode(b"%PDF-" + b"x" * (2 * 1024 * 1024)).decode()
    with pytest.raises(LogoError, match="larger than 2 MB"):
        decode_logo(too_big_logo)
    with pytest.raises(ResourceError, match="'a.png' is empty"):
        validate_resource("a.png", b"")
    too_big_resource = b"x" * (MAX_RESOURCE_BYTES + 1)
    with pytest.raises(ResourceError, match="'a.png' is larger than 5 MB"):
        validate_resource("a.png", too_big_resource)


@pytest.mark.asyncio
async def test_exam_step_checks_stay_unless_sent_and_clear_on_empty(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "step-checks@example.com")
    exam = await _exam(client)
    url = f"{EXAMS}/{exam['id']}"
    checks = {"print": {"exam": {"at": "2026-11-04", "stamp": "abc"}}}

    saved = (await client.patch(url, json={"step_checks": checks})).json()
    assert saved["step_checks"] == checks
    assert (await client.patch(url, json={"nr": "2"})).json()["step_checks"] == checks
    assert (await client.patch(url, json={"step_checks": {}})).json()["step_checks"] is None


@pytest.mark.asyncio
async def test_exam_digital_grading_switch_round_trips(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "digital-grading@example.com")
    exam = await _exam(client)
    assert (exam["digital_grading"], exam["results_qr_box"]) == (True, False)

    # Issue #228: an exam graded outside Examance prints no scan aids.
    url = f"{EXAMS}/{exam['id']}"
    body = (await client.patch(url, json={"digital_grading": False, "results_qr_box": True})).json()
    assert (body["digital_grading"], body["results_qr_box"]) == (False, True)


@pytest.mark.asyncio
async def test_exam_scan_aid_switches_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "scan-aids@example.com")
    exam = await _exam(client)
    assert (exam["cut_corner"], exam["fold_strip"]) == (True, True)

    # Issue #272: the cut corner and the fold strip are switched one by one.
    url = f"{EXAMS}/{exam['id']}"
    body = (await client.patch(url, json={"cut_corner": False})).json()
    assert (body["cut_corner"], body["fold_strip"]) == (False, True)
    assert (await client.patch(url, json={"nr": "2"})).json()["cut_corner"] is False


@pytest.mark.asyncio
async def test_exam_dotted_paper_and_fields_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "dotted@example.com")
    exam = await _exam(client)
    assert (exam["paper_style"], exam["dotted_fields"]) == ("empty", False)

    # Issue #314: dotted writing paper and dotted answer fields are set independently.
    url = f"{EXAMS}/{exam['id']}"
    body = (await client.patch(url, json={"paper_style": "dotted", "dotted_fields": True})).json()
    assert (body["paper_style"], body["dotted_fields"]) == ("dotted", True)
    assert (await client.patch(url, json={"nr": "2"})).json()["dotted_fields"] is True
    assert (await client.patch(url, json={"paper_style": "zigzag"})).status_code == 422


@pytest.mark.asyncio
async def test_exam_font_size_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "fontsize@example.com")
    exam = await _exam(client)
    assert exam["font_size"] == 10

    # Issue #402: only the article class sizes; another edit keeps the stored size.
    url = f"{EXAMS}/{exam['id']}"
    assert (await client.patch(url, json={"font_size": 12})).json()["font_size"] == 12
    assert (await client.patch(url, json={"nr": "2"})).json()["font_size"] == 12
    assert (await client.patch(url, json={"font_size": 14})).status_code == 422


def _db_scopes(dependant: Dependant) -> list[str | None]:
    found: list[str | None] = []
    for sub in dependant.dependencies:
        if sub.call is get_db:
            found.append(sub.scope)
        found.extend(_db_scopes(sub))
    return found


def _api_routes(routes: list[Any]) -> list[APIRoute]:
    found: list[APIRoute] = []
    for route in routes:
        if isinstance(route, APIRoute):
            found.append(route)
        inner = getattr(route, "original_router", None)  # FastAPI wraps included routers
        if inner is not None:
            found.extend(_api_routes(list(inner.routes)))
    return found


def test_every_route_commits_before_the_response_is_sent() -> None:
    """A request-scoped get_db commits after the response went out, so a failed commit would reach the client as success."""
    scopes = [s for r in _api_routes(list(app.routes)) for s in _db_scopes(r.dependant)]
    assert len(scopes) > 50
    assert set(scopes) == {"function"}


@pytest.mark.asyncio
async def test_a_failed_commit_answers_an_error_not_success(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The exam create route relies on get_db's commit; when it fails the client must not see 201."""
    await sign_in(client, db, "commit-fails@example.com")

    monkeypatch.setattr(AsyncSession, "commit", AsyncMock(side_effect=RuntimeError("commit failed")))
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(
        transport=transport, base_url=str(client.base_url), cookies=client.cookies,
        headers=client.headers,
    ) as raw:
        resp = await raw.post(EXAMS, json={"title": "Lost", "retention_until": RETENTION})
    assert resp.status_code == 500


@pytest.mark.asyncio
async def test_exam_latex_titles_round_trip(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "latextitles@example.com")
    exam = await _exam(client)
    # Issue #470: printed titles and header fields are plain text unless the teacher opts in.
    assert exam["latex_titles"] is False
    url = f"{EXAMS}/{exam['id']}"
    assert (await client.patch(url, json={"latex_titles": True})).json()["latex_titles"] is True
    assert (await client.patch(url, json={"nr": "2"})).json()["latex_titles"] is True
