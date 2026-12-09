"""The exam overview list (issue #414): exams without LaTeX and exercises, with grouped counts that match the client's sidebar."""
from __future__ import annotations

import base64
import os
import secrets
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.result_share import ResultShare, ResultShareReview
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity

from .factors import sign_in

EXAMS = "/api/v1/exams"
RETENTION = (date.today() + timedelta(days=30)).isoformat()


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


async def _exercise(client: AsyncClient, name: str) -> str:
    resp = await client.post("/api/v1/exercises", json={"name": name, "latex_body": "\\BE"})
    assert resp.status_code == 201, resp.text
    return str(resp.json()["id"])


async def _submission(client: AsyncClient, exam_id: str, **extra: Any) -> str:
    body = {
        "pseudonym_hmac": secrets.token_hex(32),
        "scan_ciphertext_b64": _b64(b"scan"),
        "scan_iv_b64": _b64(os.urandom(12)),
        **extra,
    }
    resp = await client.post(f"{EXAMS}/{exam_id}/submissions", json=body)
    assert resp.status_code == 201, resp.text
    return str(resp.json()["id"])


def _share_with_review(
    teacher_id: uuid.UUID,
    exam_id: uuid.UUID,
    student: str,
    *,
    expires_in: timedelta = timedelta(days=7),
    replied: bool = False,
    complete: bool | None = None,
    review: bool = True,
) -> list[ResultShare | ResultShareReview]:
    now = datetime.now(UTC)
    share = ResultShare(
        id=uuid.uuid4(),
        teacher_id=teacher_id,
        exam_id=exam_id,
        student_key=student,
        lookup_hash=secrets.token_hex(32),
        factor="none",
        iv=os.urandom(12),
        ciphertext=b"sealed",
        size=6,
        expires_at=now + expires_in,
    )
    if not review:
        return [share]
    return [
        share,
        ResultShareReview(
            share_id=share.id,
            teacher_id=teacher_id,
            exam_id=exam_id,
            student_key=student,
            submitted_at=now,
            replied_at=now if replied else None,
            reply_complete=complete,
        ),
    ]


