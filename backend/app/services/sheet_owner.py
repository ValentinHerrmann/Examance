"""The sheet-use owner dependency of the sheet-share and team-signup routes (issue #427)."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import Depends, Path

from app.dependencies import DB, TeachingTeacher
from app.services import sealed_rows
from app.services.share_owner import ShareOwner

_HEX64 = r"^[0-9a-f]{64}$"


async def get_sheet_owner(
    course_id: uuid.UUID,
    scope_key: Annotated[str, Path(pattern=_HEX64)],
    db: DB,
    teacher: TeachingTeacher,
) -> ShareOwner:
    """The sheet use of the teacher's course; missing and foreign courses answer the same 404."""
    await sealed_rows.own_course(db, teacher, course_id)
    return ShareOwner.sheet(course_id, scope_key)


SheetOwner = Annotated[ShareOwner, Depends(get_sheet_owner)]
