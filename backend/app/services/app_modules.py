"""App modules (issue #219): parts of the app a teacher may switch off to simplify it, and an admin may block per account or domain. The catalogue here is the one list; the frontend renders from it (`GET /user/capabilities`); enforcement lives in services/capabilities.py. Details: docs/dev/app_modules.md."""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta

from app.models.teacher import Teacher
from app.services.tokens import aware

# Module name -> the module it needs (None at a root). Order is display order; a parent comes before its children.
MODULE_PARENTS: dict[str, str | None] = {
    "courses": None,
    "gradebook": "courses",
    "participation": "courses",
    "grading": None,
    "scan_grading": "grading",
    "omr": "scan_grading",
    "analytics": "grading",
    # A root: filled criterion sheets are sent without exam grading; the exam's share step also needs "grading".
    "result_sharing": None,
    "objections": "result_sharing",
    "exam_timer": None,
}
MODULES = tuple(MODULE_PARENTS)

# How long "ask me later" keeps the question away.
SNOOZE = timedelta(days=2)


def _ancestors(name: str) -> list[str]:
    chain: list[str] = []
    parent = MODULE_PARENTS.get(name)
    while parent is not None:
        chain.append(parent)
        parent = MODULE_PARENTS[parent]
    return chain


def _descendants(name: str) -> list[str]:
    return [child for child in MODULES if name in _ancestors(child)]


def clean_blocked(names: Iterable[str]) -> list[str]:
    """Known names only, in catalogue order, each once; unknown names are dropped (a module removed in a later release)."""
    wanted = set(names)
    return [name for name in MODULES if name in wanted]


def blocked_modules(teacher: Teacher) -> set[str]:
    """Modules an admin blocked for *teacher*, with every module that needs a blocked one."""
    direct = set(teacher.blocked_modules or ())
    return {name for name in MODULES if name in direct or direct.intersection(_ancestors(name))}


def module_blocked(teacher: Teacher, name: str) -> bool:
    return name in blocked_modules(teacher)


def normalise_choices(current: Mapping[str, bool], change: Mapping[str, bool]) -> dict[str, bool]:
    """Merge *change* into *current*: a module switched on turns its parents on, one switched off turns its children off."""
    merged = {name: bool(value) for name, value in current.items() if name in MODULE_PARENTS}
    # Switches on first, then off: in a contradictory request (parent off, child on) off wins, whatever the key order.
    for name, value in sorted(change.items(), key=lambda item: not item[1]):
        if name not in MODULE_PARENTS:
            continue
        merged[name] = value
        followers = _ancestors(name) if value else _descendants(name)
        merged.update(dict.fromkeys(followers, value))
    return merged


def module_states(teacher: Teacher) -> list[dict[str, object]]:
    """The catalogue for this account: parent, admin block, the teacher's answer (None = never asked) and the effective state."""
    blocked = blocked_modules(teacher) if teacher.role == "teacher" else set(MODULES)
    choices = teacher.module_choices or {}
    states: list[dict[str, object]] = []
    on: dict[str, bool] = {}
    for name, parent in MODULE_PARENTS.items():
        choice = choices.get(name)
        on[name] = (
            name not in blocked
            and choice is not False
            and (parent is None or on[parent])
        )
        states.append(
            {"name": name, "parent": parent, "blocked": name in blocked, "choice": choice, "enabled": on[name]}
        )
    return states


def snooze_until(now: datetime | None = None) -> datetime:
    return (now or datetime.now(UTC)) + SNOOZE


def question_due(teacher: Teacher, now: datetime | None = None) -> bool:
    """Ask now: a teacher with a module they may use but never answered (new account, or a module from a later release), unless snoozed."""
    if teacher.role != "teacher":
        return False
    states = module_states(teacher)
    enabled = {state["name"] for state in states if state["enabled"]}
    # A module under a switched-off parent waits until the parent is on again.
    unanswered = any(
        not state["blocked"]
        and state["choice"] is None
        and (state["parent"] is None or state["parent"] in enabled)
        for state in states
    )
    snoozed = teacher.modules_snoozed_until
    return unanswered and (snoozed is None or aware(snoozed) <= (now or datetime.now(UTC)))
