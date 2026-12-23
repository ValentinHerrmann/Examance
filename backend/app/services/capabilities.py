"""What an account may use (issue #53), decided only here. Admin switches: `allow_server_results` (all-server), `allow_server_latex`, `allow_exercise_sharing` (issue #65), `allow_result_delivery` (issue #209), `allow_student_signup` (issue #434), `allow_agent_access` and `allow_agent_student_data` (issue #361), and the app modules an admin blocked (issue #219, `services/app_modules.py`). The frontend renders from `capabilities_for`; endpoints enforce it."""
from __future__ import annotations

from collections.abc import Awaitable, Callable, Collection
from dataclasses import dataclass, field

from fastapi import Depends, HTTPException, Request, status

from app.config import settings
from app.dependencies import get_teaching_teacher
from app.errors import api_error
from app.models.teacher import STORAGE_MODES, Teacher
from app.services import email as email_svc
from app.services.agent_scopes import (
    ALL_SCOPES,
    COMPILE_SERVER,
    LIBRARY_SHARED,
    RESULTS_READ,
    STATISTICS_ANONYMISED,
    STUDENT_SCOPES,
)
from app.services.app_modules import MODULE_NEEDS, module_blocked

# The switches an admin can set per account, by their API name. Order is display order.
ACCOUNT_FEATURES = (
    "server_results",
    "server_latex",
    "exercise_sharing",
    "result_delivery",
    "student_signup",
    "agent_access",
    "agent_student_data",
)


@dataclass(frozen=True)
class Capabilities:
    allowed_storage_modes: tuple[str, ...]
    features: dict[str, bool] = field(default_factory=dict)
    # The window a retention date must fall in (days from today), so the client checks it like `schemas/exam.py` does.
    retention_min_days: int = field(default_factory=lambda: settings.RETENTION_MIN_DAYS)
    retention_max_days: int = field(default_factory=lambda: settings.RETENTION_MAX_DAYS)


def mail_configured() -> bool:
    """Whether this server can send result mails (an SMTP host, or dev, which logs them)."""
    return bool(settings.SMTP_HOST) or settings.is_dev


def result_mailbox_configured() -> bool:
    """Whether the result mailbox is set up: result mails are sent from it and its bounces are watched (issue #221)."""
    return email_svc.result_sender() is not None


def account_features(teacher: Teacher) -> dict[str, bool]:
    """The admin-set switches of *teacher*, keyed as in `ACCOUNT_FEATURES`."""
    return {
        "server_results": teacher.allow_server_results,
        "server_latex": teacher.allow_server_latex,
        "exercise_sharing": teacher.allow_exercise_sharing,
        "result_delivery": teacher.allow_result_delivery,
        "student_signup": teacher.allow_student_signup,
        "agent_access": teacher.allow_agent_access,
        # Without agent access the student switch means nothing, so it never reads as on alone.
        "agent_student_data": teacher.allow_agent_access and teacher.allow_agent_student_data,
    }


def capabilities_for(teacher: Teacher) -> Capabilities:
    """Storage modes and features `teacher` may use; none for an admin account (issue #58)."""
    if teacher.role != "teacher":
        return Capabilities(
            allowed_storage_modes=(),
            features={
                **dict.fromkeys((*ACCOUNT_FEATURES, "training_donation", "result_mail", "result_bounces"), False),
                "server_latex_installed": settings.server_latex_available,
            },
        )
    return Capabilities(
        allowed_storage_modes=(
            STORAGE_MODES if teacher.allow_server_results else ("hybrid",)
        ),
        features={
            **account_features(teacher),
            "server_latex": teacher.allow_server_latex and settings.server_latex_available,
            # About the server, not the account: the reason to show when `server_latex` is off, and whether the admin's switch does anything.
            "server_latex_installed": settings.server_latex_available,
            # Donated crops come from the MC detection, so a blocked OMR module withdraws the offer.
            "training_donation": settings.TRAINING_DONATION_ENABLED and not module_blocked(teacher, "omr"),
            "result_mail": teacher.allow_result_delivery and mail_configured(),
            # Whether the share dialog waits for bounces after an e-mail run (issue #221).
            "result_bounces": teacher.allow_result_delivery
            and mail_configured()
            and result_mailbox_configured(),
        },
    )


def _not_allowed(detail: str | dict[str, str]) -> HTTPException:
    return api_error(status.HTTP_403_FORBIDDEN, detail, "ERR_FEATURE_NOT_ALLOWED")


# Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
async def require_server_latex(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:  # NOSONAR(S7503)
    """The signed-in teacher, if their account may compile LaTeX on the server."""
    if not capabilities_for(teacher).features.get("server_latex"):
        raise _not_allowed("Server-side LaTeX compilation is not enabled for this account or not available on this server.")
    return teacher


def ensure_exercise_sharing(teacher: Teacher) -> None:
    """403 unless the account may share, browse, copy and resync exercises."""
    if not teacher.allow_exercise_sharing:
        raise _not_allowed("Exercise sharing is not enabled for this account.")


# Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
async def require_exercise_sharing(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:  # NOSONAR(S7503)
    """The signed-in teacher, if their account may share, browse, copy and resync exercises."""
    ensure_exercise_sharing(teacher)
    return teacher


def require_result_delivery(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:
    """The signed-in teacher, if their account may send graded results to students (Artemis, e-mail)."""
    if not teacher.allow_result_delivery:
        raise _not_allowed("Result delivery is not enabled for this account.")
    return teacher


# Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
async def require_student_signup(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:  # NOSONAR(S7503) # noqa: RUF029
    """The signed-in teacher, if their account may let students form teams through a class link."""
    if not teacher.allow_student_signup:
        raise _not_allowed("Team sign-up links are not enabled for this account.")
    return teacher


# Names on each request why a hybrid account's browser writes results to the server: `move` (resultsMover.ts, before the mode is committed) or `erasure` (taking a person out of a kept server copy). Per request, so no stored state can expire during a long move or outlive an interrupted one.
RESULTS_WRITE_HEADER = "X-Results-Write"
_RESULTS_WRITES = frozenset({"move", "erasure"})


def server_results_writable(teacher: Teacher) -> bool:
    """Whether results of *teacher* live on the server: not in hybrid, and not where an admin switched it off, except while a revoked account is still in "all-server" (its results are not moved out yet). An account that never chose may write: its first choice moves before it commits."""
    if teacher.storage_mode == "all-server":
        return True
    return teacher.storage_mode != "hybrid" and teacher.allow_server_results


# Async without await on purpose: keeps the dependency on the event loop, and courses.py awaits it.
async def require_server_results_writable(  # NOSONAR(S7503) # noqa: RUF029
    request: Request, teacher: Teacher = Depends(get_teaching_teacher)
) -> Teacher:
    """The signed-in teacher, if this request may write grading results to the server. Reads and deletes are never gated (move, erasure need them)."""
    if server_results_writable(teacher):
        return teacher
    if not teacher.allow_server_results:
        raise _not_allowed("Storing grading results on the server is not enabled for this account.")
    if request.headers.get(RESULTS_WRITE_HEADER) in _RESULTS_WRITES:
        return teacher
    # 503, not 403: every version of the web app keeps a queued write on 5xx and drops it on 4xx.
    raise api_error(
        status.HTTP_503_SERVICE_UNAVAILABLE,
        "This account keeps its results in the browser. Reload the page, then try again; your entries stay in this browser.",
        "ERR_RESULTS_IN_BROWSER",
    )


# Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
async def require_agent_access(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:  # NOSONAR(S7503) # noqa: RUF029
    """The signed-in teacher, if their account may create agent tokens for the MCP bridge (issue #361)."""
    if not capabilities_for(teacher).features.get("agent_access"):
        raise _not_allowed("Agent access is not enabled for this account.")
    return teacher


def agent_scope_allowed(teacher: Teacher, scope: str) -> str | None:
    """None if *teacher* may use agent token *scope* now, else the reason code; the one decision point, re-run on every agent request."""
    if scope not in ALL_SCOPES:
        return "unknown_scope"
    features = capabilities_for(teacher).features
    if not features.get("agent_access"):
        return "agent_access"
    if scope == LIBRARY_SHARED and not features.get("exercise_sharing"):
        return "exercise_sharing"
    if scope == COMPILE_SERVER and not features.get("server_latex"):
        return "server_latex"
    if scope in STUDENT_SCOPES:
        if not features.get("agent_student_data"):
            return "agent_student_data"
        # In hybrid mode results live only in the browser; the server holds nothing to hand out.
        if teacher.storage_mode != "all-server":
            return "storage_mode"
    return None


def agent_extra_scopes(teacher: Teacher, token_scopes: Collection[str]) -> frozenset[str]:
    """Grants on top of the effective scopes: `results:read` blocked only by hybrid mode still reads the anonymised statistics, which always live on the server (issue #480)."""
    if RESULTS_READ not in token_scopes or teacher.storage_mode != "hybrid":
        return frozenset()
    # Only the mode may block: the admin switches still apply.
    if agent_scope_allowed(teacher, RESULTS_READ) != "storage_mode":
        return frozenset()
    return frozenset({STATISTICS_ANONYMISED})


def ensure_module(teacher: Teacher, name: str) -> None:
    """403 if an admin blocked app module *name* for *teacher* (issue #219). Only for modules that load the server or write personal data; the teacher's own choice is never enforced here."""
    if module_blocked(teacher, name):
        # Named, so the app can tell a blocked module from an account that stores no results on the server.
        raise _not_allowed(
            {"message": "This feature is turned off for this account by an administrator.", "module": name}
        )


def require_module(*names: str) -> Callable[..., Awaitable[Teacher]]:
    """Route dependency: the signed-in teacher, unless an admin blocked every one of *names* (any one suffices: e.g. grade rows serve the gradebook, criterion sheets and participation). Reads and deletes stay ungated so existing data can be seen and removed."""
    unknown = [name for name in names if name not in MODULE_NEEDS]
    if not names or unknown:
        raise ValueError(f"unknown modules {unknown!r}")

    # Async without await on purpose: keeps the dependency on the event loop, not the threadpool.
    async def dependency(teacher: Teacher = Depends(get_teaching_teacher)) -> Teacher:  # NOSONAR(S7503) # noqa: RUF029
        if all(module_blocked(teacher, name) for name in names):
            ensure_module(teacher, names[0])
        return teacher

    return dependency
