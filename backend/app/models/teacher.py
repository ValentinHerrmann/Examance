"""Teacher (user) model."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Integer,
    String,
    false,
    func,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

# Storage modes (docs/dev/storage_modes.md). Exams and exercises always live on the server; the mode only decides whether grading results do too ("all-server") or stay in one browser ("hybrid"). Which modes an account may use: app/services/capabilities.py.
STORAGE_MODES = ("all-server", "hybrid")


class Teacher(Base):
    __tablename__ = "teachers"
    __table_args__ = (
        CheckConstraint(
            "storage_mode IS NULL OR storage_mode IN ('all-server', 'hybrid')",
            name="ck_teachers_storage_mode",
        ),
        CheckConstraint(
            "grading_controls_side IS NULL OR grading_controls_side IN ('left', 'right')",
            name="ck_teachers_grading_controls_side",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    # Argon2id; None until the teacher sets a password via the reset link.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # The password an admin blocked, until a new one is set: refused as the new one, never accepted for a sign-in.
    blocked_password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(
        Enum("teacher", "admin", name="teacher_role"),
        nullable=False,
        default="teacher",
    )
    # Mirror of the Redis-held login cooloff (app/services/login_throttle.py), so flushing Redis cannot silently clear a lock and an operator can read the state out of the database. Always in the future or None; never permanent.
    locked_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Factor activity, shown on the security page. Null means "not recorded since this shipped" — deliberately not backfilled from created_at, which would state a change that may never have happened.
    password_changed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Sessions count only from here (`jwt.session_mark`); written by `auth_session.end_all_access` alone. Null = never ended.
    sessions_valid_from: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    password_last_used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # The account's storage mode. Null until the teacher chooses one explicitly; there is no default, and nothing writes it implicitly. Every browser of the account follows this value.
    storage_mode: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # When an admin (or an always-allowed domain) approved the account; null = pending, which holds no token of any kind (`advance_sign_in` in services/auth_session.py, app/dependencies.py). No default on purpose: a write path that forgets it locks the account out, never one in.
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Optional note a self-registered teacher leaves for the approving admin. Erased on approval.
    registration_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Admin-set switches (app/services/capabilities.py): server results, server LaTeX, sharing. Python and server defaults are both needed, or a fresh row leaves them unloaded.
    allow_server_results: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    allow_server_latex: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    allow_exercise_sharing: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Sending graded results to students through Artemis / e-mail (issue #209); on like the other switches, an admin may turn it off.
    allow_result_delivery: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Students form their own teams through a class link (issue #434); on like the other switches, an admin may turn it off.
    allow_student_signup: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # Agent tokens for the local MCP bridge, and student data through them (issue #361); off unless an admin allows them.
    allow_agent_access: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    allow_agent_student_data: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    # The teacher's own pause (issue #65): hides everything they share, keeps the per-group choice.
    sharing_paused: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    # Answer to the share question after saving an exercise (issue #263): null asks, true always shares, false never.
    share_new_exercises: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Answer to the share question on exam creation (issue #251): null asks, true always shares, false never.
    share_new_exams: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Mail on a student's objection (issue #226): null = on, false = off.
    review_mail: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Side of the grading controls (issue #328): null = left (right-handed), "right" for left-handed teachers.
    grading_controls_side: Mapped[str | None] = mapped_column(String(8), nullable=True)
    # Scribbling over pen marks and stamps erases them (issue #330): null = on, false = off.
    grading_scratch_out: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Exercise editor preview shows pages drawn from the engine instead of the exact PDF (issue #352): null = on.
    preview_drawn_pages: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Months after which students without an active course are offered for deletion (issue #374): null = 24.
    roster_reminder_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # LaTeX packages added to every document of the account (#108, app/services/latex_packages.py).
    latex_packages: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    # Load every subject package in every document instead of only the ones it uses (issue #341).
    latex_all_subject_packages: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    # The account's changes to the four layout templates of the exam Layout step (issue #279); null = all built-in.
    layout_templates: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    # Room layouts (tables and board side) the seating plans link to; plaintext, no pupil data. Null = none.
    room_layouts: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    # App modules an admin blocked for this account (issue #219, app/services/app_modules.py); null = none.
    blocked_modules: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    # The teacher's own on/off per app module; a missing name was never asked (reads as on). Null = never asked.
    module_choices: Mapped[dict[str, bool] | None] = mapped_column(JSON, nullable=True)
    # "Ask me later" on the module question: not asked again before this time.
    modules_snoozed_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    def __repr__(self) -> str:
        return f"Teacher(id={self.id!r}, email={self.email!r}, role={self.role!r})"
