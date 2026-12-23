"""Team sign-up links (issue #434): the server sees ciphertext, opaque handles, code hashes and size limits only."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

_HEX64 = r"^[0-9a-f]{64}$"
Handle = Field(pattern=_HEX64)
MAX_TEAM_SIZE = 50
MAX_HANDLES = 500


class SignupSealed(BaseModel):
    iv_b64: str
    ciphertext_b64: str


class SignupLinkWrite(BaseModel):
    """Create the sheet use's link (a new id replaces the old link and everything on it) or update its settings (same id)."""

    id: uuid.UUID
    lookup_hash: str = Field(pattern=_HEX64)
    wrapped_key_b64: str
    header: SignupSealed
    min_size: int = Field(ge=1, le=MAX_TEAM_SIZE)
    max_size: int = Field(ge=1, le=MAX_TEAM_SIZE)
    codes_required: bool = False
    expires_at: datetime


class SignupClaimsChange(BaseModel):
    """Claim diffs, never a full list: a student's submit between the teacher's read and write must survive."""

    add: list[str] = Field(default_factory=list, max_length=MAX_HANDLES)
    remove: list[str] = Field(default_factory=list, max_length=MAX_HANDLES)


class SignupCodesAdd(BaseModel):
    code_hashes: list[str] = Field(min_length=1, max_length=MAX_HANDLES)


class SignupSubmissionOut(BaseModel):
    id: uuid.UUID
    iv_b64: str
    ciphertext_b64: str
    created_at: datetime


class SignupLinkOut(BaseModel):
    id: uuid.UUID
    wrapped_key_b64: str
    header: SignupSealed
    min_size: int
    max_size: int
    codes_required: bool
    codes_left: int
    created_at: datetime
    expires_at: datetime
    claims: list[str]
    submissions: list[SignupSubmissionOut]


class SignupOpen(BaseModel):
    lookup_b64: str = Field(max_length=128)
    # Required when the link asks for one-time codes: checked here, spent only on submit.
    code: str | None = Field(default=None, max_length=16)


class SignupContent(BaseModel):
    """What a student's browser needs: the sealed header and the handles already in a team."""

    header: SignupSealed
    taken: list[str]
    min_size: int
    max_size: int
    codes_required: bool
    expires_at: datetime


class SignupSubmit(BaseModel):
    lookup_b64: str = Field(max_length=128)
    id: uuid.UUID
    members: list[str] = Field(min_length=1, max_length=MAX_TEAM_SIZE)
    code: str | None = Field(default=None, max_length=16)
    iv_b64: str
    ciphertext_b64: str
