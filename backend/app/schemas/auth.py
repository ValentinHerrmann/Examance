"""Pydantic schemas for auth endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

from app.schemas.key_envelope import KeyEnvelopeSetIn

# Matches the policy already enforced by AdminCreateUserRequest and the `create-user` / `set-password` CLI commands.
PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 256


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetTokenRequest(BaseModel):
    token: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    # The data key, re-wrapped in the browser under the new password and written in the same transaction. Absent when the teacher could not recover their key: the account is reset and the old data stays sealed (they are told so).
    envelope: KeyEnvelopeSetIn | None = None


class ChangePasswordRequest(BaseModel):
    # Verified although the session is already full-scope: the client needs it to unwrap the data key for re-wrapping, and it stops a borrowed unlocked browser from changing the password.
    current_password: str = Field(max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    # The whole envelope set, re-wrapped in the browser under the new password and written in the same transaction. Absent only when the client could not rebuild it: the password wrap is then marked stale and the recovery code becomes the way back to the data.
    envelope: KeyEnvelopeSetIn | None = None


class LoginRequest(BaseModel):
    email: EmailStr
    # Bounded above only: a minimum would let an attacker tell "too short" from "wrong password" (leaking the policy of an existing account); the maximum keeps oversized strings away from the 64 MiB-per-hash Argon2id verifier.
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class PasswordFactorRequest(BaseModel):
    # No email: the account comes from the pending token, never the body, or the second step would probe which addresses have accounts. Bounded above only, like LoginRequest (a minimum would leak the policy applied to an existing account).
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class TotpFactorRequest(BaseModel):
    code: str = Field(min_length=6, max_length=10)


class BackupCodeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=64)


class AuthResponse(BaseModel):
    # The account id lets the client bind its key-envelope AAD to the account rather than the email. Not a secret: the caller has just authenticated as this account.
    id: uuid.UUID
    email: str
    role: str

    # Sign-in progress: ok (real session), factor_required (`available` lists what may come next), enroll_required (<2 factors enrolled: enrollment endpoints only), approval_pending (admin approval outstanding, no token at all; answered only after a factor was proven).
    status: Literal["ok", "factor_required", "enroll_required", "approval_pending"] = "ok"
    satisfied: list[str] = Field(default_factory=list)
    # Only ever populated after a factor has been proven. Answering it earlier would turn the endpoint into an account-profile oracle.
    available: list[str] = Field(default_factory=list)
    # /auth/reset/start only: false for a fresh account (no key envelope, nothing authored, so no data to recover); its reset skips the recovery-code step. Answered to the mailed-token holder alone.
    needs_key_recovery: bool | None = None
    # Status ok only: when the access cookie just set expires (UTC), so the client refreshes on demand instead of on every load (issue #414). No token in the body.
    access_expires_at: datetime | None = None


class RegisterRequest(BaseModel):
    email: EmailStr


class RegisterCompleteRequest(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    # Shown to the approving admin; erased on approval. Ignored for auto-approved domains.
    note: str | None = Field(default=None, max_length=500)


class AccountDeletionTokenRequest(BaseModel):
    """The token from the mailed self-deletion link. In a body, never a URL, so no log keeps it."""

    token: str = Field(min_length=1, max_length=200)


class AccountDeletionPreview(BaseModel):
    email: str
    keep_exercises: bool
    expires_at: datetime


class RegisterCompleteResponse(BaseModel):
    # approved: the domain is on the admin's always-allowed list; sign in now. pending:  an admin has to approve the account first.
    status: Literal["approved", "pending"]


class FactorConfirmation(BaseModel):
    """One factor proven again: `password`; `totp` with `code`; or `passkey` with a ceremony from `POST /webauthn/login/options` (`handle`, `challenge_b64`, `credential_json`)."""

    factor: Literal["password", "totp", "passkey"]
    password: str | None = Field(default=None, max_length=PASSWORD_MAX_LENGTH)
    code: str | None = Field(default=None, min_length=6, max_length=10)
    handle: str | None = Field(default=None, max_length=512)
    challenge_b64: str | None = Field(default=None, max_length=512)
    credential_json: str | None = Field(default=None, max_length=16384)
