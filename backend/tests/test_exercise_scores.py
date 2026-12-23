"""Per-exercise score endpoints. The behaviour under test is mostly *not* failing: bulk writes must be replayable and clearing a missing score a no-op, since offline-queue flushes and grid keystrokes would otherwise surface a 409 or 404 as a modal."""
from __future__ import annotations

import base64
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exam_exercise import ExamExercise
from app.models.exercise import Exercise
from app.models.exercise_score import ExerciseScore
from app.models.student_identity import StudentIdentity
from app.routers import exercise_scores, students

from .factors import sign_in

pytestmark = pytest.mark.asyncio

IV_B64 = base64.b64encode(b"123456789012").decode()


async def _exam_with_submission(
    client: AsyncClient, db: AsyncSession, email: str
) -> tuple[str, str, str]:
    """Returns (exam_id, exercise_id, submission_id) wired together."""
    await sign_in(client, db, email)

    ex_resp = await client.post(
        "/api/v1/exercises",
        json={"name": "Aufgabe 1", "latex_body": "\\Loesung{42}", "max_points": 5},
    )
    assert ex_resp.status_code == 201, ex_resp.text
    exercise_id = ex_resp.json()["id"]

    exam_resp = await client.post(
        "/api/v1/exams",
        json={
            "title": "Schulaufgabe",
            "retention_until": "2027-12-31",
            "exercise_links": [{"exercise_id": exercise_id, "order_index": 1}],
        },
    )
    assert exam_resp.status_code == 201, exam_resp.text
    exam_id = exam_resp.json()["id"]

    pseudonym_hmac = "a" * 64
    st_resp = await client.post(
        f"/api/v1/exams/{exam_id}/students",
        json={
            "pseudonym_hmac": pseudonym_hmac,
            "pii_ciphertext_b64": base64.b64encode(b"EncryptedPII").decode(),
            "iv_b64": IV_B64,
            "encryption_salt_b64": base64.b64encode(b"1234567890123456").decode(),
        },
    )
    assert st_resp.status_code == 201, st_resp.text

    sub_resp = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": pseudonym_hmac,
            "scan_ciphertext_b64": base64.b64encode(b"EncryptedScan").decode(),
            "scan_iv_b64": IV_B64,
        },
    )
    assert sub_resp.status_code == 201, sub_resp.text
    return exam_id, exercise_id, sub_resp.json()["id"]


async def test_bulk_put_is_idempotent(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-idempotent@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    body = {
        "scores": [
            {
                "exercise_id": exercise_id,
                "payload_ciphertext_b64": base64.b64encode(b"sealed-score").decode(),
                "payload_iv_b64": IV_B64,
            }
        ]
    }

    first = await client.put(url, json=body)
    assert first.status_code == 200, first.text
    assert len(first.json()) == 1
    first_row_id = first.json()[0]["id"]

    # Replaying the same write — an offline-queue flush, a retried autosave — must update in place, not answer 409 the way the create-only POSTs do.
    second = await client.put(url, json=body)
    assert second.status_code == 200, second.text
    assert len(second.json()) == 1
    assert second.json()[0]["id"] == first_row_id


async def test_put_ignores_a_stale_client_id_for_an_existing_pair(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-staleid@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"

    created = await client.put(
        url, json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]}
    )
    row_id = created.json()[0]["id"]

    # The row's identity is (submission, exercise). A different client-supplied id for the same pair updates that row rather than colliding.
    replayed = await client.put(
        url,
        json={
            "scores": [
                {
                    "id": "11111111-1111-4111-8111-111111111111",
                    "exercise_id": exercise_id,
                    "payload_iv_b64": IV_B64,
                }
            ]
        },
    )
    assert replayed.status_code == 200, replayed.text
    assert len(replayed.json()) == 1
    assert replayed.json()[0]["id"] == row_id


async def test_put_ignores_a_client_id_of_another_row(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-takenid@example.com"
    )
    other = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": "a" * 64,
            "scan_ciphertext_b64": base64.b64encode(b"EncryptedScan2").decode(),
            "scan_iv_b64": IV_B64,
        },
    )
    assert other.status_code == 201, other.text
    item = {"exercise_id": exercise_id, "payload_iv_b64": IV_B64}
    first = await client.put(
        f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores", json={"scores": [item]}
    )
    taken_id = first.json()[0]["id"]

    # Reusing another row's id for a new row used to fail the primary key as a 500.
    second = await client.put(
        f"/api/v1/exams/{exam_id}/submissions/{other.json()['id']}/scores",
        json={"scores": [{**item, "id": taken_id}]},
    )
    assert second.status_code == 200, second.text
    assert second.json()[0]["id"] != taken_id


