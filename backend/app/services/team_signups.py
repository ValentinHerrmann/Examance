"""Team sign-up links (issue #434, docs/dev/team_signup.md): the only code that reads or writes the `team_signup_*` tables."""
from __future__ import annotations

import hashlib
import hmac
import re
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.teacher import Teacher
from app.models.team_signup import (
    TeamSignupClaim,
    TeamSignupCode,
    TeamSignupLink,
    TeamSignupSubmission,
)
from app.schemas.binary import GCM_IV_BYTES, decode_b64, encode_b64
from app.schemas.team_signup import (
    SignupClaimsChange,
    SignupContent,
    SignupLinkOut,
    SignupLinkWrite,
    SignupSealed,
    SignupSubmissionOut,
    SignupSubmit,
)
from app.services.share_owner import ShareOwner

LOOKUP_BYTES = 32
WRAPPED_KEY_MAX_BYTES = 256
# Base64 of this stays under BODY_LIMIT_DEFAULT (256 KB).
HEADER_MAX_BYTES = 150_000
SUBMISSION_MAX_BYTES = 8_000
MAX_EXPIRY_DAYS = 90
# A team is only waiting until the teacher opens the sheet use; this caps what one link can pile up.
MAX_PENDING_SUBMISSIONS = 300
_HEX64 = re.compile(r"^[0-9a-f]{64}$")
_CHILDREN = (TeamSignupClaim, TeamSignupCode, TeamSignupSubmission)


def not_found() -> HTTPException:
    """Unknown, expired, closed, switched-off and wrong-link requests answer alike."""
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Sign-up link not found.",
        headers={"code": "ERR_SIGNUP_NOT_FOUND"},
    )


def _error(code: int, detail: str, err: str) -> HTTPException:
    return HTTPException(status_code=code, detail=detail, headers={"code": err})


def _aware(moment: datetime) -> datetime:
    """SQLite hands timestamps back naive; they are UTC."""
    return moment.replace(tzinfo=moment.tzinfo or UTC)


def _sealed(sealed: SignupSealed, max_bytes: int) -> tuple[bytes, bytes]:
    iv = decode_b64(sealed.iv_b64, "iv_b64", expected_len=GCM_IV_BYTES)
    data = decode_b64(sealed.ciphertext_b64, "ciphertext_b64")
    if not data or len(data) > max_bytes:
        raise _error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Sealed data too large.", "ERR_PAYLOAD_TOO_LARGE")
    return iv, data


def _handles(values: list[str]) -> set[str]:
    if any(not _HEX64.match(v) for v in values):
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid handle.", "ERR_VALIDATION")
    return set(values)


def code_hash(link_id: uuid.UUID, code: str) -> str:
    """SHA-256 of link id and the code as `normalizeCode` (shareCrypto.ts) writes it, as the teacher's browser computes it."""
    normalised = re.sub(r"[^A-Z0-9]", "", code.upper())
    return hashlib.sha256(f"{link_id}:{normalised}".encode()).hexdigest()


async def _link_of(db: AsyncSession, owner: ShareOwner) -> TeamSignupLink | None:
    return await db.scalar(
        select(TeamSignupLink).where(
            TeamSignupLink.course_id == owner.course_id, TeamSignupLink.scope_key == owner.scope_key
        )
    )


async def _own_link(db: AsyncSession, owner: ShareOwner) -> TeamSignupLink:
    link = await _link_of(db, owner)
    if link is None:
        raise not_found()
    return link


async def _drop(db: AsyncSession, link_ids: list[uuid.UUID]) -> None:
    """Delete links with their claims, codes and submissions (explicitly: SQLite ignores the cascades)."""
    if not link_ids:
        return
    for model in _CHILDREN:
        await db.execute(delete(model).where(model.link_id.in_(link_ids)))
    await db.execute(delete(TeamSignupLink).where(TeamSignupLink.id.in_(link_ids)))


async def put_link(
    db: AsyncSession, teacher_id: uuid.UUID, owner: ShareOwner, body: SignupLinkWrite
) -> TeamSignupLink:
    """Create the use's link, or update the settings of the live one; a new id closes the old link first."""
    if body.min_size > body.max_size:
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "Minimum above maximum.", "ERR_SIGNUP_SIZE")
    expires = _aware(body.expires_at)
    now = datetime.now(UTC)
    if expires <= now or expires > now + timedelta(days=MAX_EXPIRY_DAYS):
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid deadline.", "ERR_VALIDATION")
    wrapped = decode_b64(body.wrapped_key_b64, "wrapped_key_b64")
    if not wrapped or len(wrapped) > WRAPPED_KEY_MAX_BYTES:
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid wrapped key.", "ERR_VALIDATION")
    iv, header = _sealed(body.header, HEADER_MAX_BYTES)
    link = await _link_of(db, owner)
    if link is not None and link.id != body.id:
        await _drop(db, [link.id])
        link = None
    if link is None:
        if await db.get(TeamSignupLink, body.id) is not None:
            raise _error(status.HTTP_409_CONFLICT, "Link id in use.", "ERR_SIGNUP_EXISTS")
        link = TeamSignupLink(
            id=body.id,
            teacher_id=teacher_id,
            course_id=owner.course_id,
            scope_key=owner.scope_key,
            lookup_hash=body.lookup_hash,
        )
        db.add(link)
    elif not hmac.compare_digest(link.lookup_hash, body.lookup_hash):
        raise _error(status.HTTP_409_CONFLICT, "Link id in use.", "ERR_SIGNUP_EXISTS")
    link.wrapped_key = wrapped
    link.header_iv = iv
    link.header_ct = header
    link.min_size = body.min_size
    link.max_size = body.max_size
    link.codes_required = body.codes_required
    link.expires_at = expires
    await db.flush()
    return link


