"""Agent token scopes and the default-deny route table (issue #361, docs/dev/agent_bridge.md). An agent token reaches only the routes listed here; never add an /auth, /keys, /user, /admin, trash purge, sharing/delivery or agent-token route."""

from __future__ import annotations

from collections.abc import Sequence

from fastapi.routing import iter_route_contexts
from starlette.routing import BaseRoute

EXERCISES_READ = "exercises:read"
EXERCISES_WRITE = "exercises:write"
EXAMS_READ = "exams:read"
EXAMS_WRITE = "exams:write"
RUBRICS_READ = "rubrics:read"
RUBRICS_WRITE = "rubrics:write"
LIBRARY_SHARED = "library:shared"
COMPILE_SERVER = "compile:server"
RESULTS_READ = "results:read"
STUDENTS_READ = "students:read"
SCANS_READ = "scans:read"
SCORES_WRITE = "scores:write"
ANNOTATIONS_WRITE = "annotations:write"
GRADEBOOK_READ = "gradebook:read"
GRADEBOOK_WRITE = "gradebook:write"
GRADES_SUGGEST = "grades:suggest"
SEATING_READ = "seating:read"
SEATING_WRITE = "seating:write"
PARTICIPATION_READ = "participation:read"

# Display order of the token dialog; student scopes need `allow_agent_student_data` and "all-server".
CONTENT_SCOPES = (
    EXERCISES_READ,
    EXERCISES_WRITE,
    EXAMS_READ,
    EXAMS_WRITE,
    RUBRICS_READ,
    RUBRICS_WRITE,
    LIBRARY_SHARED,
    COMPILE_SERVER,
)
STUDENT_SCOPES = (
    RESULTS_READ,
    STUDENTS_READ,
    SCANS_READ,
    SCORES_WRITE,
    ANNOTATIONS_WRITE,
    GRADEBOOK_READ,
    GRADEBOOK_WRITE,
    GRADES_SUGGEST,
    SEATING_READ,
    SEATING_WRITE,
    PARTICIPATION_READ,
)
ALL_SCOPES = CONTENT_SCOPES + STUDENT_SCOPES
# Never on a token: `capabilities.agent_extra_scopes` grants it to `results:read` that only hybrid mode blocks, since the anonymised statistics always live on the server (issue #480).
STATISTICS_ANONYMISED = "statistics:anonymised"
# Scopes that only make sense with others: every edit reads the row first (issue #378: MC answer keys, exam item lists), suggestions sit in sealed rows the bridge must read first, and marks on a scan come with the score row they add up to.
SCOPE_REQUIRES: dict[str, tuple[str, ...]] = {
    EXERCISES_WRITE: (EXERCISES_READ,),
    EXAMS_WRITE: (EXAMS_READ, EXERCISES_READ),
    RUBRICS_WRITE: (RUBRICS_READ,),
    SCORES_WRITE: (RESULTS_READ,),
    ANNOTATIONS_WRITE: (SCANS_READ, SCORES_WRITE),
    # A sheet use is built from a library sheet; criterion suggestions sit in sealed rows the bridge reads first.
    GRADEBOOK_WRITE: (GRADEBOOK_READ, RUBRICS_READ),
    GRADES_SUGGEST: (GRADEBOOK_READ,),
    # Reseating re-reads the course record it rewrites.
    SEATING_WRITE: (SEATING_READ,),
}

_V1 = "/api/v1"
_LATEX_READ = frozenset({EXERCISES_READ, EXAMS_READ})
_COURSE_READ = frozenset({GRADEBOOK_READ, SEATING_READ, PARTICIPATION_READ})

