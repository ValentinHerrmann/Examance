"""Application settings loaded from environment variables."""
from __future__ import annotations

import json
from typing import Literal
from urllib.parse import urlparse

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Signing keys that ship in this repository / in example configs. Usable for local development, never for a deployment that holds real data.
PLACEHOLDER_SECRET_KEYS = frozenset(
    {
        "dev-secret-key-change-me-in-production-32-chars-long!",
        "CHANGE_ME_IN_PRODUCTION_USE_openssl_rand_hex_32",
        "test-secret-key-not-for-production",
    }
)

# Free hosting domains, abused for phishing and so on URI blocklists (SURBL / URIBL / Spamhaus DBL): relays reject reset mails linking to them ("550 5.7.1 ... (B-URL)"). Use a custom domain that matches the SMTP_FROM_EMAIL domain instead.
BLOCKLISTED_LINK_DOMAINS = (
    ".pages.dev",
    ".workers.dev",
    ".vercel.app",
    ".netlify.app",
    ".web.app",
    ".firebaseapp.com",
)

# Loopback origins on arbitrary ports (http/https on localhost or 127.0.0.1). Allowed ONLY when ENVIRONMENT == "development" to permit local frontend debugging without enabling local CSRF in production.
LOCALHOST_ORIGIN_REGEX = r"https?://(localhost|127\.0\.0\.1)(:\d+)?"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Database asyncpg URL for the application (or SQLite in tests)
    DATABASE_URL: str = "sqlite+aiosqlite:///:memory:"
    DATABASE_URL_SYNC: str = ""  # psycopg2 URL for Alembic (derived if absent)

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Rate limiting — storage defaults to REDIS_URL so counters are shared across uvicorn workers. Override with "memory://" only for dev/tests.
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_STORAGE_URI: str = ""

    # JWT / Auth Development-only default. `validate_secret_key` below rejects it whenever ENVIRONMENT != "development", so it can never reach a real deployment.
    SECRET_KEY: str = "dev-secret-key-change-me-in-production-32-chars-long!"  # noqa: S105
    # Only the symmetric family works with a shared SECRET_KEY; anything else stops the start.
    JWT_ALGORITHM: Literal["HS256", "HS384", "HS512"] = "HS256"
    ACCESS_TOKEN_TTL_MINUTES: int = 15
    REFRESH_TOKEN_TTL_DAYS: int = 7
    # Absolute cap from the last full sign-in (the refresh window slides, this does not): resuming a session with one factor ends here (docs/dev/session_key_wrap.md "Fast reopen").
    SESSION_MAX_DAYS: int = 7

    # The frontend's origins: the only ones CORS, the origin guard and WebAuthn accept (issue #198); empty means the origin of FRONTEND_URL. A domain move adds the old frontend origin until its redirect. There is deliberately no pattern: cookies go to every origin a wildcard admits. Loopback origins on any port are added in development only (`dev_origin_regex`).
    FRONTEND_ORIGINS: list[str] = []

    # Host header allowlist (Host-spoofing protection). Deployment-specific, so it stays opt-in: TrustedHostMiddleware is only registered when non-empty.
    ALLOWED_HOSTS: list[str] = []

    # Environment
    ENVIRONMENT: str = "production"
    LOG_LEVEL: str = "INFO"

    # Build version baked into the image (Dockerfile ARG/ENV APP_VERSION) from the root VERSION file. Informational: GET /api/health reports it so the frontend can check compatibility. Production is bare semver ("1.4.0"); preview appends PR number and build time.
    APP_VERSION: str = "0.0.0-dev"

    # Retention bounds. MAX enforces Art. 5(1)(e) storage limitation: no exam lives indefinitely. MIN is 0 on purpose: teachers must be able to delete a draft at once. The duty to retain graded work (school law, e.g. BaySchO) binds the school, not each exam; schools may raise MIN.
    RETENTION_MIN_DAYS: int = 0
    RETENTION_MAX_DAYS: int = 3650          # 10 years
    # Grace period between soft-delete and irreversible erasure.
    RETENTION_GRACE_DAYS: int = 7
    # Audit entries carry teacher_email and ip_hash. Art. 17(3) justifies keeping them, but not indefinitely.
    AUDIT_LOG_RETENTION_DAYS: int = 365
    # Opt-in, anonymous OMR training samples (routers/training.py). Unlinked to any person, but still not kept forever.
    TRAINING_SAMPLE_RETENTION_DAYS: int = 730

    # Accept opt-in training-data donations (anonymous checkbox crops). False disables POST /training/omr-samples and hides the option in the client.
    TRAINING_DONATION_ENABLED: bool = True
    # Donations need a signed-in account; these bound what one account, and all accounts together, can add per UTC day (the endpoint answers 429 above).
    TRAINING_SAMPLES_PER_TEACHER_PER_DAY: int = 2000
    TRAINING_SAMPLES_PER_DAY_MAX: int = 20000

    # Body size limits (bytes). Compile requests carry the document plus its resource files (base64, ~4/3 of raw); the compile route's 10/min rate limit bounds the volume.
    BODY_LIMIT_COMPILE: int = 28 * 1024 * 1024      # 28 MB
    # LaTeX worker container (app/latex_worker.py), e.g. http://latex:8001. Empty = no server compiles (`server_latex_available`), except in development, where TeX runs in this process. LATEX_MAX_CONCURRENT_COMPILES is read by services/texrunner.
    LATEX_WORKER_URL: str = ""
    # Single resource-file upload: 5 MB raw, base64-inflated, plus JSON slack.
    BODY_LIMIT_RESOURCE: int = 7 * 1024 * 1024      # 7 MB
    BODY_LIMIT_SUBMISSION: int = 50 * 1024 * 1024   # 50 MB
    BODY_LIMIT_STUDENTS: int = 1 * 1024 * 1024      # 1 MB
    # Up to 100 donated checkbox crops (3840 B raw, ~5.1 KB base64) plus features.
    BODY_LIMIT_TRAINING: int = 1 * 1024 * 1024      # 1 MB
    # Layout report (issue #134): LaTeX sources, two PDFs and resources, base64-inflated.
    BODY_LIMIT_LAYOUT_REPORT: int = 30 * 1024 * 1024  # 30 MB
    # One shared result PDF (issue #207): RESULT_SHARE_MAX_BYTES raw, base64-inflated, plus JSON slack.
    BODY_LIMIT_RESULT_SHARE: int = 34 * 1024 * 1024  # 34 MB
    # An objection, its withdrawal or a reply (issue #226): 500 characters per item, sealed and base64-inflated.
    BODY_LIMIT_SHARE_REVIEW: int = 64 * 1024  # 64 KB
    # A graded PDF relayed to Artemis (10 MB file plus form fields).
    BODY_LIMIT_INTEGRATION_FILE: int = 11 * 1024 * 1024  # 11 MB
    # One pinned OMR template (issue #239): 4 MiB ciphertext cap, base64-inflated, plus JSON slack.
    BODY_LIMIT_OMR_PIN: int = 6 * 1024 * 1024        # 6 MB
    # One sealed statistics record (issue #238): the router's 4 MB ciphertext cap, base64-inflated, plus JSON slack.
    BODY_LIMIT_STATISTICS: int = 6 * 1024 * 1024    # 6 MB
    # A pseudonym rekey (issue #177): up to 100,000 pairs of two 64-hex values, about 150 bytes each.
    BODY_LIMIT_REKEY: int = 16 * 1024 * 1024        # 16 MB
    BODY_LIMIT_DEFAULT: int = 256 * 1024             # 256 KB

    # Storage partitions (issue #114, docs/dev/storage_partitions.md). "db" keeps scans in Postgres; "fs" writes new ones under BLOB_STORAGE_DIR (local dir or rclone mount). Reads accept both.
    BLOB_STORAGE_BACKEND: Literal["db", "fs"] = "db"
    BLOB_STORAGE_DIR: str | None = None

    # Initial admin bootstrap credentials
    INITIAL_ADMIN_EMAIL: str | None = None
    INITIAL_ADMIN_PASSWORD: str | None = None

    # SMTP configuration for email notification / password reset delivery
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM_EMAIL: str = "noreply@examance.com"
    SMTP_USE_TLS: bool = True
    # PEM bundle of the CA that signed the mail servers' certificates (SMTP and IMAP); empty = the system CAs. Certificates are always checked.
    MAIL_TLS_CA_FILE: str | None = None
    # Dedicated result mailbox (issue #221, docs/hosting.md): result mails to students are sent from it (own SMTP login), so their bounces return to it; `poll-bounces` reads only this mailbox over IMAP, empties it and forwards what it cannot place to SMTP_FROM_EMAIL. Used only when address, password and IMAP host are set.
    RESULT_MAIL_ADDRESS: str | None = None
    # Login for SMTP and IMAP; defaults to RESULT_MAIL_ADDRESS.
    RESULT_MAIL_USERNAME: str | None = None
    RESULT_MAIL_PASSWORD: str | None = None
    # SMTP relay for result mails; defaults to SMTP_HOST (SMTP_PORT and SMTP_USE_TLS apply).
    RESULT_MAIL_SMTP_HOST: str | None = None
    RESULT_MAIL_IMAP_HOST: str | None = None
    RESULT_MAIL_IMAP_PORT: int = 993
    RESULT_MAIL_IMAP_FOLDER: str = "INBOX"
    # Per-student delivery statuses of result mails and Artemis messages (no addresses) are deleted after this many days.
    DELIVERY_STATUS_RETENTION_DAYS: int = 30

    # Frontend base URL for email link generation
    FRONTEND_URL: str = "http://localhost:5173"

    # WebAuthn relying party; defaults to the FRONTEND_URL host. A passkey is bound to its RP ID, so production and preview (different domains) each need their own value *and* enrollments.
    WEBAUTHN_RP_ID: str = ""
    # RP IDs of earlier frontend domains whose passkeys still sign in during a domain move (issue #198, docs/hosting.md, "Moving to a new domain"); new passkeys are only made for WEBAUTHN_RP_ID.
    WEBAUTHN_LEGACY_RP_IDS: list[str] = []
    WEBAUTHN_RP_NAME: str = "Examance"

    # Password reset configuration
    PASSWORD_RESET_TOKEN_TTL_HOURS: int = 24

    # Self-registration (app/services/registration.py), always available: the account exists only after the mailed link is used and stays pending until admin approval (or an allowlisted domain). Without SMTP the link cannot be delivered; `send_email` logs each failed delivery.
    REGISTRATION_TOKEN_TTL_HOURS: int = 24
    # Minimum gap between two verification mails to the same address.
    REGISTRATION_RESEND_COOLDOWN_SECONDS: int = 300
    # Verified accounts nobody approved are erased after this many days (only when they hold no data, which a pending account cannot create).
    PENDING_ACCOUNT_RETENTION_DAYS: int = 90
    # Lifetime of the mailed link that confirms deleting one's own account (app/services/account_deletion.py).
    ACCOUNT_DELETION_TOKEN_TTL_MINUTES: int = 60
    # Exercise contributions (issue #65): decided proposals (payload already cleared) are dropped this many days after the decision; undecided ones after the second limit.
    CONTRIBUTION_RETENTION_DAYS: int = 30
    CONTRIBUTION_PENDING_MAX_DAYS: int = 180
    # Layout reports (issue #134): plaintext the teacher shared with the admins, dropped this many days after submission; one account may send this many per UTC day.
    LAYOUT_REPORT_RETENTION_DAYS: int = 90
    LAYOUT_REPORTS_PER_TEACHER_PER_DAY: int = 10
    # Result sharing (issue #207): lifetimes a teacher may pick for a student's link; the ciphertext is deleted when it expires.
    RESULT_SHARE_EXPIRY_DAYS: list[int] = [7, 14, 30, 90]
    RESULT_SHARE_MAX_BYTES: int = 25 * 1024 * 1024
    # Result, reply and criterion-sheet mails one account may send to students per UTC day (429 above).
    RESULT_MAILS_PER_TEACHER_PER_DAY: int = 250
    # Artemis servers teachers may relay results to (issue #209); the server only ever talks to these hosts, so it cannot be turned into a request proxy.
    ARTEMIS_ALLOWED_HOSTS: list[str] = ["artemis.tum.de"]

    # Per-account login throttling (`app.services.login_throttle`): slowapi limits per client IP and misses a distributed guess at one account. Exponential cooloff, capped on purpose so the lock always expires: otherwise anyone who knows an email could lock its owner out.
    LOGIN_THROTTLE_ENABLED: bool | None = None  # defaults to RATE_LIMIT_ENABLED
    LOGIN_MAX_FAILED_ATTEMPTS: int = 5
    LOGIN_LOCKOUT_BASE_SECONDS: int = 60
    LOGIN_LOCKOUT_MAX_SECONDS: int = 3600
    LOGIN_FAIL_WINDOW_SECONDS: int = 900

    @field_validator(
        "ALLOWED_HOSTS",
        "FRONTEND_ORIGINS",
        "WEBAUTHN_LEGACY_RP_IDS",
        "ARTEMIS_ALLOWED_HOSTS",
        mode="before",
    )
    @classmethod
    def parse_cors_origins(cls, v: object) -> list[str]:
        if isinstance(v, str):
            v_str = v.strip()
            if v_str.startswith("["):
                parsed = json.loads(v_str)
                if not isinstance(parsed, list):
                    raise ValueError("Expected a JSON array of origin strings.")
                return [str(origin) for origin in parsed]
            return [origin.strip() for origin in v_str.split(",") if origin.strip()]
        return v  # type: ignore[return-value]

    @model_validator(mode="after")
    def derive_frontend_origins(self) -> Settings:
        """Default the accepted origins to FRONTEND_URL's; entries are compared as bare origins, so a trailing slash or path is dropped."""
        origins = self.FRONTEND_ORIGINS or [self.FRONTEND_URL]
        normalized: list[str] = []
        for value in origins:
            parsed = urlparse(value.strip())
            if parsed.scheme and parsed.netloc:
                origin = f"{parsed.scheme}://{parsed.netloc}"
                if origin not in normalized:
                    normalized.append(origin)
        self.FRONTEND_ORIGINS = normalized
        return self

    @model_validator(mode="after")
    def validate_secret_key(self) -> Settings:
        """Refuse to start outside development with a published or too-short key. SECRET_KEY signs both access and refresh tokens; a known value lets anyone mint an admin token. Generate one with: openssl rand -hex 32"""
        if self.is_dev:
            return self
        if self.SECRET_KEY in PLACEHOLDER_SECRET_KEYS:
            raise ValueError(
                "SECRET_KEY is set to a published placeholder value. "
                "Generate a unique key with: openssl rand -hex 32"
            )
        if len(self.SECRET_KEY) < 32:
            raise ValueError(
                "SECRET_KEY must be at least 32 characters outside development. "
                "Generate one with: openssl rand -hex 32"
            )
        return self

    @model_validator(mode="after")
    def validate_initial_admin_password(self) -> Settings:
        """Refuse to start outside development with a published or too-short initial admin password."""
        if self.is_dev:
            return self
        if self.INITIAL_ADMIN_PASSWORD is not None and (
            self.INITIAL_ADMIN_PASSWORD in PLACEHOLDER_SECRET_KEYS
            or len(self.INITIAL_ADMIN_PASSWORD) < 12
        ):
            raise ValueError(
                "INITIAL_ADMIN_PASSWORD must be at least 12 characters outside development "
                "and cannot be a published placeholder value."
            )
        return self

    @model_validator(mode="after")
    def validate_frontend_url_for_email(self) -> Settings:
        """Refuse to start when password-reset links would point at a blocklisted domain. Enforced only when mail is really sent (SMTP_HOST set, not development): the relay rejects the message at DATA time, long after the user requested the reset."""
        if self.is_dev or not self.SMTP_HOST:
            return self
        host = urlparse(self.FRONTEND_URL).hostname or ""
        if host.endswith(BLOCKLISTED_LINK_DOMAINS):
            raise ValueError(
                f"FRONTEND_URL host '{host}' is a free-hosting domain commonly listed on "
                "URL blocklists; outbound mail relays reject password-reset links pointing "
                "there. Point FRONTEND_URL at a custom domain (ideally sharing the registrable "
                "domain of SMTP_FROM_EMAIL), or leave SMTP_HOST unset to disable email delivery."
            )
        return self

    @model_validator(mode="after")
    def separate_result_mailbox(self) -> Settings:
        """The result mailbox is emptied by `poll-bounces` and forwards what it cannot place to SMTP_FROM_EMAIL: the same address would delete those messages unseen (issue #221)."""
        result = (self.RESULT_MAIL_ADDRESS or "").strip().lower()
        if result and result == self.SMTP_FROM_EMAIL.strip().lower():
            raise ValueError(
                "RESULT_MAIL_ADDRESS must be a mailbox of its own, not SMTP_FROM_EMAIL: "
                "Examance empties it and forwards unmatched mail to SMTP_FROM_EMAIL."
            )
        return self

    @model_validator(mode="after")
    def require_blob_dir(self) -> Settings:
        if self.BLOB_STORAGE_BACKEND == "fs" and not self.BLOB_STORAGE_DIR:
            raise ValueError("BLOB_STORAGE_BACKEND=fs needs BLOB_STORAGE_DIR.")
        return self

    @model_validator(mode="after")
    def derive_rate_limit_storage(self) -> Settings:
        """Default the rate-limit backend to Redis; in-memory only in dev."""
        if not self.RATE_LIMIT_STORAGE_URI:
            self.RATE_LIMIT_STORAGE_URI = "memory://" if self.is_dev else self.REDIS_URL
        return self

    @model_validator(mode="after")
    def derive_webauthn_rp_id(self) -> Settings:
        """Default the relying-party ID to the frontend's own host."""
        if not self.WEBAUTHN_RP_ID:
            self.WEBAUTHN_RP_ID = urlparse(self.FRONTEND_URL).hostname or "localhost"
        # The current RP ID is never legacy, so a half-edited .env cannot make every new passkey a legacy one.
        self.WEBAUTHN_LEGACY_RP_IDS = [
            rp for rp in self.WEBAUTHN_LEGACY_RP_IDS if rp and rp != self.WEBAUTHN_RP_ID
        ]
        return self

    @model_validator(mode="after")
    def derive_login_throttle(self) -> Settings:
        """Default per-account throttling to whatever rate limiting is doing."""
        if self.LOGIN_THROTTLE_ENABLED is None:
            self.LOGIN_THROTTLE_ENABLED = self.RATE_LIMIT_ENABLED
        if self.LOGIN_MAX_FAILED_ATTEMPTS < 1:
            raise ValueError("LOGIN_MAX_FAILED_ATTEMPTS must be at least 1.")
        if self.LOGIN_LOCKOUT_MAX_SECONDS < self.LOGIN_LOCKOUT_BASE_SECONDS:
            raise ValueError(
                "LOGIN_LOCKOUT_MAX_SECONDS must not be below LOGIN_LOCKOUT_BASE_SECONDS."
            )
        return self

    @model_validator(mode="after")
    def derive_sync_url(self) -> Settings:
        if not self.DATABASE_URL_SYNC:
            # Derive sync DB URL from async DB URL
            self.DATABASE_URL_SYNC = (
                self.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql+psycopg2://")
                .replace("sqlite+aiosqlite://", "sqlite://")
            )
        return self

    @property
    def server_latex_available(self) -> bool:
        """Whether this server compiles LaTeX: outside development only through the separate worker container."""
        return bool(self.LATEX_WORKER_URL) or self.is_dev

    @property
    def is_dev(self) -> bool:
        return self.ENVIRONMENT == "development"

    @property
    def dev_origin_regex(self) -> str | None:
        """The only origin pattern: any port on localhost/127.0.0.1 in development. Hosted instances name every origin in FRONTEND_ORIGINS, to keep local-dev CSRF vectors away from them."""
        return LOCALHOST_ORIGIN_REGEX if self.is_dev else None


settings = Settings()