@pytest.mark.asyncio
async def test_summaries_carry_counts_and_no_heavy_fields(client: AsyncClient, db: AsyncSession) -> None:
    teacher = await sign_in(client, db, "summaries@example.com")
    ex, alt = await _exercise(client, "Eins"), await _exercise(client, "Zwei")
    exam = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()
    exam_id = exam["id"]
    a = {"id": str(uuid.uuid4()), "label": "A", "kind": "group", "order_index": 0}
    b = {"id": str(uuid.uuid4()), "label": "B", "kind": "group", "order_index": 1}
    patched = await client.patch(
        f"{EXAMS}/{exam_id}",
        json={
            "versions": [a, b],
            "exercise_links": [
                {"exercise_id": ex, "version_id": a["id"], "order_index": 1},
                {"exercise_id": ex, "version_id": b["id"], "order_index": 1},
                {"exercise_id": alt, "version_id": b["id"], "order_index": 2},
            ],
        },
    )
    assert patched.status_code == 200, patched.text
    empty = (await client.post(EXAMS, json={"title": "Leer", "retention_until": RETENTION})).json()

    await _submission(client, exam_id, total_score=7.5)
    await _submission(client, exam_id)
    deleted = await _submission(client, exam_id, total_score=3)
    await db.execute(
        update(ScanSubmission).where(ScanSubmission.id == uuid.UUID(deleted)).values(deleted_at=datetime.now(UTC))
    )
    # A student without a submission counts; a soft-deleted one does not.
    exam_uuid = uuid.UUID(exam_id)
    for hmac, gone in ((secrets.token_hex(32), None), (secrets.token_hex(32), datetime.now(UTC))):
        db.add(
            StudentIdentity(
                pseudonym_hmac=hmac,
                exam_id=exam_uuid,
                pii_ciphertext=b"\x00",
                iv=b"\x00" * 12,
                encryption_salt=b"\x00" * 16,
                deleted_at=gone,
            )
        )
    rows: list[ResultShare | ResultShareReview] = [
        *_share_with_review(teacher.id, exam_uuid, "a" * 64),  # open
        *_share_with_review(teacher.id, exam_uuid, "b" * 64, replied=True, complete=False),  # partly answered: open
        *_share_with_review(teacher.id, exam_uuid, "c" * 64, replied=True, complete=True),
        *_share_with_review(teacher.id, exam_uuid, "d" * 64, replied=True, complete=None),  # before the flag: answered
        *_share_with_review(teacher.id, exam_uuid, "e" * 64, expires_in=timedelta(minutes=-1)),  # expired link
        *_share_with_review(teacher.id, exam_uuid, "f" * 64, review=False),
    ]
    # Shares first: the reviews reference them.
    db.add_all([r for r in rows if isinstance(r, ResultShare)])
    await db.flush()
    db.add_all([r for r in rows if isinstance(r, ResultShareReview)])
    await db.commit()

    resp = await client.get(f"{EXAMS}/summaries")
    assert resp.status_code == 200, resp.text
    by_id = {row["id"]: row for row in resp.json()}
    assert set(by_id) == {exam_id, empty["id"]}
    row = by_id[exam_id]
    assert not {"latex_template", "exercises", "mc_groups"} & row.keys()
    assert [v["label"] for v in row["versions"]] == ["A", "B"]
    assert row["title"] == "SA"
    assert row["pseudonym_version"] == exam["pseudonym_version"]
    # Exercise "Eins" sits in both groups and counts once; three placeholder identities from uploads plus one live extra.
    assert (row["exercise_count"], row["submission_count"], row["graded_count"]) == (2, 2, 1)
    assert row["student_count"] == 4
    assert row["open_objection_count"] == 2
    # Only "d" (live, replied without the flag) needs the browser's judgement; the expired "e" is gone from the link.
    assert row["unflagged_reply_count"] == 1
    zero = by_id[empty["id"]]
    assert (zero["exercise_count"], zero["student_count"], zero["submission_count"]) == (0, 0, 0)
    assert (zero["graded_count"], zero["open_objection_count"]) == (0, 0)
    assert (zero["avg_score"], zero["review_record_count"], zero["unflagged_reply_count"]) == (None, 0, 0)

    # The full list keeps its shape; the filters apply to both.
    assert "latex_template" in (await client.get(EXAMS)).json()[0]
    filtered = (await client.get(f"{EXAMS}/summaries", params={"search": "Leer"})).json()
    assert [r["id"] for r in filtered] == [empty["id"]]

    # Another teacher sees none of it.
    await sign_in(client, db, "summaries-other@example.com")
    assert (await client.get(f"{EXAMS}/summaries")).json() == []


@pytest.mark.asyncio
async def test_summaries_average_and_review_records(client: AsyncClient, db: AsyncSession) -> None:
    """The list card's average (#414 regression: always empty in all-server mode) and the kept-objection signal."""
    await sign_in(client, db, "summaries-avg@example.com")
    exam_id = (await client.post(EXAMS, json={"title": "SA", "retention_until": RETENTION})).json()["id"]
    first = await _submission(client, exam_id, total_score=7.5)
    await _submission(client, exam_id, total_score=4)
    await _submission(client, exam_id)  # ungraded: not in the average
    gone = await _submission(client, exam_id, total_score=20)
    sealed = {"payload_ciphertext_b64": _b64(b"sealed"), "payload_iv_b64": _b64(os.urandom(12))}
    for sub in (first, gone):
        put = await client.put(f"{EXAMS}/{exam_id}/submissions/{sub}/grading-review", json=sealed)
        assert put.status_code == 200, put.text
    await db.execute(
        update(ScanSubmission).where(ScanSubmission.id == uuid.UUID(gone)).values(deleted_at=datetime.now(UTC))
    )
    await db.commit()

    row = (await client.get(f"{EXAMS}/summaries")).json()[0]
    # Unrounded mean of the live graded ones; the client rounds like its local average.
    assert row["avg_score"] == pytest.approx(5.75)
    assert (row["submission_count"], row["graded_count"]) == (3, 2)
    # One record per submission: the join does not double the counts, and a deleted submission's record is left out.
    assert row["review_record_count"] == 1
