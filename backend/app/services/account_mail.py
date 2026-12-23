"""Account mails: set-password (reset / invite), registration, approval and report notices. Rendering only; delivery is `app.services.email.send_email`. Every interpolated value is HTML-escaped in the HTML part, and nothing a registrant typed (the note) is ever put in a mail; the only free text mailed is an admin's resolution note to a layout reporter."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from html import escape
from typing import Literal

from app.config import settings
from app.services import email as email_svc

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    text: str
    html: str
    # Transport details for result mails and bounce forwards (issue #221); None for every other mail.
    envelope: email_svc.Envelope | None = None


def frontend_link(path: str) -> str:
    """Absolute link into the frontend (`FRONTEND_URL` + *path*)."""
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def _compose(
    to: str,
    subject: str,
    paragraphs: Sequence[str],
    *,
    link: tuple[str, str] | None = None,
    footer: Sequence[str] = (),
    greeting: str = "Hello,",
) -> Mail:
    text_parts = [greeting, *paragraphs]
    html_parts = [f"<p>{escape(greeting)}</p>", *(f"<p>{escape(p)}</p>" for p in paragraphs)]
    if link is not None:
        label, url = link
        text_parts.append(f"{label}:\n{url}")
        html_parts.append(f'<p><a href="{escape(url, quote=True)}">{escape(label)}</a></p>')
    text_parts.extend(footer)
    html_parts.extend(f"<p>{escape(p)}</p>" for p in footer)
    return Mail(to=to, subject=subject, text="\n\n".join(text_parts), html="".join(html_parts))


def set_password_mail(email: str, link: str, kind: Literal["reset", "invite", "blocked"]) -> Mail:
    """The mailed `/reset-password` link: a reset, the invitation of a new account, or the way back after an admin blocked the password."""
    expiry = f"This link expires in {settings.PASSWORD_RESET_TOKEN_TTL_HOURS} hours."
    if kind == "invite":
        return _compose(
            email,
            "You have been invited to Examance",
            [
                f"An administrator created an Examance account for {email}.",
                "Choose your password to get started. On your first sign-in you will also set "
                "up a second sign-in factor.",
            ],
            link=("Set your password", link),
            footer=[expiry, "If you did not expect this invitation, you can ignore this email."],
        )
    if kind == "blocked":
        return _compose(
            email,
            "Choose a new Examance password",
            [
                f"An administrator has blocked the password of your account ({email}) and "
                "removed its other sign-in factors as a precaution. Your exams and results are "
                "still there.",
                "Choose a new password to sign in again, and do not reuse the old one. Have your "
                "recovery code ready: it opens your encrypted data under the new password. "
                "Afterwards you set up a second sign-in factor.",
            ],
            link=("Set your new password", link),
            footer=[
                expiry,
                "If the link has expired, request a new one with \"Forgot password\" on the "
                "sign-in page.",
            ],
        )
    return _compose(
        email,
        "Reset your Examance password",
        [f"A password set or reset link was generated for your account ({email})."],
        link=("Set your password", link),
        footer=[expiry, "If you did not request this, you can ignore this email."],
    )


def verification_mail(email: str, link: str) -> Mail:
    """Confirms a self-registration; the link leads to the page that sets the password."""
    return _compose(
        email,
        "Confirm your Examance registration",
        [
            f"Someone, hopefully you, asked to create an Examance account for {email}.",
            "Open the link to confirm your address and choose a password.",
        ],
        link=("Confirm your address", link),
        footer=[
            f"This link expires in {settings.REGISTRATION_TOKEN_TTL_HOURS} hours.",
            "If this was not you, ignore this email: no account is created without the link.",
        ],
    )


def admin_notice_mail(admin_email: str, pending: int) -> Mail:
    """Tells an admin that registrations wait for approval. Carries no registrant data."""
    return _compose(
        admin_email,
        "Examance: registrations awaiting approval",
        [f"{pending} account(s) awaiting your approval."],
        link=("Review registrations", frontend_link("/admin/users")),
    )


def contribution_notice_mail(
    owner_email: str, pending: int, kind: Literal["exercise", "exam"] = "exercise"
) -> Mail:
    """Tells an author that colleagues proposed changes to their shared exercises or exams. Carries no proposal content and no contributor address."""
    what = "exams" if kind == "exam" else "exercises"
    return _compose(
        owner_email,
        f"Examance: proposed changes to your shared {what}",
        [f"{pending} proposal(s) for your shared {what} await your review."],
        link=("Review proposals", frontend_link(f"/{what}?view=proposals")),
    )


def layout_report_notice_mail(admin_email: str, open_count: int) -> Mail:
    """Tells an admin that layout reports wait (issue #134). Carries no report content."""
    return _compose(
        admin_email,
        "Examance: new layout problem report",
        [f"{open_count} layout problem report(s) await your review."],
        link=("Review reports", frontend_link("/admin/users?tab=reports")),
    )


def layout_report_resolved_mail(
    reporter_email: str, kind: Literal["exam", "exercise"], created: str, note: str | None
) -> Mail:
    """Tells the reporter their layout report was resolved. Only the admin's note is quoted, never the reported content or the exam/exercise title."""
    subject_of = "an exam" if kind == "exam" else "an exercise"
    paragraphs = [
        f"The layout problem you reported on {created} for {subject_of} has been resolved "
        "by an administrator."
    ]
    if note:
        paragraphs.append(f"Note from the administrator: {note}")
    return _compose(
        reporter_email,
        "Examance: your layout problem report was resolved",
        paragraphs,
        footer=["Thank you for helping to improve Examance."],
    )


def approved_mail(email: str) -> Mail:
    return _compose(
        email,
        "Your Examance account was approved",
        [
            f"An administrator approved your Examance account ({email}).",
            "Sign in with the password you chose. On your first sign-in you will set up a "
            "second sign-in factor.",
        ],
        link=("Sign in", frontend_link("/unlock")),
    )


def deletion_mail(email: str, link: str, *, keep_exercises: bool) -> Mail:
    """Confirms deleting one's own account; the link leads to a page with a final button."""
    exercises = (
        "Your exercises stay on the server without your name; everything else is deleted."
        if keep_exercises
        else "Your exercises are deleted too."
    )
    return _compose(
        email,
        "Confirm deleting your Examance account",
        [
            f"You asked to delete your Examance account ({email}).",
            "Open the link and confirm to delete the account with its exams, results and "
            f"sign-in factors. {exercises} This cannot be undone.",
        ],
        link=("Delete my account", link),
        footer=[
            f"This link expires in {settings.ACCOUNT_DELETION_TOKEN_TTL_MINUTES} minutes.",
            "If this was not you, ignore this email and change your password: nothing is "
            "deleted without the link.",
        ],
    )


def review_notice_mail(to: str, exam_title: str, link: str) -> Mail:
    """Tells a teacher that a student objected (issue #226). Carries the exam title and a link only, never student data; the teacher's language is unknown to the server, so it is German and English."""
    return _compose(
        to,
        f"Examance: Einsichtsantrag / Review request: {exam_title}",
        [
            f"Zur Prüfung „{exam_title}“ liegt ein neuer Einwand gegen die Bewertung vor. "
            "Sie finden ihn unter „Ergebnisse teilen“.",
            f'A student objected to the grading of "{exam_title}". You find it under Share results.',
        ],
        link=("Prüfung öffnen / Open exam", link),
        footer=["Diese Benachrichtigung können Sie in den Einstellungen abschalten / You can turn this notice off in the settings."],
        greeting="Hallo / Hello,",
    )


def result_link_mail(
    to: str,
    exam_title: str,
    url: str,
    expires_at: datetime,
    teacher_name: str | None,
    locale: Literal["de", "en"],
    *,
    code: str | None = None,
    envelope: email_svc.Envelope | None = None,
    kind: Literal["result", "review_reply", "sheet"] = "result",
) -> Mail:
    """A student's graded exam link (issue #209), or with *kind* "sheet" their filled criterion sheet (issue #427). The key or code is mailed only when the teacher opted in; *envelope* carries the bounce token (issue #221); *kind* "review_reply" tells the student the teacher answered their objection (issue #226)."""
    if kind == "review_reply":
        mail = _review_reply_mail(to, exam_title, url, expires_at, locale)
    else:
        mail = _result_link_mail(
            to, exam_title, url, expires_at, teacher_name, locale, code, sheet=kind == "sheet"
        )
    return Mail(to=mail.to, subject=mail.subject, text=mail.text, html=mail.html, envelope=envelope)


def _review_reply_mail(
    to: str, exam_title: str, url: str, expires_at: datetime, locale: Literal["de", "en"]
) -> Mail:
    if locale == "de":
        return _compose(
            to,
            f"Deine Lehrkraft hat geantwortet: {exam_title}",
            [
                f"Deine Lehrkraft hat deinen Einwand zur Prüfung „{exam_title}“ beantwortet. "
                "Öffne deinen Link erneut, um die Antwort zu lesen.",
            ],
            link=("Antwort ansehen", url),
            footer=[
                f"Der Link ist bis {expires_at.strftime('%d.%m.%Y')} gültig. "
                "Diese E-Mail wurde automatisch von Examance versendet.",
                "Bitte antworte nicht auf diese E-Mail: Antworten erreichen deine Lehrkraft nicht.",
            ],
            greeting="Hallo,",
        )
    return _compose(
        to,
        f"Your teacher answered: {exam_title}",
        [
            f'Your teacher answered your objection to the exam "{exam_title}". '
            "Open your link again to read the answer.",
        ],
        link=("View answer", url),
        footer=[
            f"The link is valid until {expires_at.strftime('%Y-%m-%d')}. "
            "This email was sent automatically by Examance.",
            "Please do not reply to this email: replies do not reach your teacher.",
        ],
    )


def _result_link_mail_de(
    to: str,
    exam_title: str,
    url: str,
    expires_at: datetime,
    teacher_name: str | None,
    code: str | None,
    sheet: bool,
) -> Mail:
    by = f" von {teacher_name}" if teacher_name else ""
    it = "es" if sheet else "sie"
    second = (
        f"Öffne {it} über diesen Link und gib diesen Schlüssel ein: {code}"
        if code
        else f"Öffne {it} über diesen Link. Du brauchst dazu zusätzlich deinen persönlichen "
        "Schlüssel oder den Code, den du von deiner Lehrkraft bekommen hast."
    )
    thing = "Bewertungsraster" if sheet else "korrigierte Prüfung"
    return _compose(
        to,
        f"Dein {thing}: {exam_title}" if sheet else f"Deine {thing}: {exam_title}",
        [
            f"Deine Lehrkraft{by} hat dein {thing} „{exam_title}“ mit dir geteilt."
            if sheet
            else f"Deine Lehrkraft{by} hat deine {thing} „{exam_title}“ mit dir geteilt.",
            second,
        ],
        link=(f"{thing[0].upper()}{thing[1:]} öffnen", url),
        footer=[
            f"Der Link ist bis {expires_at.strftime('%d.%m.%Y')} gültig. "
            "Diese E-Mail wurde automatisch von Examance versendet.",
            "Bitte antworte nicht auf diese E-Mail: Antworten erreichen deine Lehrkraft "
            "nicht. Wende dich bei Fragen auf anderem Weg an sie, etwa im Unterricht.",
        ],
        greeting="Hallo,",
    )


def _result_link_mail(
    to: str,
    exam_title: str,
    url: str,
    expires_at: datetime,
    teacher_name: str | None,
    locale: Literal["de", "en"],
    code: str | None,
    *,
    sheet: bool = False,
) -> Mail:
    if locale == "de":
        return _result_link_mail_de(to, exam_title, url, expires_at, teacher_name, code, sheet)
    by = f" ({teacher_name})" if teacher_name else ""
    thing = "assessment sheet" if sheet else "graded exam"
    return _compose(
        to,
        f"Your {thing}: {exam_title}",
        [
            f'Your teacher{by} has released your {thing} "{exam_title}" to you.',
            f"Open it with this link and enter this key: {code}"
            if code
            else "Open it with this link. You also need your personal key or the code you got "
            "from your teacher.",
        ],
        link=(f"Open {thing}", url),
        footer=[
            f"The link is valid until {expires_at.strftime('%Y-%m-%d')}. "
            "This email was sent automatically by Examance.",
            "Please do not reply to this email: replies do not reach your teacher. If you "
            "have questions, contact your teacher another way, for example in class.",
        ],
    )


def bounce_forward_mail(to: str, exam_link: str | None, raw: bytes, message_id: str) -> Mail:
    """A returned result mail, forwarded with the original bounce attached (issue #221): to the teacher after the share dialog closed (*exam_link* set), or to SMTP_FROM_EMAIL when Examance cannot place it. The teacher's language is unknown to the server, so it is German and English."""
    if exam_link is None:
        mail = _compose(
            to,
            "Examance: unassigned message in the bounce mailbox",
            [
                "Examance received this message in its bounce mailbox and could not match it "
                "to a result mail. It is attached unchanged and has been removed from the "
                "bounce mailbox.",
            ],
        )
    else:
        mail = _compose(
            to,
            "Examance: Eine Ergebnis-Mail kam nicht an / A result mail was not delivered",
            [
                "Eine E-Mail mit dem Link zu einer korrigierten Prüfung oder einem Bewertungsraster "
                "konnte nicht zugestellt werden. Die Rückmeldung des Mailservers ist angehängt. "
                "Beim Senden an die Schüler:innen sehen Sie, wen es betrifft; korrigieren Sie die "
                "Adresse und senden Sie erneut.",
                "An e-mail with the link to a graded exam or assessment sheet could not be "
                "delivered. The mail server's report is attached. The send page shows who is "
                "affected; correct the address and send again.",
            ],
            link=("Öffnen / Open", exam_link),
            greeting="Hallo / Hello,",
        )
    return Mail(
        to=mail.to,
        subject=mail.subject,
        text=mail.text,
        html=mail.html,
        envelope=email_svc.Envelope(
            message_id=message_id,
            attachment=raw,
            headers=(("X-Examance-Forwarded", "bounce"),),
        ),
    )


def rejected_mail(email: str) -> Mail:
    return _compose(
        email,
        "Your Examance registration",
        [
            f"Your request for an Examance account ({email}) was not approved, and the "
            "registration has been deleted.",
            "If you think this is a mistake, contact the administrator of your Examance "
            "installation.",
        ],
    )


async def send(mail: Mail) -> bool | None:
    """Deliver *mail*; never raises. None when it is not known whether the mail server took it."""
    try:
        extra = {"envelope": mail.envelope} if mail.envelope is not None else {}
        return await email_svc.send_email(
            to_email=mail.to, subject=mail.subject, body_text=mail.text, body_html=mail.html, **extra
        )
    except Exception:
        logger.exception("Sending '%s' failed", mail.subject)
        return False


async def send_all(mails: Sequence[Mail]) -> None:
    """Deliver *mails* one by one. For `BackgroundTasks`: plain data in, nothing out."""
    for mail in mails:
        await send(mail)
