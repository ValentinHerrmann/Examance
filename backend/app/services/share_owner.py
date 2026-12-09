"""What a result share or delivery status belongs to: an exam, or one criterion-sheet use of a course (issue #427, docs/dev/result_sharing.md)."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement


@dataclass(frozen=True)
class ShareOwner:
    """Exactly one of *exam_id* and *course_id*; a course owner also carries *scope_key*, the sheet use's pseudonym, opaque to the server."""

    exam_id: uuid.UUID | None = None
    course_id: uuid.UUID | None = None
    scope_key: str | None = None

    @classmethod
    def exam(cls, exam_id: uuid.UUID) -> ShareOwner:
        return cls(exam_id=exam_id)

    @classmethod
    def sheet(cls, course_id: uuid.UUID, scope_key: str) -> ShareOwner:
        return cls(course_id=course_id, scope_key=scope_key)

    @property
    def group(self) -> str:
        """The blob group of the owner's share files: its exam or course id."""
        return str(self.exam_id or self.course_id)

    @property
    def audit_target(self) -> uuid.UUID:
        target = self.exam_id or self.course_id
        assert target is not None  # noqa: S101 - the constructors always set one
        return target

    def where(self, model: Any) -> list[ColumnElement[bool]]:
        """The filter for *model*'s rows of this owner (`ResultShare` or `ResultDelivery`)."""
        if self.exam_id is not None:
            return [model.exam_id == self.exam_id]
        return [model.course_id == self.course_id, model.scope_key == self.scope_key]

    def columns(self) -> dict[str, Any]:
        return {"exam_id": self.exam_id, "course_id": self.course_id, "scope_key": self.scope_key}
