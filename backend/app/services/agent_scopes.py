"""Agent token scopes and the default-deny route table (issue #361, docs/dev/agent_bridge.md). An agent token reaches only the routes listed here; never add an /auth, /keys, /user, /admin, trash purge, sharing/delivery or agent-token route."""
from __future__ import annotations

from typing import Any

from starlette.routing import compile_path

EXERCISES_READ = "exercises:read"
EXERCISES_WRITE = "exercises:write"
EXAMS_READ = "exams:read"
EXAMS_WRITE = "exams:write"
LIBRARY_SHARED = "library:shared"
COMPILE_SERVER = "compile:server"
RESULTS_READ = "results:read"
STUDENTS_READ = "students:read"
SCANS_READ = "scans:read"
SCORES_WRITE = "scores:write"

# Display order of the token dialog; student scopes need `allow_agent_student_data` and "all-server".
CONTENT_SCOPES = (
    EXERCISES_READ,
    EXERCISES_WRITE,
    EXAMS_READ,
    EXAMS_WRITE,
    LIBRARY_SHARED,
    COMPILE_SERVER,
)
STUDENT_SCOPES = (RESULTS_READ, STUDENTS_READ, SCANS_READ, SCORES_WRITE)
ALL_SCOPES = CONTENT_SCOPES + STUDENT_SCOPES

_V1 = "/api/v1"
_LATEX_READ = frozenset({EXERCISES_READ, EXAMS_READ})

# (method, full route template) -> scopes of which the token needs any one.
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
    # Exams; exercise assignment and order travel in the exam PATCH. No exam DELETE: it takes results with it.
    ("GET", f"{_V1}/exams"): frozenset({EXAMS_READ}),
    ("POST", f"{_V1}/exams"): frozenset({EXAMS_WRITE}),
    ("GET", f"{_V1}/exams/{{exam_id}}"): frozenset({EXAMS_READ}),
    ("PATCH", f"{_V1}/exams/{{exam_id}}"): frozenset({EXAMS_WRITE}),
    ("GET", f"{_V1}/exams/{{exam_id}}/exercises"): frozenset({EXAMS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/logo/file"): frozenset({EXAMS_READ}),
    ("GET", f"{_V1}/latex/template-packages"): _LATEX_READ,
    # The files both LaTeX engines read; the bridge's WASM engine fetches them like the browser.
    ("GET", f"{_V1}/texlive/index.json"): _LATEX_READ,
    ("GET", f"{_V1}/texlive/{{tree_path:path}}"): _LATEX_READ,
    ("GET", f"{_V1}/latex-assets/index.json"): _LATEX_READ,
    ("GET", f"{_V1}/latex-assets/{{asset_path:path}}"): _LATEX_READ,
    ("POST", f"{_V1}/compile/latex/jobs"): frozenset({COMPILE_SERVER}),
    ("GET", f"{_V1}/compile/latex/jobs/{{job_id}}"): frozenset({COMPILE_SERVER}),
    # Student data, ciphertext only: the bridge decrypts locally.
    ("GET", f"{_V1}/exams/{{exam_id}}/students"): frozenset({STUDENTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/pseudonyms"): frozenset({STUDENTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions"): frozenset({RESULTS_READ, SCANS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions/{{sub_id}}"): frozenset({SCANS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/scores"): frozenset({RESULTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/submissions/{{submission_id}}/scores"): frozenset(
        {RESULTS_READ}
    ),
    ("PUT", f"{_V1}/exams/{{exam_id}}/submissions/{{submission_id}}/scores"): frozenset(
        {SCORES_WRITE}
    ),
    ("GET", f"{_V1}/statistics"): frozenset({RESULTS_READ}),
    ("GET", f"{_V1}/exams/{{exam_id}}/statistics"): frozenset({RESULTS_READ}),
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


def _compiled() -> list[tuple[str, str, Any, frozenset[str]]]:
    entries = []
    for (method, template), scopes in ROUTE_SCOPES.items():
        if template.startswith(FORBIDDEN_PREFIXES) or "/shares" in template:
            raise RuntimeError(f"agent scope table must not list {template}")
        regex, path_format, _ = compile_path(template)
        entries.append((method, path_format, regex, scopes))
    return entries


_ENTRIES = _compiled()


def required_scopes(method: str, path: str, route_path_format: str | None) -> frozenset[str] | None:
    """The scopes (any one suffices) the matched route needs, or None when agents may not call it. The concrete *path* must match a full template, and the matched route's own template must end it, so a sub-router's relative "/{id}" cannot stand in for another route."""
    if not route_path_format:
        return None
    for entry_method, path_format, regex, scopes in _ENTRIES:
        if (
            entry_method == method
            and path_format.endswith(route_path_format)
            and regex.match(path)
        ):
            return scopes
    return None