async def _claims(db: AsyncSession, link_id: uuid.UUID) -> list[str]:
    rows = await db.scalars(select(TeamSignupClaim.handle).where(TeamSignupClaim.link_id == link_id))
    return sorted(rows)


async def link_out(db: AsyncSession, link: TeamSignupLink) -> SignupLinkOut:
    submissions = await db.scalars(
        select(TeamSignupSubmission)
        .where(TeamSignupSubmission.link_id == link.id)
        .order_by(TeamSignupSubmission.created_at, TeamSignupSubmission.id)
    )
    codes_left = await db.scalar(
        select(func.count()).select_from(TeamSignupCode).where(TeamSignupCode.link_id == link.id)
    )
    return SignupLinkOut(
        id=link.id,
        wrapped_key_b64=encode_b64(link.wrapped_key),
        header=SignupSealed(iv_b64=encode_b64(link.header_iv), ciphertext_b64=encode_b64(link.header_ct)),
        min_size=link.min_size,
        max_size=link.max_size,
        codes_required=link.codes_required,
        codes_left=codes_left or 0,
        created_at=link.created_at,
        expires_at=link.expires_at,
        claims=await _claims(db, link.id),
        submissions=[
            SignupSubmissionOut(
                id=s.id,
                iv_b64=encode_b64(s.iv),
                ciphertext_b64=encode_b64(s.ciphertext),
                created_at=s.created_at,
            )
            for s in submissions
        ],
    )


async def get_link(db: AsyncSession, owner: ShareOwner) -> SignupLinkOut | None:
    """The use's live link with its pending submissions; an expired one is closed on sight."""
    link = await _link_of(db, owner)
    if link is None:
        return None
    if _aware(link.expires_at) <= datetime.now(UTC):
        await _drop(db, [link.id])
        return None
    return await link_out(db, link)


async def change_claims(db: AsyncSession, owner: ShareOwner, change: SignupClaimsChange) -> None:
    """Add the handles the teacher put into teams, free the ones taken out."""
    link = await _own_link(db, owner)
    add = _handles(change.add)
    remove = _handles(change.remove) - add
    if remove:
        await db.execute(
            delete(TeamSignupClaim).where(
                TeamSignupClaim.link_id == link.id, TeamSignupClaim.handle.in_(remove)
            )
        )
    if add:
        known = set(await _claims(db, link.id))
        db.add_all(TeamSignupClaim(link_id=link.id, handle=h) for h in sorted(add - known))
    await db.flush()


async def add_codes(db: AsyncSession, owner: ShareOwner, hashes: list[str]) -> int:
    """Store more one-time code hashes; answers how many are unspent."""
    link = await _own_link(db, owner)
    wanted = _handles(hashes)
    known = set(
        await db.scalars(select(TeamSignupCode.code_hash).where(TeamSignupCode.link_id == link.id))
    )
    db.add_all(TeamSignupCode(link_id=link.id, code_hash=h) for h in sorted(wanted - known))
    await db.flush()
    return len(known | wanted)


async def delete_submission(db: AsyncSession, owner: ShareOwner, submission_id: uuid.UUID) -> None:
    """The teacher's browser added the team to the plan; the server forgets it."""
    link = await _own_link(db, owner)
    await db.execute(
        delete(TeamSignupSubmission).where(
            TeamSignupSubmission.link_id == link.id, TeamSignupSubmission.id == submission_id
        )
    )


async def close(db: AsyncSession, owner: ShareOwner) -> bool:
    link = await _link_of(db, owner)
    if link is None:
        return False
    await _drop(db, [link.id])
    return True


async def drop_courses(db: AsyncSession, course_ids: list[uuid.UUID]) -> None:
    """A deleted course takes its links along; a restore must not revive them."""
    if not course_ids:
        return
    ids = list(await db.scalars(select(TeamSignupLink.id).where(TeamSignupLink.course_id.in_(course_ids))))
    await _drop(db, ids)


