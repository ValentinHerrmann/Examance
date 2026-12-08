"""Schemas for the account's room layouts (/user/rooms), which seating plans link to."""
from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_GRID = 20
MAX_ROOMS = 100
_CELL = re.compile(r"^\d{1,2},\d{1,2}$")


class Room(BaseModel):
    """One room: grid size, board side and the cells that hold a table ("col,row", zero-based)."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=60)
    cols: int = Field(ge=1, le=MAX_GRID)
    rows: int = Field(ge=1, le=MAX_GRID)
    front: Literal["top", "bottom"] = "top"
    cells: list[str] = Field(default_factory=list, max_length=MAX_GRID * MAX_GRID)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def cells_in_grid(self) -> Room:
        seen: set[str] = set()
        for cell in self.cells:
            if not _CELL.match(cell) or cell in seen:
                raise ValueError("Room cells must be unique 'col,row' pairs.")
            col, row = (int(part) for part in cell.split(","))
            if col >= self.cols or row >= self.rows:
                raise ValueError("Room cells must lie inside the grid.")
            seen.add(cell)
        return self


class Rooms(BaseModel):
    rooms: list[Room] = Field(default_factory=list, max_length=MAX_ROOMS)
