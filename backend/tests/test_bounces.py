"""Bounce monitoring (issue #221): parsing delivery reports and routing each message of the bounce mailbox."""
from __future__ import annotations

import ssl
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.course import Course
from app.models.exam import Exam
from app.models.result_delivery import ResultDelivery
from app.services import account_mail, bounces, result_deliveries
from app.services.share_owner import ShareOwner

from .factors import sign_in

TOKEN = "a" * 32


def _dsn(token: str = TOKEN, action: str = "failed", status: str = "5.1.1") -> bytes:
    return f"""From: MAILER-DAEMON@mx.example
To: bounces@example.com
Subject: Undelivered Mail Returned to Sender
Message-ID: <abc@mx.example>
MIME-Version: 1.0
Content-Type: multipart/report; report-type=delivery-status; boundary="B"

--B
Content-Type: text/plain

Your mail could not be delivered.
--B
Content-Type: message/delivery-status

Reporting-MTA: dns; mx.example

Final-Recipient: rfc822; student@example.org
Action: {action}
Status: {status}

--B
Content-Type: text/rfc822-headers

Message-ID: <examance-r.{token}@example.com>
Subject: Deine korrigierte Pruefung
--B--
""".encode()


def test_standard_report_is_parsed() -> None:
    assert bounces.parse_bounce(_dsn()) == bounces.Bounce(TOKEN, "failed", "5.1.1")


def test_delayed_report_is_parsed() -> None:
    parsed = bounces.parse_bounce(_dsn(action="delayed", status="4.4.7"))
    assert parsed == bounces.Bounce(TOKEN, "delayed", "4.4.7")


def test_non_standard_bounce_is_matched_by_message_id() -> None:
    body = f"550 5.2.2 mailbox full\nMessage-ID: <examance-r.{TOKEN}@x>\n"
    for sign in ("From: Mail Delivery System <MAILER-DAEMON@mx.example>", "X-Failed-Recipients: student@example.org"):
        raw = f"{sign}\nSubject: failure\n\n{body}"
        assert bounces.parse_bounce(raw.encode()) == bounces.Bounce(TOKEN, "failed", "5.2.2")
        assert bounces.parse_bounce(raw.replace("\n", "\r\n").encode()) == bounces.Bounce(TOKEN, "failed", "5.2.2")


def test_status_comes_from_the_smtp_answer_only() -> None:
    """Part of an IP address or a header is no status code, so it cannot turn "failed" into "delayed"."""
    head = "Received: from mx (10.4.2.1)\nReceived: from [4.4.7.9]\nFrom: MAILER-DAEMON@mx.example\n"
    quoted = f"Received: from relay ([4.3.2.1])\nMessage-ID: <examance-r.{TOKEN}@x>\n"
    for answer, action, status in (
        ("The mail could not be delivered.", "failed", None),
        ("host 4.5.6.7 said: 550-5.1.1 unknown user", "failed", "5.1.1"),
        ("451 4.7.1 try again later", "delayed", "4.7.1"),
        ("port 550 5.6.7.8", "failed", None),
    ):
        raw = f"{head}\n{answer}\n{quoted}"
        assert bounces.parse_bounce(raw.encode()) == bounces.Bounce(TOKEN, action, status)  # type: ignore[arg-type]


def test_report_with_an_auto_submitted_header_is_a_bounce() -> None:
    assert bounces.parse_bounce(b"Auto-Submitted: auto-replied\nReturn-Path: <>\n" + _dsn()) == bounces.Bounce(
        TOKEN, "failed", "5.1.1"
    )


def test_report_names_the_mail_through_the_returned_original_or_its_own_reference() -> None:
    whole = _dsn().replace(b"text/rfc822-headers", b"message/rfc822")
    assert bounces.parse_bounce(whole) == bounces.Bounce(TOKEN, "failed", "5.1.1")
    without = _dsn("b" * 32).replace(b"Message-ID: <examance-r.", b"X-Other: <examance-r.")
    assert bounces.parse_bounce(without) is None
    referenced = f"In-Reply-To: <examance-r.{TOKEN}@example.com>\n".encode() + without
    assert bounces.parse_bounce(referenced) == bounces.Bounce(TOKEN, "failed", "5.1.1")


