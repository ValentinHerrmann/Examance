"""Unit tests for /api/v1/user endpoints (student data purge)."""
from __future__ import annotations

import base64
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent_token import AgentToken
from app.models.exam import Exam
from app.models.exercise import Exercise
from app.models.layout_report import LayoutReport
from app.models.refresh_token import RefreshToken
from app.models.scan_submission import ScanSubmission
from app.models.student_identity import StudentIdentity
from app.models.teacher import Teacher
from app.models.webauthn_credential import WebAuthnCredential
from app.services.account_export import EXAM_NOT_EXPORTED, EXERCISE_NOT_EXPORTED
from tests.test_api import _create_teacher_and_login


@pytest.mark.asyncio
async def test_purge_student_data(client: AsyncClient, db: AsyncSession) -> None:
    await _create_teacher_and_login(client, db, "purgeteacher@example.com")

    # 1. Create exam
    e_resp = await client.post(
        "/api/v1/exams",
        json={"title": "Purge Test Exam", "retention_until": "2027-12-31"},
    )
    assert e_resp.status_code == 201
    exam_id = e_resp.json()["id"]

    # 2. Add student identity & submission
    pseudo_hmac = "b" * 64
    st_resp = await client.post(
        f"/api/v1/exams/{exam_id}/students",
        json={
            "pseudonym_hmac": pseudo_hmac,
            "pii_ciphertext_b64": base64.b64encode(b"PII").decode(),
            "iv_b64": base64.b64encode(b"123456789012").decode(),
            "encryption_salt_b64": base64.b64encode(b"1234567890123456").decode(),
        },
    )
    assert st_resp.status_code == 201

    sub_resp = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={
            "pseudonym_hmac": pseudo_hmac,
            "scan_ciphertext_b64": base64.b64encode(b"Scan").decode(),
            "scan_iv_b64": base64.b64encode(b"123456789012").decode(),
            "total_score": 90.0,
        },
    )
    assert sub_resp.status_code == 201

    # 3. Call purge endpoint
    purge_resp = await client.post("/api/v1/user/purge-server-student-data")
    assert purge_resp.status_code == 200
    purge_body = purge_resp.json()
    assert purge_body["status"] == "ok"
    assert purge_body["purged_student_identities"] == 1
    assert purge_body["purged_submissions"] == 1
    expected_retention = (date.today() + timedelta(days=7)).isoformat()
    assert purge_body["retention_until"] == expected_retention

    # Verify student identity & submission are soft-deleted with retention date
    st_row = (await db.execute(select(StudentIdentity).where(StudentIdentity.pseudonym_hmac == pseudo_hmac))).scalar_one()
    assert st_row.deleted_at is not None
    assert st_row.retention_until == date.today() + timedelta(days=7)

    sub_row = (await db.execute(select(ScanSubmission).where(ScanSubmission.pseudonym_hmac == pseudo_hmac))).scalar_one()
    assert sub_row.deleted_at is not None
    assert sub_row.retention_until == date.today() + timedelta(days=7)


def _student_payload(pseudonym: str, pii: bytes) -> dict[str, str]:
    return {
        "pseudonym_hmac": pseudonym,
        "pii_ciphertext_b64": base64.b64encode(pii).decode(),
        "iv_b64": base64.b64encode(b"\x01" * 12).decode(),
        "encryption_salt_b64": base64.b64encode(b"\x02" * 16).decode(),
    }


async def _purged_exam(client: AsyncClient, db: AsyncSession) -> tuple[str, str, str]:
    """An exam whose one identity and submission were purged (soft-deleted) from the server."""
    await _create_teacher_and_login(client, db, f"upsert-{uuid.uuid4().hex[:8]}@example.com")
    exam = await client.post(
        "/api/v1/exams", json={"title": "Upsert after purge", "retention_until": "2027-12-31"}
    )
    assert exam.status_code == 201, exam.text
    exam_id = exam.json()["id"]
    pseudonym = uuid.uuid4().hex * 2
    submission_id = str(uuid.uuid4())
    student = await client.post(
        f"/api/v1/exams/{exam_id}/students", json=_student_payload(pseudonym, b"old PII")
    )
    assert student.status_code == 201, student.text
    submission = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={"id": submission_id, "pseudonym_hmac": pseudonym, "total_score": 3.0},
    )
    assert submission.status_code == 201, submission.text
    assert (await client.post("/api/v1/user/purge-server-student-data")).status_code == 200
    return exam_id, pseudonym, submission_id


