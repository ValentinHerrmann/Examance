"""One factor proven again inside a request (`services/step_up.py`)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.passwords import PASSWORD_MAX_LENGTH


class FactorConfirmation(BaseModel):
    """One factor proven again: `password`; `totp` or `backup_code` with `code`; or `passkey` with a ceremony from `POST /webauthn/login/options` (`handle`, `challenge_b64`, `credential_json`)."""

    factor: Literal["password", "totp", "backup_code", "passkey"]
    password: str | None = Field(default=None, max_length=PASSWORD_MAX_LENGTH)
    code: str | None = Field(default=None, min_length=4, max_length=64)
    handle: str | None = Field(default=None, max_length=512)
    challenge_b64: str | None = Field(default=None, max_length=512)
    credential_json: str | None = Field(default=None, max_length=16384)


class FactorChangeRequest(BaseModel):
    """A request that adds a sign-in factor or replaces the backup codes; the first set-up of an account needs no `confirmation`."""

    confirmation: FactorConfirmation | None = None
