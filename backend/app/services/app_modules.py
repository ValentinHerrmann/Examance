"""App modules (issue #219): parts of the app a teacher may switch off to simplify it, and an admin may block per account or domain. The catalogue here is the one list; the frontend renders from it (`GET /user/capabilities`); enforcement lives in services/capabilities.py. Details: docs/dev/app_modules.md."""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta

from app.models.teacher import Teacher
from app.services.tokens import aware

# Module name -> the modules it needs (all of them; empty at a root). Order is display order; needs come first. The first need is the parent in the tree.
MODULE_NEEDS: dict[str, tuple[str, ...]] = {
    "courses": (),
    "gradebook": ("courses",),
    "participation": ("courses",),
    # Collected grades (Sammelnote, issue #443) are gradebook items with their own page.
    "collected_grades": ("gradebook",),
    "seating_plans": ("courses",),
    # A root: the library (write, print blank, share) needs no course; using a sheet in a course needs "courses" too.
    "criterion_sheets": (),
    "sheet_planning": ("criterion_sheets", "courses"),
    "team_signup": ("sheet_planning",),
    "grading": (),
    "analytics": ("grading",),
    # Teachers may grade with pen and scan afterwards: scans do not need on-screen grading.
    "scans": ("grading",),
    "omr": ("scans",),
    "onscreen_grading": ("scans",),
    # A root: filled criterion sheets are sent without exam grading; the exam's send step also needs "scans".
    "result_sharing": (),
    # Replies to objections are written in the on-screen grading view.
    "objections": ("result_sharing", "onscreen_grading"),
    "exam_timer": (),
}
MODULES = tuple(MODULE_NEEDS)

# How long "ask me later" keeps the question away.
SNOOZE = timedelta(days=2)


def _needs(name: str) -> list[str]:
    """Every module *name* needs, directly or through another, in catalogue order."""
    found: set[str] = set()
    pending = list(MODULE_NEEDS.get(name, ()))
    while pending:
        need = pending.pop()
        if need not in found:
            found.add(need)
            pending.extend(MODULE_NEEDS[need])
    return [module for module in MODULES if module in found]


def _dependents(name: str) -> list[str]:
    return [module for module in MODULES if name in _needs(module)]


def clean_blocked(names: Iterable[str]) -> list[str]:
    """Known names only, in catalogue order, each once; unknown names are dropped (a module removed in a later release)."""
    wanted = set(names)
    return [name for name in MODULES if name in wanted]


def blocked_modules(teacher: Teacher) -> set[str]:
    """Modules an admin blocked for *teacher*, with every module that needs a blocked one."""
    direct = set(teacher.blocked_modules or ())
    return {name for name in MODULES if name in direct or direct.intersection(_needs(name))}


def module_blocked(teacher: Teacher, name: str) -> bool:
    return name in blocked_modules(teacher)


def normalise_choices(current: Mapping[str, bool], change: Mapping[str, bool]) -> dict[str, bool]:
    """Merge *change* into *current*: a module switched on turns on what it needs, one switched off turns off what needs it."""
    merged = {name: bool(value) for name, value in current.items() if name in MODULE_NEEDS}
    # Switches on first, then off: in a contradictory request (need off, dependent on) off wins, whatever the key order.
    for name, value in sorted(change.items(), key=lambda item: not item[1]):
        if name not in MODULE_NEEDS:
            continue
        merged[name] = value
        followers = _needs(name) if value else _dependents(name)
        merged.update(dict.fromkeys(followers, value))
    return merged


def module_states(teacher: Teacher) -> list[dict[str, object]]:
    """The catalogue for this account: needs, admin block, the teacher's answer (None = never asked) and the effective state."""
    blocked = blocked_modules(teacher) if teacher.role == "teacher" else set(MODULES)
    choices = teacher.module_choices or {}
    states: list[dict[str, object]] = []
    on: dict[str, bool] = {}
    for name, needs in MODULE_NEEDS.items():
        choice = choices.get(name)
        on[name] = name not in blocked and choice is not False and all(on[need] for need in needs)
        states.append(
            {
                "name": name,
                "parent": needs[0] if needs else None,
                "needs": list(needs),
                "blocked": name in blocked,
                "choice": choice,
                "enabled": on[name],
            }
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
    # A module whose needs are switched off waits until they are on again.
    unanswered = any(
        not state["blocked"]
        and state["choice"] is None
        and all(need in enabled for need in MODULE_NEEDS[str(state["name"])])
        for state in states
    )
    snoozed = teacher.modules_snoozed_until
    return unanswered and (snoozed is None or aware(snoozed) <= (now or datetime.now(UTC)))
