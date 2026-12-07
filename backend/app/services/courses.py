"""Server side of courses and persistent students (issue #374, docs/dev/courses.md)."""
from __future__ import annotations

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import Course, CourseEnrolment, RosterStudent
from app.models.gradebook import GradeEntry, GradeItem
from app.models.participation import ParticipationNote
from app.models.teacher import Teacher
from app.services import trash
from app.services.tokens import rowcount


async def purge_server_roster(db: AsyncSession, teacher: Teacher) -> int:
    """Erase the teacher's server copy of pupil data outside exams: gradebook, participation notes, enrolments, persistent students, sealed course details (titles stay) and their trash entries. Returns the number of students."""
    await trash.purge_roster_trash(db, teacher)
    await db.execute(delete(GradeEntry).where(GradeEntry.teacher_id == teacher.id))
    await db.execute(delete(GradeItem).where(GradeItem.teacher_id == teacher.id))
    await db.execute(delete(ParticipationNote).where(ParticipationNote.teacher_id == teacher.id))
    await db.execute(delete(CourseEnrolment).where(CourseEnrolment.teacher_id == teacher.id))
    result = await db.execute(delete(RosterStudent).where(RosterStudent.teacher_id == teacher.id))
    await db.execute(
        update(Course)
        .where(Course.teacher_id == teacher.id)
        .values(details_ciphertext=None, details_iv=None, details_key_id=None)
    )
    return rowcount(result)
