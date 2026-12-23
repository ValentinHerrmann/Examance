"""Pydantic schemas for agent tokens and the agent-only endpoints (issue #361)."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.latex_packages import AccountLatexPackages
from app.schemas.step_up import FactorConfirmation
from app.services.agent_scopes import ALL_SCOPES

AgentLifetimeDays = Literal[1, 7, 30, 90]


class AgentEnvelopeIn(BaseModel):
    """The data key wrapped in the browser under HKDF(keySecret); AAD `<teacher id>|agent|<key id base64url>|<envelope version>` as for every wrap."""

    kdf: Literal["hkdf"]
    kdf_salt_b64: str
    kdf_params: dict[str, int] = Field(default_factory=dict)
    wrapped_bundle_b64: str
    wrap_iv_b64: str
    key_id_b64: str
    envelope_version: int = 1


class AgentTokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    lifetime_days: AgentLifetimeDays = 30
    scopes: list[str] = Field(min_length=1, max_length=len(ALL_SCOPES))
    # Required exactly when a student scope is asked for: the bridge cannot open student data without it.
    envelope: AgentEnvelopeIn | None = None
    confirmation: FactorConfirmation


class AgentTokenOut(BaseModel):
    id: uuid.UUID
    name: str
    scopes: list[str]
    # The subset the account may use right now (admin switches, sharing, LaTeX, storage mode).
    effective_scopes: list[str]
    has_key_envelope: bool
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None
    last_bridge_version: str | None
    bridge_outdated: bool


class AgentScopeInfo(BaseModel):
    """One scope as the token dialog renders it: display order, whether it touches student data, the scopes it needs, and why it is unavailable now (None = available)."""

    scope: str
    student_data: bool
    requires: list[str] = []
    unavailable_reason: str | None


class AgentTokenList(BaseModel):
    tokens: list[AgentTokenOut]
    server_version: str
    min_bridge_version: str
    scopes: list[AgentScopeInfo]


class AgentTokenCreated(BaseModel):
    """Shown once. `token` is the server part; the browser appends `.<keySecret>` for the bridge."""

    token: str
    agent_token: AgentTokenOut


class AgentEnvelopeOut(BaseModel):
    teacher_id: uuid.UUID
    kdf: str
    kdf_salt_b64: str
    kdf_params: dict[str, int]
    wrapped_bundle_b64: str
    wrap_iv_b64: str
    key_id_b64: str
    envelope_version: int


class AgentWhoami(BaseModel):
    teacher_id: uuid.UUID
    # The bridge derives the session nonce from it (getUserSessionNonce), as the browser does.
    email: str
    token_id: uuid.UUID
    token_name: str
    scopes: list[str]
    effective_scopes: list[str]
    storage_mode: str | None
    expires_at: datetime
    server_version: str
    min_bridge_version: str
    # The account's LaTeX packages, so the bridge builds documents like the app (`/user/latex-packages` is closed to tokens); only with a LaTeX-read scope.
    latex_packages: AccountLatexPackages | None = None
    # The server's retention window, so the bridge's new exams get a date it accepts (`/user/capabilities` is closed to tokens).
    retention_min_days: int = 0
    retention_max_days: int = 3650
