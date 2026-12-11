"""Team sign-up links (issue #434, docs/dev/team_signup.md): the teacher's endpoints under /courses/{id}/sheet-shares/{scope_key}/signup and the public, session-less ones under /signups."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, status

from app.dependencies import DB, TeachingTeacher
from app.middleware.rate_limit import limiter
from app.models.teacher import Teacher
from app.schemas.team_signup import (
    SignupClaimsChange,
    SignupCodesAdd,
    SignupContent,
    SignupLinkOut,
    SignupLinkWrite,
    SignupOpen,
    SignupSubmit,
)
from app.services import audit as audit_svc
from app.services import sealed_rows, team_signups
from app.services.capabilities import ensure_module, require_student_signup
from app.services.share_owner import ShareOwner

_HEX64 = r"^[0-9a-f]{64}$"

router = APIRouter(
    prefix="/courses/{course_id}/sheet-shares/{scope_key}/signup",
    tags=["team-signups"],
    dependencies=[Depends(require_student_signup)],
)
public_router = APIRouter(prefix="/signups", tags=["team-signups"])


async def get_signup_owner(
    course_id: uuid.UUID,
    scope_key: Annotated[str, Path(pattern=_HEX64)],
    db: DB,
    teacher: TeachingTeacher,
) -> ShareOwner:
    """The sheet use of the teacher's course; missing and foreign courses answer the same 404."""
    await sealed_rows.own_course(db, teacher, course_id)
    return ShareOwner.sheet(course_id, scope_key)


SignupOwner = Annotated[ShareOwner, Depends(get_signup_owner)]
SignupTeacher = Annotated[Teacher, Depends(require_student_signup)]


@router.put("")
async def put_signup_link(
    body: SignupLinkWrite, request: Request, db: DB, owner: SignupOwner, teacher: SignupTeacher
) -> SignupLinkOut:
    """Open the sheet use's link (a new id closes the old one) or change its settings and sealed header."""
    # Collects students' data through a public page: an admin may block it (issue #219).
    ensure_module(teacher, "team_signup")
    existing = await team_signups.get_link(db, owner)
    link = await team_signups.put_link(db, teacher.id, owner, body)
    if existing is None or existing.id != link.id:
        await audit_svc.log(db, request, teacher, "TEAM_SIGNUP_OPENED", owner.audit_target)
    return await team_signups.link_out(db, link)


@router.get("")
async def get_signup_link(db: DB, owner: SignupOwner) -> SignupLinkOut | None:
    """The live link with claims and waiting submissions, or null."""
    return await team_signups.get_link(db, owner)


@router.post("/claims", status_code=status.HTTP_204_NO_CONTENT)
async def change_signup_claims(body: SignupClaimsChange, db: DB, owner: SignupOwner) -> None:
    """Mark students the teacher put into teams as taken and free those taken out."""
    await team_signups.change_claims(db, owner, body)


@router.post("/codes")
async def add_signup_codes(body: SignupCodesAdd, db: DB, owner: SignupOwner) -> int:
    """Store hashes of new one-time codes; answers how many are unspent."""
    return await team_signups.add_codes(db, owner, body.code_hashes)


@router.delete("/submissions/{submission_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_signup_submission(submission_id: uuid.UUID, db: DB, owner: SignupOwner) -> None:
    """The team is in the plan now; forget the submission."""
    await team_signups.delete_submission(db, owner, submission_id)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def close_signup_link(request: Request, db: DB, owner: SignupOwner, teacher: SignupTeacher) -> None:
    """Close the link: link, claims, codes and submissions are deleted."""
    if await team_signups.close(db, owner):
        await audit_svc.log(db, request, teacher, "TEAM_SIGNUP_CLOSED", owner.audit_target)


@public_router.post("/{link_id}/open")
@limiter.limit("120/minute")
async def open_signup_link(
    link_id: uuid.UUID,
    body: SignupOpen,
    request: Request,  # required by slowapi
    db: DB,
) -> SignupContent:
    """Public, no session: the sealed list of free students and the handles already in a team; 403 `ERR_SIGNUP_CODE` without a valid code where codes are required."""
    return await team_signups.open_link(db, link_id, body.lookup_b64, body.code)


@public_router.post("/{link_id}/submit", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def submit_signup_team(
    link_id: uuid.UUID,
    body: SignupSubmit,
    request: Request,  # required by slowapi
    db: DB,
) -> None:
    """Public, no session: one team, sealed; 409 `ERR_SIGNUP_TAKEN` when a member is already in a team."""
    await team_signups.submit(db, link_id, body)
