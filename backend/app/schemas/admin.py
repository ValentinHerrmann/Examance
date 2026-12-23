"""Pydantic schemas for Admin endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class AuditLogResponse(BaseModel):
    id: uuid.UUID
    teacher_id: uuid.UUID | None
    teacher_email: str
    action: str
    created_at: datetime


class AccountFeatures(BaseModel):
    """The per-account admin switches (app/services/capabilities.py): server_results ("all-server" allowed), server_latex (server-side compile), exercise_sharing (sharing/copying, issue #65), result_delivery (Artemis / e-mail delivery, issue #209), student_signup (team sign-up links, issue #434), agent_access and agent_student_data (MCP bridge, issue #361; off by default), blocked_modules (issue #219)."""

    model_config = ConfigDict(extra="forbid")

    server_results: bool = True
    server_latex: bool = True
    exercise_sharing: bool = True
    result_delivery: bool = True
    student_signup: bool = True
    agent_access: bool = False
    agent_student_data: bool = False
    # App modules hidden from the account (issue #219, app/services/app_modules.py); unknown names are dropped.
    blocked_modules: list[str] = Field(default_factory=list, max_length=32)


class AccountFeaturesUpdate(BaseModel):
    """A partial change of `AccountFeatures`; omitted switches stay as they are."""

    model_config = ConfigDict(extra="forbid")

    server_results: bool | None = None
    server_latex: bool | None = None
    exercise_sharing: bool | None = None
    result_delivery: bool | None = None
    student_signup: bool | None = None
    agent_access: bool | None = None
    agent_student_data: bool | None = None
    blocked_modules: list[str] | None = Field(default=None, max_length=32)


class AdminCreateUserRequest(BaseModel):
    """An invitation: the account is created approved, the address counts as verified."""

    email: EmailStr
    role: Literal["teacher", "admin"] = "teacher"
    features: AccountFeatures = Field(default_factory=AccountFeatures)


class AdminApproveRequest(BaseModel):
    features: AccountFeatures = Field(default_factory=AccountFeatures)


class AdminUserResponse(BaseModel):
    id: uuid.UUID
    email: str
    role: Literal["teacher", "admin"]
    created_at: datetime
    # Null while the account waits for approval.
    approved_at: datetime | None
    # The registrant's note to the admin; only set while pending.
    registration_note: str | None
    features: AccountFeatures
    # False for an invitation nobody has accepted yet ("resend invite"), or after an admin blocked the password.
    password_set: bool
    # The password was blocked with the factors and no new one is set yet.
    password_blocked: bool


class AdminUserList(BaseModel):
    items: list[AdminUserResponse]
    total: int


class AllowedDomainRequest(BaseModel):
    domain: str = Field(min_length=1, max_length=254)
    features: AccountFeatures = Field(default_factory=AccountFeatures)


class AllowedDomainResponse(BaseModel):
    id: uuid.UUID
    domain: str
    features: AccountFeatures
    created_at: datetime


class AdminCreateUserResponse(BaseModel):
    id: uuid.UUID
    email: str
    role: Literal["teacher", "admin"]
    created_at: datetime
    password_reset_sent: bool = True


class AdminResetFactorsRequest(BaseModel):
    """Why the factors go. `device_lost` keeps the password; `suspected_misuse` blocks it too and mails a link for a new one."""

    reason: Literal["device_lost", "suspected_misuse"]


class AdminResetFactorsResponse(BaseModel):
    user: AdminUserResponse
    # Null when the account keeps its password and needs no link.
    password_reset_sent: bool | None


class AdminResetPasswordResponse(BaseModel):
    message: str
    user_id: uuid.UUID
    password_reset_sent: bool = True
