"""FastAPI application factory, middleware registration, lifespan."""
from __future__ import annotations

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.config import settings
from app.middleware.body_limit import BodyLimitMiddleware
from app.middleware.cors import add_cors_middleware, is_allowed_origin
from app.middleware.csp import CSPMiddleware
from app.middleware.maintenance_header import MaintenanceHeaderMiddleware
from app.middleware.origin_guard import OriginGuardMiddleware
from app.middleware.rate_limit import limiter
from app.routers import (
    admin,
    agent_tokens,
    auth,
    client_reports,
    compile,
    courses,
    criterion_sheets,
    exam_contributions,
    exam_sharing,
    exam_statistics,
    exams,
    exercise_contributions,
    exercise_scores,
    exercises,
    gradebook,
    grading_reviews,
    integrations,
    keys,
    latex_assets,
    latex_packages,
    layout_reports,
    layout_templates,
    logos,
    maintenance,
    mfa,
    omr_template_pins,
    participation,
    privacy,
    result_shares,
    rooms,
    sheet_shares,
    students,
    submissions,
    team_signups,
    texlive_tree,
    training,
    trash,
    user,
    webauthn,
)
from app.services import agent_scopes, blob_store
from app.services.scan_storage import SEALED_MEDIA_TYPE

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(levelname)s:\t%(name)s - %(message)s",
)
# Outgoing calls are not logged one by one, like incoming requests; httpx would do so at INFO.
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan — run startup/shutdown logic here."""
    from app.database import AsyncSessionLocal
    from app.services.bootstrap import create_initial_admin
    from app.services.latex import forbid_environ_reads

    forbid_environ_reads()  # before the first compile can spawn TeX

    if not settings.server_latex_available:
        logger.warning(
            "LATEX_WORKER_URL is not set: LaTeX compiles only in the browser (docs/hosting.md, 4.5)."
        )

    if not settings.SMTP_HOST:
        if not settings.is_dev:
            logger.warning(
                "SMTP_HOST is not configured! Password reset and user creation emails "
                "will fail to send in environment '%s'.",
                settings.ENVIRONMENT,
            )
        else:
            logger.info(
                "SMTP_HOST is not set; running email service in development log-only mode."
            )

    if blob_store.configured():
        try:
            logger.info("Blob store at %s", blob_store.root())
        except blob_store.BlobStoreUnavailable as exc:
            logger.exception(
                "Blob store unavailable, scan reads and writes will fail: %s", exc.reason
            )

    # The login throttle and the single-use pending tokens both live in this store. It degrades safely when Redis is unreachable, but silently — so say so once at startup rather than leaving it to be inferred from behaviour.
    from app.services import ephemeral_store

    if ephemeral_store.uses_redis():
        if await ephemeral_store.check_reachable():
            logger.info(
                "Ephemeral store: Redis reachable at %s", settings.RATE_LIMIT_STORAGE_URI
            )
        else:
            logger.warning(
                "Ephemeral store: Redis at %s is NOT reachable. Login throttling and "
                "single-use sign-in tokens fall back to per-process memory, which is not "
                "shared between workers. Check REDIS_URL — it defaults to localhost, "
                "which inside a container means the container itself.",
                settings.RATE_LIMIT_STORAGE_URI,
            )

    async with AsyncSessionLocal() as session:
        await create_initial_admin(session)

    from app.database import engine

    try:
        yield
    finally:
        # Shutdown, also when startup of a later context or the server loop aborts.
        await engine.dispose()


def create_app() -> FastAPI:
    openapi_tags = [
        {
            "name": "auth",
            "description": (
                "Authentication & session lifecycle (login, register, token refresh, logout) "
                "via HTTP-only cookies."
            ),
        },
        {
            "name": "compile",
            "description": "LaTeX document compilation service via sandboxed XeLaTeX (TeX Live).",
        },
        {
            "name": "exams",
            "description": (
                "Exam creation, metadata updates, exercise linking, and full PDF compilation."
            ),
        },
        {
            "name": "exercises",
            "description": (
                "Exercise library management, versioning, variants, grouping, "
                "and adoption tracking."
            ),
        },
        {
            "name": "students",
            "description": (
                "Encrypted student identity management and GDPR Art. 17 "
                "right-to-erasure processing."
            ),
        },
        {
            "name": "submissions",
            "description": (
                "Encrypted submission scan uploads, canvas annotation ciphertexts, "
                "and anonymized score tracking."
            ),
        },
        {
            "name": "admin",
            "description": (
                "User and server management: accounts, approvals, features, allowed domains "
                "and the audit log. Admin accounts hold no exams or exercises."
            ),
        },
        {
            "name": "user",
            "description": (
                "Teacher data lifecycle management (soft-delete, 7-day retention purge, and restore that reports what retention already erased)."
            ),
        },
        {
            "name": "mfa",
            "description": (
                "Authenticator (TOTP) enrollment and backup codes. Every sign-in presents "
                "two of the three factors: password, passkey, authenticator."
            ),
        },
        {
            "name": "webauthn",
            "description": (
                "Passkey registration and sign-in. A passkey is one of the three factors, "
                "and where the authenticator supports PRF it can also unwrap the data key."
            ),
        },
        {
            "name": "keys",
            "description": (
                "Wrapped copies of the client's data-encryption key. Opaque to the server: "
                "ciphertext, a public salt and public KDF parameters only."
            ),
        },
        {
            "name": "agents",
            "description": (
                "Personal agent tokens for the local MCP bridge (issue #361). Token management "
                "needs a browser session; agent tokens reach only the routes of their scopes."
            ),
        },
        {
            "name": "meta",
            "description": "System health and operational monitoring.",
        },
    ]

    description = (
        "Privacy-first anonymous exam grading backend.\n\n"
        "## Key Security & Architecture Features\n"
        "- **Zero-Knowledge Encryption**: Student PII, submission scans, and annotations "
        "are encrypted client-side (Argon2id + AES-256-GCM) before reaching the server.\n"
        "- **Multi-factor sign-in**: a session needs a passkey (user verification "
        "required) or two distinct factors out of password, passkey and authenticator "
        "(TOTP). Fewer than two enrolled means an enrollment-scoped token that reaches "
        "nothing else.\n"
        "- **Recoverable data key**: the client's key is random and wrapped per factor "
        "(`key_envelopes`), so a password reset re-wraps it rather than orphaning every "
        "vault. The server holds ciphertext only.\n"
        "- **Session Hygiene**: State stored in HttpOnly cookies (`access_token` 15 min, "
        "`refresh_token` 7 days with rotation & reuse detection).\n"
        "- **Privacy Safeguards**: LaTeX requests redacted in logs (`LaTeXRequest`), "
        "the audit log writes IP addresses as keyed hashes.\n"
        "- **LaTeX Engine**: Compilation rendered using sandboxed TeX Live XeLaTeX "
        "(no shell escape, reads and writes only in the working directory)."
    )

    app = FastAPI(
        title="Examance API",
        version=settings.APP_VERSION,
        description=description,
        openapi_tags=openapi_tags,
        # Interactive docs enumerate every route and parameter, including the admin surface. Offline reference stays available via `python -m app.cli export-openapi`.
        docs_url="/api/docs" if settings.is_dev else None,
        redoc_url="/api/redoc" if settings.is_dev else None,
        openapi_url="/api/openapi.json" if settings.is_dev else None,
        lifespan=lifespan,
    )

    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)  # type: ignore[arg-type]

    @app.exception_handler(RequestValidationError)
    def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        # Without the refused input: it need not be valid JSON (NaN), and an answer that cannot be written would become a 500.
        details = [{k: v for k, v in error.items() if k != "input"} for error in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": jsonable_encoder(details)})

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        # Runs in ServerErrorMiddleware, outside CORSMiddleware, so a 500 would reach the browser without Access-Control-Allow-Origin and look like a CORS error, hiding the real fault. Headers are added by hand, for allowlisted origins only.
        logger.exception(
            "Unhandled exception on %s %s", request.method, request.url.path
        )
        headers: dict[str, str] = {}
        origin = request.headers.get("origin")
        if is_allowed_origin(origin) and origin is not None:
            headers["Access-Control-Allow-Origin"] = origin
            headers["Access-Control-Allow-Credentials"] = "true"
            headers["Vary"] = "Origin"
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error", "code": "ERR_INTERNAL"},
            headers=headers,
        )

    # Middleware — registration order matters (last added = outermost)
    # Level 5: nearly level 9's ratio on JSON at a fraction of the CPU (issue #414).
    app.add_middleware(
        GZipMiddleware,
        minimum_size=1024,
        compresslevel=5,
        exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, SEALED_MEDIA_TYPE),
    )
    app.add_middleware(BodyLimitMiddleware)
    if settings.ALLOWED_HOSTS:
        # Opt-in: rejects requests with an unexpected Host header. Left off when unset so a deployment cannot be locked out by a wrong default.
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.ALLOWED_HOSTS)
    app.add_middleware(OriginGuardMiddleware)
    app.add_middleware(CSPMiddleware)
    app.add_middleware(MaintenanceHeaderMiddleware)
    add_cors_middleware(app)  # Must be after BodyLimit so CORS headers appear on 413 too

    # Routers
    API_PREFIX = "/api/v1"
    app.include_router(auth.router, prefix=API_PREFIX)
    app.include_router(compile.router, prefix=API_PREFIX)
    # Before exams: its /{exam_id} would capture /exams/shared and /exams/sync-status.
    app.include_router(exam_sharing.router, prefix=API_PREFIX)
    app.include_router(exams.router, prefix=API_PREFIX)
    app.include_router(latex_assets.router, prefix=API_PREFIX)
    app.include_router(texlive_tree.router, prefix=API_PREFIX)
    app.include_router(latex_packages.router, prefix=API_PREFIX)
    app.include_router(layout_templates.router, prefix=API_PREFIX)
    app.include_router(rooms.router, prefix=API_PREFIX)
    app.include_router(logos.router, prefix=API_PREFIX)
    # Before exercises: its /{exercise_id} would capture /exercises/contributions.
    app.include_router(exercise_contributions.router, prefix=API_PREFIX)
    app.include_router(exam_contributions.router, prefix=API_PREFIX)
    app.include_router(exercises.router, prefix=API_PREFIX)
    app.include_router(students.router, prefix=API_PREFIX)
    app.include_router(courses.router, prefix=API_PREFIX)
    app.include_router(gradebook.router, prefix=API_PREFIX)
    app.include_router(participation.router, prefix=API_PREFIX)
    app.include_router(criterion_sheets.router, prefix=API_PREFIX)
    app.include_router(submissions.router, prefix=API_PREFIX)
    app.include_router(exercise_scores.router, prefix=API_PREFIX)
    app.include_router(exercise_scores.exam_router, prefix=API_PREFIX)
    app.include_router(grading_reviews.router, prefix=API_PREFIX)
    app.include_router(grading_reviews.exam_router, prefix=API_PREFIX)
    app.include_router(omr_template_pins.router, prefix=API_PREFIX)
    app.include_router(exam_statistics.router, prefix=API_PREFIX)
    app.include_router(admin.router, prefix=API_PREFIX)
    app.include_router(user.router, prefix=API_PREFIX)
    app.include_router(agent_tokens.router, prefix=API_PREFIX)
    app.include_router(agent_tokens.agent_router, prefix=API_PREFIX)
    app.include_router(trash.router, prefix=API_PREFIX)
    app.include_router(keys.router, prefix=API_PREFIX)
    app.include_router(mfa.router, prefix=API_PREFIX)
    app.include_router(webauthn.router, prefix=API_PREFIX)
    app.include_router(training.router, prefix=API_PREFIX)
    app.include_router(privacy.router, prefix=API_PREFIX)
    app.include_router(result_shares.router, prefix=API_PREFIX)
    app.include_router(result_shares.public_router, prefix=API_PREFIX)
    app.include_router(result_shares.deliveries_router, prefix=API_PREFIX)
    app.include_router(result_shares.reviews_router, prefix=API_PREFIX)
    # Before sheet_shares: its DELETE /{share_id} would otherwise take the path /signup.
    app.include_router(team_signups.router, prefix=API_PREFIX)
    app.include_router(team_signups.public_router, prefix=API_PREFIX)
    app.include_router(client_reports.router, prefix=API_PREFIX)
    app.include_router(sheet_shares.router, prefix=API_PREFIX)
    app.include_router(sheet_shares.students_router, prefix=API_PREFIX)
    app.include_router(integrations.router, prefix=API_PREFIX)
    app.include_router(integrations.read_router, prefix=API_PREFIX)
    app.include_router(maintenance.router, prefix=API_PREFIX)
    app.include_router(layout_reports.router, prefix=API_PREFIX)
    app.include_router(layout_reports.admin_router, prefix=API_PREFIX)

    @app.get("/api/health", tags=["meta"])
    async def health() -> dict[str, str]:
        # `version` is deliberately public: the frontend uses it to detect an incompatible server (differing major version). No auth, crypto or retention behaviour depends on it.
        body = {"status": "ok", "version": settings.APP_VERSION}
        if blob_store.configured():
            # Reported, not fatal: everything except scan reads/writes keeps working.
            try:
                blob_store.root()
                body["blob_store"] = "ok"
            except blob_store.BlobStoreUnavailable:
                body["blob_store"] = "unavailable"
        return body

    # Last, once every router is in: agent tokens reach exactly the routes resolved here (issue #361).
    agent_scopes.bind_routes(app.routes)
    return app


app = create_app()