async def purge_expired(db: AsyncSession, now: datetime, *, dry_run: bool = False) -> int:
    """Retention: delete expired links and everything on them."""
    ids = list(await db.scalars(select(TeamSignupLink.id).where(TeamSignupLink.expires_at <= now)))
    if not dry_run:
        await _drop(db, ids)
    return len(ids)


async def _by_lookup(db: AsyncSession, link_id: uuid.UUID, lookup_b64: str) -> TeamSignupLink:
    """The live link whose lookup secret matches and whose owner may use the feature; otherwise `not_found`."""
    try:
        lookup = decode_b64(lookup_b64, "lookup_b64", expected_len=LOOKUP_BYTES)
    except HTTPException:
        raise not_found() from None
    link = await db.get(TeamSignupLink, link_id)
    presented = hashlib.sha256(lookup).hexdigest()
    if link is None or not hmac.compare_digest(presented, link.lookup_hash):
        raise not_found()
    if _aware(link.expires_at) <= datetime.now(UTC):
        raise not_found()
    teacher = await db.get(Teacher, link.teacher_id)
    if teacher is None or not teacher.allow_student_signup:
        raise not_found()
    return link


def _code_error() -> HTTPException:
    return _error(status.HTTP_403_FORBIDDEN, "Code not valid.", "ERR_SIGNUP_CODE")


async def _require_code(db: AsyncSession, link: TeamSignupLink, code: str | None) -> None:
    """On a link with codes, nothing (not even a validation answer) without an unspent code; checks, never spends."""
    if not link.codes_required:
        return
    if not code or await db.get(TeamSignupCode, (link.id, code_hash(link.id, code))) is None:
        raise _code_error()


async def open_link(
    db: AsyncSession, link_id: uuid.UUID, lookup_b64: str, code: str | None = None
) -> SignupContent:
    """The sealed header and taken handles; a link with codes shows nothing without an unspent code."""
    link = await _by_lookup(db, link_id, lookup_b64)
    await _require_code(db, link, code)
    return SignupContent(
        header=SignupSealed(iv_b64=encode_b64(link.header_iv), ciphertext_b64=encode_b64(link.header_ct)),
        taken=await _claims(db, link.id),
        min_size=link.min_size,
        max_size=link.max_size,
        codes_required=link.codes_required,
        expires_at=link.expires_at,
    )


async def _spend_code(db: AsyncSession, link: TeamSignupLink, code: str | None) -> None:
    wrong = _code_error()
    if not code:
        raise wrong
    spent = await db.execute(
        delete(TeamSignupCode).where(
            TeamSignupCode.link_id == link.id, TeamSignupCode.code_hash == code_hash(link.id, code)
        )
    )
    if getattr(spent, "rowcount", 0) != 1:
        raise wrong


async def submit(db: AsyncSession, link_id: uuid.UUID, body: SignupSubmit) -> None:
    """Claim every member and store the sealed team in one transaction; a member already in a team refuses it all. A repeat of a stored submission (same id, same link) succeeds again, so a browser can retry after a lost answer."""
    link = await _by_lookup(db, link_id, body.lookup_b64)
    stored = await db.get(TeamSignupSubmission, body.id)
    if stored is not None and stored.link_id == link.id:
        return
    await _require_code(db, link, body.code)
    members = _handles(body.members)
    if len(members) != len(body.members) or not link.min_size <= len(members) <= link.max_size:
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "Team size not allowed.", "ERR_SIGNUP_SIZE")
    iv, data = _sealed(SignupSealed(iv_b64=body.iv_b64, ciphertext_b64=body.ciphertext_b64), SUBMISSION_MAX_BYTES)
    taken_error = _error(status.HTTP_409_CONFLICT, "A member is already in a team.", "ERR_SIGNUP_TAKEN")
    taken = await db.scalar(
        select(func.count())
        .select_from(TeamSignupClaim)
        .where(TeamSignupClaim.link_id == link.id, TeamSignupClaim.handle.in_(members))
    )
    if taken:
        raise taken_error
    pending = await db.scalar(
        select(func.count())
        .select_from(TeamSignupSubmission)
        .where(TeamSignupSubmission.link_id == link.id)
    )
    if (pending or 0) >= MAX_PENDING_SUBMISSIONS or await db.get(TeamSignupSubmission, body.id) is not None:
        raise _error(status.HTTP_409_CONFLICT, "Submission refused.", "ERR_SIGNUP_FULL")
    if link.codes_required:
        await _spend_code(db, link, body.code)
    db.add_all(TeamSignupClaim(link_id=link.id, handle=h) for h in sorted(members))
    db.add(TeamSignupSubmission(id=body.id, link_id=link.id, iv=iv, ciphertext=data))
    try:
        await db.flush()
    except IntegrityError:
        # A racing submit claimed a member first: the primary key on (link, handle) decides; get_db rolls back.
        raise taken_error from None