# (method, full route `path_format`, so no `:path` convertors) -> scopes of which the token needs any one.
ROUTE_SCOPES: dict[tuple[str, str], frozenset[str]] = {
    # Own exercise library; DELETE goes through the trash.
    ("GET", f"{_V1}/exercises"): frozenset({EXERCISES_READ}),
    ("POST", f"{_V1}/exercises"): frozenset({EXERCISES_WRITE}),
    ("GET", f"{_V1}/exercises/{{exercise_id}}"): frozenset({EXERCISES_READ}),
    ("PATCH", f"{_V1}/exercises/{{exercise_id}}"): frozenset({EXERCISES_WRITE}),
    ("DELETE", f"{_V1}/exercises/{{exercise_id}}"): frozenset({EXERCISES_WRITE}),
    ("GET", f"{_V1}/exercises/{{exercise_id}}/usage"): frozenset({EXERCISES_READ}),
    ("POST", f"{_V1}/exercises/{{exercise_id}}/new-version"): frozenset({EXERCISES_WRITE}),
    ("POST", f"{_V1}/exercises/{{exercise_id}}/new-variant"): frozenset({EXERCISES_WRITE}),
    ("POST", f"{_V1}/exercises/{{exercise_id}}/duplicate"): frozenset({EXERCISES_WRITE}),
    ("PATCH", f"{_V1}/exercises/groups/{{group_id}}"): frozenset({EXERCISES_WRITE}),
    ("GET", f"{_V1}/exercises/{{exercise_id}}/resources"): frozenset({EXERCISES_READ}),
    ("POST", f"{_V1}/exercises/{{exercise_id}}/resources"): frozenset({EXERCISES_WRITE}),
    ("GET", f"{_V1}/exercises/{{exercise_id}}/resources/{{resource_id}}"): frozenset(
        {EXERCISES_READ}
    ),
    ("PATCH", f"{_V1}/exercises/{{exercise_id}}/resources/{{resource_id}}"): frozenset(
        {EXERCISES_WRITE}
    ),
    ("DELETE", f"{_V1}/exercises/{{exercise_id}}/resources/{{resource_id}}"): frozenset(
        {EXERCISES_WRITE}
    ),
    # Shared library: browse and copy into the own library.
    ("GET", f"{_V1}/exercises/shared"): frozenset({LIBRARY_SHARED}),
    ("POST", f"{_V1}/exercises/{{exercise_id}}/copy"): frozenset({LIBRARY_SHARED}),
    # Criterion sheets (issue #387): the own library, delete through the trash; sharing stays the teacher's consent.
    ("GET", f"{_V1}/criterion-sheets"): frozenset({RUBRICS_READ}),
    ("POST", f"{_V1}/criterion-sheets"): frozenset({RUBRICS_WRITE}),
    ("GET", f"{_V1}/criterion-sheets/{{sheet_id}}"): frozenset({RUBRICS_READ}),
    ("PATCH", f"{_V1}/criterion-sheets/{{sheet_id}}"): frozenset({RUBRICS_WRITE}),
    ("DELETE", f"{_V1}/criterion-sheets/{{sheet_id}}"): frozenset({RUBRICS_WRITE}),
    ("GET", f"{_V1}/criterion-sheets/shared"): frozenset({LIBRARY_SHARED}),
    ("POST", f"{_V1}/criterion-sheets/{{sheet_id}}/copy"): frozenset({LIBRARY_SHARED}),
    ("GET", f"{_V1}/criterion-sheets/{{sheet_id}}/resync-preview"): frozenset({LIBRARY_SHARED}),
    ("POST", f"{_V1}/criterion-sheets/{{sheet_id}}/resync"): frozenset({LIBRARY_SHARED}),
    # Shared exams (issue #251): browse, read, fork and resync forks; sharing stays the teacher's consent.
    ("GET", f"{_V1}/exams/shared"): frozenset({LIBRARY_SHARED}),
    ("GET", f"{_V1}/exams/shared/{{exam_id}}"): frozenset({LIBRARY_SHARED}),
    ("POST", f"{_V1}/exams/shared/{{exam_id}}/copy"): frozenset({LIBRARY_SHARED}),
    # Exam proposals (issue #251): read only; proposing and deciding stay in the app.
    ("GET", f"{_V1}/exam-contributions"): frozenset({LIBRARY_SHARED}),
    ("GET", f"{_V1}/exam-contributions/{{contribution_id}}"): frozenset({LIBRARY_SHARED}),
    ("GET", f"{_V1}/exams/sync-status"): frozenset({LIBRARY_SHARED}),
    ("GET", f"{_V1}/exams/{{exam_id}}/resync-preview"): frozenset({LIBRARY_SHARED}),
    ("POST", f"{_V1}/exams/{{exam_id}}/resync"): frozenset({LIBRARY_SHARED}),
    # Exams; exercise assignment and order travel in the exam PATCH. No exam DELETE: it takes results with it.
    # `results:read` reads exams too: results mean nothing without their exercises, maxima and grading key.
    ("GET", f"{_V1}/exams"): frozenset({EXAMS_READ, RESULTS_READ}),
    ("POST", f"{_V1}/exams"): frozenset({EXAMS_WRITE}),
    ("GET", f"{_V1}/exams/{{exam_id}}"): frozenset({EXAMS_READ, RESULTS_READ}),
    ("PATCH", f"{_V1}/exams/{{exam_id}}"): frozenset({EXAMS_WRITE}),
    ("POST", f"{_V1}/exams/{{exam_id}}/duplicate"): frozenset({EXAMS_WRITE}),
    ("GET", f"{_V1}/exams/{{exam_id}}/exercises"): frozenset({EXAMS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/logo/file"): frozenset({EXAMS_READ}),
    ("GET", f"{_V1}/latex/template-packages"): _LATEX_READ,
    # The files both LaTeX engines read; the bridge's WASM engine fetches them like the browser.
    ("GET", f"{_V1}/texlive/index.json"): _LATEX_READ,
    ("GET", f"{_V1}/texlive/{{tree_path}}"): _LATEX_READ,
    ("GET", f"{_V1}/latex-assets/index.json"): _LATEX_READ,
    ("GET", f"{_V1}/latex-assets/{{asset_path}}"): _LATEX_READ,
    ("POST", f"{_V1}/compile/latex/jobs"): frozenset({COMPILE_SERVER}),
    ("GET", f"{_V1}/compile/latex/jobs/{{job_id}}"): frozenset({COMPILE_SERVER}),
    # Student data, ciphertext only: the bridge decrypts locally.
    ("GET", f"{_V1}/exams/{{exam_id}}/students"): frozenset({STUDENTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/pseudonyms"): frozenset({STUDENTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions"): frozenset({RESULTS_READ, SCANS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions/{{sub_id}}"): frozenset({SCANS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions/{{sub_id}}/scan"): frozenset({SCANS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/scores"): frozenset({RESULTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions/{{submission_id}}/scores"): frozenset(
        {RESULTS_READ}
    ),
    ("PUT", f"{_V1}/exams/{{exam_id}}/submissions/{{submission_id}}/scores"): frozenset(
        {SCORES_WRITE}
    ),
    # Marks on the scan: compare-and-set on the sealed layer, never over a change the bridge has not seen.
    ("PUT", f"{_V1}/exams/{{exam_id}}/submissions/{{sub_id}}/annotations"): frozenset(
        {ANNOTATIONS_WRITE}
    ),
    # The pinned print layout tells the agent where exercises and parts sit on the page.
    ("GET", f"{_V1}/exams/{{exam_id}}/omr-template-pins"): frozenset({SCANS_READ}),
    ("GET", f"{_V1}/statistics"): frozenset({RESULTS_READ, STATISTICS_ANONYMISED}),
    ("GET", f"{_V1}/exams/{{exam_id}}/statistics"): frozenset({RESULTS_READ, STATISTICS_ANONYMISED}),
    # Courses and gradebook (criterion sheet uses, issues #387, #440), ciphertext only; grades only as suggestions, items deleted only to the trash and only without grades (routers/gradebook.py).
    ("GET", f"{_V1}/courses"): _COURSE_READ,
    ("GET", f"{_V1}/roster/students"): _COURSE_READ,
    ("GET", f"{_V1}/roster/enrolments"): _COURSE_READ,
    ("GET", f"{_V1}/gradebook/items"): frozenset({GRADEBOOK_READ, PARTICIPATION_READ}),
    ("GET", f"{_V1}/gradebook/entries"): frozenset({GRADEBOOK_READ}),
    ("PUT", f"{_V1}/gradebook/items/{{item_id}}"): frozenset({GRADEBOOK_WRITE}),
    ("DELETE", f"{_V1}/gradebook/items/{{item_id}}"): frozenset({GRADEBOOK_WRITE}),
    # Closing a use's team sign-up link before the use goes to the trash; opening one stays the teacher's.
    ("DELETE", f"{_V1}/courses/{{course_id}}/sheet-shares/{{scope_key}}/signup"): frozenset({GRADEBOOK_WRITE}),
    ("PUT", f"{_V1}/gradebook/entries/{{entry_id}}"): frozenset({GRADES_SUGGEST}),
    # Seating plans (issue #389): sealed in the course record, resealed only with expected_updated_at; rooms are plaintext geometry.
    ("PATCH", f"{_V1}/courses/{{course_id}}"): frozenset({SEATING_WRITE}),
    ("GET", f"{_V1}/rooms"): frozenset({SEATING_READ}),
    ("PUT", f"{_V1}/rooms/{{room_id}}"): frozenset({SEATING_WRITE}),
    ("DELETE", f"{_V1}/rooms/{{room_id}}"): frozenset({SEATING_WRITE}),
    # Oral participation, read only.
    ("GET", f"{_V1}/participation/notes"): frozenset({PARTICIPATION_READ}),
}

# Never reachable with an agent token, whatever the table says; checked at import and by the tests.
FORBIDDEN_PREFIXES = (
    f"{_V1}/auth",
    f"{_V1}/keys",
    f"{_V1}/user",
    f"{_V1}/admin",
    f"{_V1}/mfa",
    f"{_V1}/webauthn",
    f"{_V1}/agent",
    f"{_V1}/trash",
    f"{_V1}/shares",
    f"{_V1}/integrations",
)


def _check_table() -> None:
    for _method, template in ROUTE_SCOPES:
        if template.startswith(FORBIDDEN_PREFIXES) or "/shares" in template:
            raise RuntimeError(f"agent scope table must not list {template}")


_check_table()

# id(APIRoute) -> (method -> scopes), filled once by `bind_routes` after every router is included.
_BOUND: dict[int, dict[str, frozenset[str]]] = {}


def bind_routes(routes: Sequence[BaseRoute]) -> None:
    """Resolve every table entry to the route object FastAPI dispatches to, so requests are checked by route identity, never by comparing templates; fails at startup when an entry has no route or a route object is mounted under a second, unlisted path."""
    found: dict[int, dict[str, frozenset[str]]] = {}
    paths_of: dict[int, set[str]] = {}
    seen: set[tuple[str, str]] = set()
    for ctx in iter_route_contexts(routes):
        route, path_format = ctx.original_route, ctx.path_format
        if not path_format:
            continue
        paths_of.setdefault(id(route), set()).add(path_format)
        for method in ctx.methods or ():
            scopes = ROUTE_SCOPES.get((method, path_format))
            if scopes is not None:
                found.setdefault(id(route), {})[method] = scopes
                seen.add((method, path_format))
    missing = sorted(set(ROUTE_SCOPES) - seen)
    if missing:
        raise RuntimeError(f"agent scope table lists routes that do not exist: {missing}")
    for route_id in found:
        if len(paths_of[route_id]) > 1:
            raise RuntimeError(f"agent-reachable route is mounted twice: {sorted(paths_of[route_id])}")
    _BOUND.clear()
    _BOUND.update(found)


def required_scopes(method: str, route: object) -> frozenset[str] | None:
    """The scopes (any one suffices) the dispatched *route* needs for *method*, or None when agents may not call it (default deny, also before `bind_routes` ran)."""
    if route is None:
        return None
    return _BOUND.get(id(route), {}).get(method)