async def test_racing_first_put_updates_the_winner(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-race@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    item = {"exercise_id": exercise_id, "payload_iv_b64": IV_B64}
    won = await client.put(
        url, json={"scores": [{**item, "payload_ciphertext_b64": base64.b64encode(b"winner").decode()}]}
    )
    assert won.status_code == 200, won.text

    real = exercise_scores._stored

    async def blind(
        session: AsyncSession, submission_id: uuid.UUID, exercise_ids: set[uuid.UUID], lock: bool
    ) -> dict[uuid.UUID, ExerciseScore]:
        await real(session, submission_id, set(), lock)
        return {}

    # The pre-read misses the row a concurrent first PUT has just inserted.
    monkeypatch.setattr(exercise_scores, "_stored", blind)
    late = await client.put(
        url, json={"scores": [{**item, "payload_ciphertext_b64": base64.b64encode(b"late").decode()}]}
    )
    assert late.status_code == 200, late.text
    assert [row["id"] for row in late.json()] == [won.json()[0]["id"]]
    assert base64.b64decode(late.json()[0]["payload_ciphertext_b64"]) == b"late"


async def test_racing_first_student_upload_updates_the_winner(
    client: AsyncClient, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    exam_id, _, _ = await _exam_with_submission(client, db, "students-race@example.com")

    real = students._stored

    async def blind(session: AsyncSession, key: tuple[str, uuid.UUID]) -> StudentIdentity | None:
        await real(session, ("b" * 64, key[1]))
        return None

    # The pre-read misses the identity a concurrent first upload has just inserted.
    monkeypatch.setattr(students, "_stored", blind)
    resp = await client.post(
        f"/api/v1/exams/{exam_id}/students",
        json={
            "pseudonym_hmac": "a" * 64,
            "pii_ciphertext_b64": base64.b64encode(b"LatePII").decode(),
            "iv_b64": IV_B64,
            "encryption_salt_b64": base64.b64encode(b"1234567890123456").decode(),
        },
    )
    assert resp.status_code == 201, resp.text
    stored = await db.get(StudentIdentity, ("a" * 64, uuid.UUID(exam_id)))
    assert stored is not None
    assert stored.pii_ciphertext == b"LatePII"


async def test_put_with_a_repeated_exercise_stores_one_row(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-duplicate@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    first = base64.b64encode(b"first").decode()
    last = base64.b64encode(b"last").decode()

    # Two items for the same exercise used to insert twice and fail the unique pair as a 500.
    resp = await client.put(
        url,
        json={
            "scores": [
                {"exercise_id": exercise_id, "payload_ciphertext_b64": ct, "payload_iv_b64": IV_B64}
                for ct in (first, last)
            ]
        },
    )
    assert resp.status_code == 200, resp.text
    assert len(resp.json()) == 1
    assert resp.json()[0]["payload_ciphertext_b64"] == last


async def test_put_rejects_one_score_id_on_two_exercises(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-sameid@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    shared_id = str(uuid.uuid4())

    # Two new rows with one primary key would fail at flush as a 500.
    clash = await client.put(
        url,
        json={
            "scores": [
                {"id": shared_id, "exercise_id": exercise_id, "payload_iv_b64": IV_B64},
                {"id": shared_id, "exercise_id": str(uuid.uuid4()), "payload_iv_b64": IV_B64},
            ]
        },
    )
    assert clash.status_code == 422

    # The same item sent twice is still a harmless repeat of one exercise.
    item = {"id": shared_id, "exercise_id": exercise_id, "payload_iv_b64": IV_B64}
    repeat = await client.put(url, json={"scores": [item, item]})
    assert repeat.status_code == 200, repeat.text
    assert len(repeat.json()) == 1


async def test_put_accepts_a_legacy_exam_that_links_by_exam_id(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-legacy@example.com"
    )
    # A legacy exam owns its exercise through `exercise.exam_id` and has no junction rows.
    await db.execute(delete(ExamExercise).where(ExamExercise.exam_id == uuid.UUID(exam_id)))
    await db.execute(
        update(Exercise)
        .where(Exercise.id == uuid.UUID(exercise_id))
        .values(exam_id=uuid.UUID(exam_id))
    )
    await db.commit()

    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    saved = await client.put(
        url, json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]}
    )
    assert saved.status_code == 200, saved.text
    assert [row["exercise_id"] for row in saved.json()] == [exercise_id]

    stray = await client.put(
        url, json={"scores": [{"exercise_id": str(uuid.uuid4()), "payload_iv_b64": IV_B64}]}
    )
    assert stray.status_code == 404


async def test_put_rejects_an_exercise_outside_the_exam(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, _exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-unlinked@example.com"
    )
    stray = await client.post(
        "/api/v1/exercises", json={"name": "Elsewhere", "latex_body": "x", "max_points": 1}
    )
    stray_id = stray.json()["id"]

    resp = await client.put(
        f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores",
        json={"scores": [{"exercise_id": stray_id, "payload_iv_b64": IV_B64}]},
    )
    assert resp.status_code == 404


async def test_delete_is_idempotent(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-delete@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    await client.put(url, json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]})

    assert (await client.delete(f"{url}/{exercise_id}")).status_code == 204
    # Clearing an already-clear score is the requested state, not an error: the grading grid fires this on every cleared input.
    assert (await client.delete(f"{url}/{exercise_id}")).status_code == 204
    assert (await client.get(url)).json() == []


async def test_clear_grading_also_drops_per_exercise_scores(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-cleargrading@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    await client.put(url, json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]})

    cleared = await client.delete(f"/api/v1/exams/{exam_id}/submissions/{sub_id}/grading")
    assert cleared.status_code == 204
    assert (await client.get(url)).json() == []