def _out_of_office(token: str = TOKEN) -> bytes:
    return f"""Return-Path: <>
From: student@example.org
Auto-Submitted: auto-replied
In-Reply-To: <examance-r.{token}@example.com>
References: <examance-r.{token}@example.com>
Subject: Automatic reply

I am away until 5.1.2027. You wrote <examance-r.{token}@example.com>.
""".encode()


def test_replies_and_receipts_are_no_bounces() -> None:
    assert bounces.parse_bounce(_out_of_office()) is None
    reply = f"From: student@example.org\nIn-Reply-To: <examance-r.{TOKEN}@example.com>\n\nThanks!"
    assert bounces.parse_bounce(reply.encode()) is None
    receipt = _dsn().replace(b"message/delivery-status", b"message/disposition-notification").replace(b"MAILER-DAEMON@", b"student@")
    assert bounces.parse_bounce(receipt) is None
    attached = b'From: a@example.org\nContent-Type: multipart/mixed; boundary="M"\n\n--M\nContent-Type: message/rfc822\n\n'
    assert bounces.parse_bounce(attached + _dsn() + b"\n--M--\n") is None


def test_free_text_status_is_not_kept() -> None:
    """Issue #294: only a status code is stored, never free text or an address from the report."""
    for status in ("student@example.org does not exist", "x" * 300, "550"):
        assert bounces.parse_bounce(_dsn(status=status)) == bounces.Bounce(TOKEN, "failed", None)
    for status in ("5.1.1 (user unknown)", "5.1.1 student@example.org"):
        assert bounces.parse_bounce(_dsn(status=status)) == bounces.Bounce(TOKEN, "failed", "5.1.1")


def test_unrelated_mail_is_not_a_bounce() -> None:
    assert bounces.parse_bounce(b"Subject: hello\n\nJust a reply.") is None
    assert bounces.parse_bounce(_dsn(action="delivered", status="2.0.0")) is None


def test_own_forward_is_recognised() -> None:
    assert bounces.is_own_forward(b"X-Examance-Forwarded: bounce\nSubject: x\n\n")
    assert not bounces.is_own_forward(_dsn())


async def _delivery(
    client: AsyncClient, db: AsyncSession, email: str, *, window_open: bool
) -> ResultDelivery:
    teacher = await sign_in(client, db, email)
    exam = Exam(
        id=uuid.uuid4(),
        teacher_id=teacher.id,
        title="Bounce exam",
        retention_until=date.today() + timedelta(days=30),
    )
    db.add(exam)
    await db.flush()
    token = uuid.uuid4().hex
    await result_deliveries.record(
        db, teacher.id, ShareOwner.exam(exam.id), "d" * 64, "email", "sent", mail_token=token
    )
    row = await result_deliveries.by_token(db, token)
    assert row is not None
    if not window_open:
        row.watch_until = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()
    return row


