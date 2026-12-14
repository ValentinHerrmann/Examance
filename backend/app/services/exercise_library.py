"""Lookups and edits shared by the exercise library routes: filters, own groups, metadata."""
from __future__ import annotations

import uuid
from collections.abc import Mapping

from fastapi import status
from sqlalchemy import Select, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import api_error
from app.models.exercise import Exercise
from app.models.exercise_group import ExerciseGroup
from app.models.teacher import Teacher
from app.schemas.exam import ExerciseGroupUpdate, ExerciseUpdate

#: Organisation fields a group shares with every row in it.
GROUP_METADATA_FIELDS = ("name", "topic_tag", "grade", "subject")
#: Optional text columns an empty string clears (stored as NULL); null or an absent field keeps them (#469).
CLEARABLE_TEXT_FIELDS = frozenset({"topic_tag", "grade", "subject", "variant_key"})


def cleared(name: str, value: object) -> object:
    """*value* as stored: a blank string in a clearable column becomes NULL."""
    if name in CLEARABLE_TEXT_FIELDS and isinstance(value, str) and not value.strip():
        return None
    return value


def filtered[*Ts](
    query: Select[*Ts],
    topic_tag: str | None,
    grade: str | None,
    subject: str | None,
    search: str | None,
) -> Select[*Ts]:
    if topic_tag:
        query = query.where(Exercise.topic_tag == topic_tag)
    if grade:
        query = query.where(Exercise.grade == grade)
    if subject:
        query = query.where(Exercise.subject == subject)
    if search:
        # autoescape: a "%" or "_" in the search is a literal character, not a wildcard.
        query = query.where(
            or_(
                *(
                    column.icontains(search, autoescape=True)
                    for column in (
                        Exercise.name,
                        Exercise.latex_body,
                        Exercise.topic_tag,
                        Exercise.grade,
                        Exercise.subject,
                        Exercise.variant_key,
                    )
                )
            )
        )
    return query


async def get_own_group(
    group_id: uuid.UUID, teacher_id: uuid.UUID, db: AsyncSession, *, lock: bool = False
) -> ExerciseGroup:
    """Return the group only if *teacher_id* owns it, else 404. *lock* serializes group writers."""
    query = select(ExerciseGroup).where(
        ExerciseGroup.id == group_id,
        ExerciseGroup.teacher_id == teacher_id,
    )
    group = (await db.execute(query.with_for_update() if lock else query)).scalar_one_or_none()
    if group is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "Exercise group not found",
            "ERR_EXERCISE_GROUP_NOT_FOUND",
        )
    return group


async def group_of(ex: Exercise, teacher: Teacher, db: AsyncSession) -> ExerciseGroup:
    """The own group of *ex*, created (and *ex* moved into it) for a loose exercise."""
    if ex.exercise_group_id is not None:
        return await get_own_group(ex.exercise_group_id, teacher.id, db)
    group = ExerciseGroup(
        teacher_id=teacher.id,
        name=ex.name or "Untitled Group",
        topic_tag=ex.topic_tag,
        grade=ex.grade,
        subject=ex.subject,
    )
    db.add(group)
    await db.flush()
    ex.exercise_group_id = group.id
    return group


def metadata_changes(body: ExerciseGroupUpdate | ExerciseUpdate) -> dict[str, object]:
    """The group metadata a request sets; null leaves a field alone, an empty string clears topic, grade or subject."""
    values = {name: getattr(body, name) for name in GROUP_METADATA_FIELDS}
    return {name: cleared(name, value) for name, value in values.items() if value is not None}


async def cascade_group_metadata(
    group_id: uuid.UUID, teacher_id: uuid.UUID, changes: Mapping[str, object], db: AsyncSession
) -> None:
    """Write *changes* onto the group and every row in it. Both are scoped to the owner, so a shared group id can never reach another account's rows."""
    group = await db.get(ExerciseGroup, group_id)
    members = (
        await db.execute(
            select(Exercise).where(
                Exercise.exercise_group_id == group_id, Exercise.teacher_id == teacher_id
            )
        )
    ).scalars()
    owned = [group] if group is not None and group.teacher_id == teacher_id else []
    for row in (*owned, *members):
        for name, value in changes.items():
            setattr(row, name, value)
