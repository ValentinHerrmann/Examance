"""Anonymous error reports from the public student pages (`/result`, `/teams`). Carries no link, code, name, URL or full user agent; see docs/data_flow_and_security.md."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ClientReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page: Literal["result", "teams"]
    stage: Literal["boot", "open", "decrypt", "viewer", "submit"]
    error: str = Field(max_length=160)
    status: int | None = Field(default=None, ge=0, le=599)
    browser: str = Field(max_length=80)
    version: str = Field(max_length=60)