@pytest.fixture
def mailbox(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """A fake bounce mailbox: `inbox` holds the raw messages, `deleted` and `sent` record the outcome."""
    state: dict[str, Any] = {"inbox": [], "deleted": [], "sent": [], "send_ok": True}
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(settings, "RESULT_MAIL_ADDRESS", "results@example.com")
    monkeypatch.setattr(settings, "RESULT_MAIL_PASSWORD", "secret")
    monkeypatch.setattr(settings, "RESULT_MAIL_IMAP_HOST", "imap.example.com")
    monkeypatch.setattr(
        bounces,
        "_fetch_unseen",
        lambda: (None, [(str(i), raw) for i, raw in enumerate(state["inbox"])]),
    )
    monkeypatch.setattr(bounces, "_finish", lambda _imap, done: state["deleted"].extend(done))

    async def fake_send(mail: account_mail.Mail) -> bool:
        state["sent"].append(mail)
        return bool(state["send_ok"])

    monkeypatch.setattr(account_mail, "send", fake_send)
    return state


@pytest.mark.asyncio
async def test_bounce_in_window_only_updates_status(
    client: AsyncClient, db: AsyncSession, mailbox: dict[str, Any]
) -> None:
    row = await _delivery(client, db, "bounce-open@example.com", window_open=True)
    mailbox["inbox"] = [_dsn(row.mail_token or "")]
    assert await bounces.poll_bounces(db)
    await db.refresh(row)
    assert (row.status, row.detail) == ("bounced", "5.1.1")
    assert mailbox["sent"] == []
    assert mailbox["deleted"] == ["0"]


@pytest.mark.asyncio
async def test_late_bounce_is_forwarded_to_the_teacher(
    client: AsyncClient, db: AsyncSession, mailbox: dict[str, Any]
) -> None:
    row = await _delivery(client, db, "bounce-late@example.com", window_open=False)
    mailbox["inbox"] = [_dsn(row.mail_token or "")]
    assert await bounces.poll_bounces(db)
    await db.refresh(row)
    assert row.status == "bounced"
    assert [m.to for m in mailbox["sent"]] == ["bounce-late@example.com"]
    assert mailbox["sent"][0].envelope.attachment == mailbox["inbox"][0]
    assert mailbox["deleted"] == ["0"]


@pytest.mark.asyncio
async def test_late_sheet_bounce_links_to_the_sheet_use(
    client: AsyncClient, db: AsyncSession, mailbox: dict[str, Any]
) -> None:
    teacher = await sign_in(client, db, "bounce-sheet@example.com")
    course = Course(id=uuid.uuid4(), teacher_id=teacher.id, title="10a")
    db.add(course)
    await db.flush()
    token = uuid.uuid4().hex
    owner = ShareOwner.sheet(course.id, "c" * 64)
    await result_deliveries.record(db, teacher.id, owner, "d" * 64, "email", "sent", mail_token=token)
    row = await result_deliveries.by_token(db, token)
    assert row is not None
    row.watch_until = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()
    mailbox["inbox"] = [_dsn(token)]
    assert await bounces.poll_bounces(db)
    assert f"/courses/{course.id}/sheets?sheet={'c' * 64}" in mailbox["sent"][0].text


@pytest.mark.asyncio
async def test_unmatched_mail_goes_to_the_sender_address(db: AsyncSession, mailbox: dict[str, Any]) -> None:
    mailbox["inbox"] = [b"Subject: reply\n\nThanks!", _dsn(uuid.uuid4().hex)]
    assert await bounces.poll_bounces(db)
    assert [m.to for m in mailbox["sent"]] == [settings.SMTP_FROM_EMAIL] * 2
    assert mailbox["deleted"] == ["0", "1"]


@pytest.mark.asyncio
async def test_reply_to_a_result_mail_keeps_the_status_and_goes_to_the_sender_address(
    client: AsyncClient, db: AsyncSession, mailbox: dict[str, Any]
) -> None:
    row = await _delivery(client, db, "bounce-reply@example.com", window_open=False)
    mailbox["inbox"] = [_out_of_office(row.mail_token or "")]
    assert await bounces.poll_bounces(db)
    await db.refresh(row)
    assert (row.status, row.detail) == ("sent", None)
    assert [m.to for m in mailbox["sent"]] == [settings.SMTP_FROM_EMAIL]
    assert mailbox["deleted"] == ["0"]


@pytest.mark.asyncio
async def test_own_forward_is_dropped(db: AsyncSession, mailbox: dict[str, Any]) -> None:
    mailbox["inbox"] = [b"X-Examance-Forwarded: bounce\nSubject: x\n\nloop"]
    assert await bounces.poll_bounces(db)
    assert mailbox["sent"] == []
    assert mailbox["deleted"] == ["0"]


@pytest.mark.asyncio
async def test_failed_forward_stays_for_retry(db: AsyncSession, mailbox: dict[str, Any]) -> None:
    mailbox["send_ok"] = False
    mailbox["inbox"] = [b"Subject: reply\n\nThanks!"]
    assert await bounces.poll_bounces(db)
    assert mailbox["deleted"] == []


@pytest.mark.asyncio
async def test_without_a_bounce_mailbox_nothing_is_read(db: AsyncSession) -> None:
    assert settings.RESULT_MAIL_IMAP_HOST is None
    assert not await bounces.poll_bounces(db)


class _FakeSmtp:
    """Records what smtplib would send."""

    sent: list[tuple[str, Any]] = []

    def __init__(self, host: str, port: int, timeout: int) -> None:
        self.host = host
        self.login_as: str | None = None

    def __enter__(self) -> _FakeSmtp:
        return self

    def __exit__(self, *_exc: object) -> None:
        return None

    def starttls(self, context: ssl.SSLContext | None = None) -> None:
        # The result mailbox's relay is checked like every mail connection (issue #286).
        assert context is not None
        assert context.verify_mode == ssl.CERT_REQUIRED

    def login(self, user: str, _password: str) -> None:
        self.login_as = user

    def send_message(self, msg: Any) -> None:
        _FakeSmtp.sent.append((f"{self.host}|{self.login_as}", msg))


def test_result_mail_goes_out_from_the_result_mailbox(monkeypatch: pytest.MonkeyPatch) -> None:
    # Sent as the result mailbox with its own login, so the envelope sender and its bounces need no send-as permission.
    from app.services import email as email_svc

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(settings, "SMTP_USERNAME", "account@example.com")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "account-secret")
    monkeypatch.setattr(settings, "RESULT_MAIL_ADDRESS", "results@example.com")
    monkeypatch.setattr(settings, "RESULT_MAIL_PASSWORD", "secret")
    monkeypatch.setattr(settings, "RESULT_MAIL_IMAP_HOST", "imap.example.com")
    monkeypatch.setattr(email_svc.smtplib, "SMTP", _FakeSmtp)
    monkeypatch.setattr(_FakeSmtp, "sent", [])
    sender = email_svc.result_sender()
    assert sender is not None
    assert email_svc._send_sync("s@example.org", "x", "body", None, email_svc.Envelope(sender=sender))
    assert email_svc._send_sync("t@example.org", "y", "body")
    (first_via, first), (second_via, second) = _FakeSmtp.sent
    assert (first_via, first["From"]) == ("smtp.example.com|results@example.com", "results@example.com")
    assert (second_via, second["From"]) == ("smtp.example.com|account@example.com", settings.SMTP_FROM_EMAIL)