@pytest.mark.asyncio
async def test_soft_deleted_identities_are_not_listed(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, _, _ = await _purged_exam(client, db)

    listed = await client.get(f"/api/v1/exams/{exam_id}/students")
    assert listed.status_code == 200
    assert listed.json() == []


@pytest.mark.asyncio
async def test_upserts_onto_soft_deleted_rows_make_them_live_again(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, pseudonym, submission_id = await _purged_exam(client, db)

    student = await client.post(
        f"/api/v1/exams/{exam_id}/students", json=_student_payload(pseudonym, b"new PII")
    )
    assert student.status_code == 201, student.text
    submission = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={"id": submission_id, "pseudonym_hmac": pseudonym, "total_score": 4.0},
    )
    assert submission.status_code == 201, submission.text

    # Moving results back to the server verifies by listing them.
    assert len((await client.get(f"/api/v1/exams/{exam_id}/students")).json()) == 1
    assert len((await client.get(f"/api/v1/exams/{exam_id}/submissions")).json()) == 1

    db.expire_all()
    identity = (
        await db.execute(select(StudentIdentity).where(StudentIdentity.pseudonym_hmac == pseudonym))
    ).scalar_one()
    sub_row = await db.get(ScanSubmission, uuid.UUID(submission_id))
    assert sub_row is not None
    for row in (identity, sub_row):
        assert row.deleted_at is None
        assert row.retention_until is None
    assert identity.pii_ciphertext == b"new PII"
    assert sub_row.total_score == 4.0


@pytest.mark.asyncio
async def test_submission_upload_never_revives_deleted_pii(
    client: AsyncClient, db: AsyncSession
) -> None:
    exam_id, pseudonym, submission_id = await _purged_exam(client, db)

    submission = await client.post(
        f"/api/v1/exams/{exam_id}/submissions",
        json={"id": submission_id, "pseudonym_hmac": pseudonym},
    )
    assert submission.status_code == 201, submission.text

    db.expire_all()
    identity = (
        await db.execute(select(StudentIdentity).where(StudentIdentity.pseudonym_hmac == pseudonym))
    ).scalar_one()
    # Live again (its erasure would take the submission along), but only as the placeholder.
    assert identity.deleted_at is None
    assert identity.retention_until is None
    assert identity.pii_ciphertext == b"\x00"


@pytest.mark.asyncio
async def test_account_export_shape(client: AsyncClient, db: AsyncSession) -> None:
    await _create_teacher_and_login(client, db, "exportshape@example.com")
    created = await client.post(
        "/api/v1/exams",
        json={"title": "Exported", "retention_until": "2027-12-31", "topic": "Optik"},
    )
    exam_id = created.json()["id"]
    course_id = "5f0c2d3e-0000-4000-8000-000000000374"
    course = await client.post("/api/v1/courses", json={"id": course_id, "title": "10a"})
    assert course.status_code == 201, course.text

    first = (await client.get("/api/v1/user/me/export")).json()
    # Only the course's own labels; sealed details and students are exported by the client.
    assert first["courses"] == [
        {
            "id": course_id,
            "title": "10a",
            "archived_at": None,
            "created_at": first["courses"][0]["created_at"],
        }
    ]
    assert set(first) == {
        "generated_at",
        "courses",
        "account",
        "exams",
        "exercises",
        "layout_reports",
        "sign_in",
        "shared_exercises",
        "criterion_sheets",
        "contributions_submitted",
        "exam_contributions_submitted",
        "exam_statistics",
        "audit_log",
    }
    assert set(first["account"]) == {
        "id",
        "email",
        "role",
        "created_at",
        "approved_at",
        "registration_note",
        "storage_mode",
        "features",
        "sharing_paused",
        "share_new_exercises",
        "share_new_exams",
        "review_mail",
        "grading_controls_side",
        "grading_scratch_out",
        "preview_drawn_pages",
        "roster_reminder_months",
        "exam_logo",
        "latex_packages",
        "latex_all_subject_packages",
        "layout_templates",
        "room_layouts",
        "blocked_modules",
        "module_choices",
    }
    (exam,) = [e for e in first["exams"] if e["id"] == exam_id]
    assert exam["retention_until"] == "2027-12-31"
    assert exam["deleted_at"] is None
    assert exam["created_at"].startswith("20")
    assert exam["logo"] == {"mode": "account"}
    # The export's own audit entry is written after reading, so it shows from the next one on.
    assert "EXPORT" not in [entry["action"] for entry in first["audit_log"]]
    second = (await client.get("/api/v1/user/me/export")).json()
    assert [entry["action"] for entry in second["audit_log"]].count("EXPORT") == 1


@pytest.mark.asyncio
async def test_account_export_holds_every_exam_and_exercise_field(client: AsyncClient, db: AsyncSession) -> None:
    """Every column is either in the export or on the list of what stays out."""
    await _create_teacher_and_login(client, db, "exportfull@example.com")
    header = {"lehrernachname": "Muster", "testart": "Schulaufgabe", "nr": "2", "info_text": "Ruhe", "course": "10a"}
    exam = await client.post("/api/v1/exams", json={"title": "Full", "retention_until": "2027-12-31", **header})
    assert exam.status_code == 201, exam.text
    source = "\\Teilaufgabe[2]{Berechne $x$.}\n\\Loesung{42}"
    exercise = await client.post("/api/v1/exercises", json={"name": "Privat", "latex_body": source, "max_points": 5})
    assert exercise.status_code == 201, exercise.text

    export = (await client.get("/api/v1/user/me/export")).json()
    (row,) = export["exams"]
    assert {key: row[key] for key in header} == header
    assert set(Exam.__table__.columns.keys()) - set(row) == EXAM_NOT_EXPORTED
    (own,) = export["exercises"]
    assert (own["latex_body"], own["is_public"], own["files"]) == (source, False, [])
    assert set(Exercise.__table__.columns.keys()) - set(own) == EXERCISE_NOT_EXPORTED


@pytest.mark.asyncio
async def test_account_export_says_which_exercises_each_exam_version_contains(client: AsyncClient, db: AsyncSession) -> None:
    await _create_teacher_and_login(client, db, "exportcontents@example.com")
    first, second = [
        (await client.post("/api/v1/exercises", json={"name": name, "latex_body": "\\BE " * points})).json()["id"]
        for name, points in (("Eins", 5), ("Zwei", 3))
    ]
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    group = str(uuid.uuid4())
    created = await client.post("/api/v1/exams", json={"title": "Contents", "retention_until": "2027-12-31"})
    linked = await client.patch(
        f"/api/v1/exams/{created.json()['id']}",
        json={
            "versions": [
                {"id": a, "label": "A", "kind": "group", "order_index": 0},
                {"id": b, "label": "B", "kind": "group", "order_index": 1},
            ],
            "mc_groups": [{"id": group, "version_id": b, "title": "Grundlagen", "order_index": 1}],
            "exercise_links": [
                {"exercise_id": second, "version_id": a, "order_index": 2},
                {"exercise_id": first, "version_id": a, "order_index": 1},
                {"exercise_id": first, "version_id": b, "order_index": 1, "mc_group_id": group, "sub_index": 1},
            ],
        },
    )
    assert linked.status_code == 200, linked.text

    (exam,) = (await client.get("/api/v1/user/me/export")).json()["exams"]
    version_a, version_b = exam["versions"]
    assert [(e["exercise_id"], e["order_index"], e["max_points"]) for e in version_a["exercises"]] == [(first, 1, 5), (second, 2, 3)]
    assert version_a["mc_groups"] == []
    assert version_b["exercises"] == [
        {"exercise_id": first, "order_index": 1, "mc_group_id": group, "sub_index": 1, "max_points": 5}
    ]
    assert [(g["id"], g["title"]) for g in version_b["mc_groups"]] == [(group, "Grundlagen")]


@pytest.mark.asyncio
async def test_account_export_names_factors_and_reports_without_their_secrets(
    client: AsyncClient, db: AsyncSession
) -> None:
    teacher = await _create_teacher_and_login(client, db, "exportfactors@example.com")
    teacher_id = await db.scalar(select(Teacher.id).where(Teacher.email == "exportfactors@example.com"))
    assert teacher_id is not None, teacher
    secret = b"never-in-the-export-0123456789ab"
    later = datetime.now(UTC) + timedelta(days=7)
    db.add_all(
        [
            WebAuthnCredential(
                credential_id=b"cred-" + secret, teacher_id=teacher_id, public_key=secret, prf_salt=secret,
                nickname="Schullaptop", rp_id="example.com",
            ),
            AgentToken(
                teacher_id=teacher_id, name="Korrekturhilfe", secret_hash=secret.hex(), scopes=["exams:read"],
                expires_at=later,
            ),
            LayoutReport(
                reporter_id=teacher_id, source_kind="exam", source_title="Full", engine="server",
                problem="Rand zu breit", expected="Rand schmaler",
            ),
        ]
    )
    await db.commit()
    resp = await client.get("/api/v1/user/me/export")
    export = resp.json()
    assert [p["nickname"] for p in export["sign_in"]["passkeys"]] == ["Schullaptop"]
    assert [a["name"] for a in export["sign_in"]["agent_tokens"]] == ["Korrekturhilfe"]
    assert export["sign_in"]["sessions"], "the session that asked"
    assert [r["problem"] for r in export["layout_reports"]] == ["Rand zu breit"]
    stored = (await db.scalars(select(RefreshToken.jti).where(RefreshToken.teacher_id == teacher_id))).all()
    for hidden in (secret.hex(), base64.b64encode(secret).decode(), "never-in-the-export", "password_hash", *stored):
        assert hidden not in resp.text