async def test_exam_wide_read_returns_every_submissions_scores(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-examwide@example.com"
    )
    await client.put(
        f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores",
        json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]},
    )

    resp = await client.get(f"/api/v1/exams/{exam_id}/scores")
    assert resp.status_code == 200, resp.text
    assert len(resp.json()) == 1
    assert resp.json()[0]["submission_id"] == sub_id


async def test_another_teacher_cannot_reach_the_scores(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-owner@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    await client.put(url, json={"scores": [{"exercise_id": exercise_id, "payload_iv_b64": IV_B64}]})

    client.cookies.clear()
    await sign_in(client, db, "scores-intruder@example.com")

    # The same 404 as for a missing exam, never leaking whether it exists.
    assert (await client.get(url)).status_code == 404
    assert (await client.get(f"/api/v1/exams/{exam_id}/scores")).status_code == 404
    assert (
        await client.put(url, json={"scores": [{"exercise_id": exercise_id}]})
    ).status_code == 404


OTHER_IV_B64 = base64.b64encode(b"abcdefghijkl").decode()


def _row(exercise_id: str, sealed: bytes, iv_b64: str, **extra: object) -> dict[str, object]:
    return {
        "exercise_id": exercise_id,
        "payload_ciphertext_b64": base64.b64encode(sealed).decode(),
        "payload_iv_b64": iv_b64,
        **extra,
    }


async def test_put_with_the_read_iv_writes_the_row(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-precondition-match@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    # Nothing stored yet: null is the version the writer read.
    first = await client.put(
        url, json={"scores": [_row(exercise_id, b"agent-1", IV_B64, if_payload_iv_b64=None)]}
    )
    assert first.status_code == 200, first.text

    second = await client.put(
        url,
        json={"scores": [_row(exercise_id, b"agent-2", OTHER_IV_B64, if_payload_iv_b64=IV_B64)]},
    )
    assert second.status_code == 200, second.text
    assert second.json()[0]["payload_iv_b64"] == OTHER_IV_B64


async def test_put_with_a_stale_iv_writes_nothing(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-precondition-stale@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    teacher = await client.put(url, json={"scores": [_row(exercise_id, b"teacher", IV_B64)]})
    assert teacher.status_code == 200, teacher.text

    # The agent read the row before the teacher saved (no row then, or another IV).
    for expected in (None, OTHER_IV_B64):
        row = _row(exercise_id, b"agent", OTHER_IV_B64, if_payload_iv_b64=expected)
        stale = await client.put(url, json={"scores": [row]})
        assert stale.status_code == 412, stale.text
        assert stale.headers["code"] == "ERR_SCORES_CHANGED"
        assert stale.json()["detail"]["exercise_ids"] == [exercise_id]

    stored = (await client.get(url)).json()
    assert stored[0]["payload_ciphertext_b64"] == base64.b64encode(b"teacher").decode()


async def test_the_same_put_twice_is_no_change(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-precondition-repeat@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    body = {"scores": [_row(exercise_id, b"points", IV_B64, if_payload_iv_b64=None)]}
    # The answer to the first one was lost, so the app sends it again.
    for _ in range(2):
        assert (await client.put(url, json=body)).status_code == 200


async def test_a_row_expected_empty_is_only_compared(client: AsyncClient, db: AsyncSession) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-precondition-compare@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    compare = {"scores": [{"exercise_id": exercise_id, "if_payload_iv_b64": None}]}
    empty = await client.put(url, json=compare)
    assert (empty.status_code, empty.json()) == (200, [])

    stored = (await client.put(url, json={"scores": [_row(exercise_id, b"points", IV_B64)]})).json()
    refused = await client.put(url, json=compare)
    assert (refused.status_code, refused.headers["code"]) == (412, "ERR_SCORES_CHANGED")
    assert (await client.get(url)).json() == stored


async def test_put_without_an_iv_overwrites_as_before(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, exercise_id, sub_id = await _exam_with_submission(
        client, db, "scores-precondition-absent@example.com"
    )
    url = f"/api/v1/exams/{exam_id}/submissions/{sub_id}/scores"
    first = await client.put(url, json={"scores": [_row(exercise_id, b"one", IV_B64)]})
    assert first.status_code == 200, first.text

    second = await client.put(url, json={"scores": [_row(exercise_id, b"two", OTHER_IV_B64)]})
    assert second.status_code == 200, second.text
    assert second.json()[0]["payload_iv_b64"] == OTHER_IV_B64