def test_result_mailbox_needs_every_part(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import email as email_svc

    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(settings, "RESULT_MAIL_ADDRESS", "results@example.com")
    monkeypatch.setattr(settings, "RESULT_MAIL_PASSWORD", "secret")
    assert email_svc.result_sender() is None  # no IMAP host: nothing could watch its bounces
    monkeypatch.setattr(settings, "RESULT_MAIL_IMAP_HOST", "imap.example.com")
    assert email_svc.result_sender() == email_svc.Sender(
        "results@example.com", "smtp.example.com", "results@example.com", "secret"
    )


def test_result_mailbox_must_differ_from_the_sender_address() -> None:
    from app.config import Settings

    with pytest.raises(ValueError, match="RESULT_MAIL_ADDRESS"):
        Settings(
            ENVIRONMENT="development",
            SMTP_FROM_EMAIL="Same@example.com",
            RESULT_MAIL_ADDRESS="same@example.com",
        )


def test_student_mail_asks_not_to_reply() -> None:
    for locale, phrase in (("de", "Bitte antworte nicht"), ("en", "Please do not reply")):
        mail = account_mail.result_link_mail(
            "s@example.org", "Analysis", "https://x/result#a", datetime.now(UTC), None, locale  # type: ignore[arg-type]
        )
        assert phrase in mail.text
        assert phrase in mail.html


@pytest.mark.asyncio
async def test_one_bad_message_does_not_block_the_mailbox(
    client: AsyncClient, db: AsyncSession, mailbox: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Issue #294: a message whose database part fails is rolled back and kept; the next one is still handled."""
    bad = await _delivery(client, db, "bounce-bad@example.com", window_open=False)
    good = await _delivery(client, db, "bounce-good@example.com", window_open=True)
    real_get = db.get

    async def failing_get(model: Any, ident: Any, **kwargs: Any) -> Any:
        if ident == bad.teacher_id:
            raise RuntimeError("boom")
        return await real_get(model, ident, **kwargs)

    monkeypatch.setattr(db, "get", failing_get)
    mailbox["inbox"] = [_dsn(bad.mail_token or ""), _dsn(good.mail_token or "")]
    assert await bounces.poll_bounces(db)
    await db.refresh(bad)
    await db.refresh(good)
    assert bad.status == "sent", "the failed message's status change was rolled back"
    assert good.status == "bounced"
    assert mailbox["sent"] == []
    assert mailbox["deleted"] == ["1"]
