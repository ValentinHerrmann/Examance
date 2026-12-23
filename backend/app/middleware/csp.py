"""Content Security Policy header injection middleware."""
from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app.config import settings


class CSPMiddleware(BaseHTTPMiddleware):
    """Inject a strict Content-Security-Policy header on every response; one a response sets itself (`resource_response`) stays."""

    def _build_csp(self) -> str:
        # Inline styles only for SvelteKit hydration; script-src 'self' (no eval, no inline scripts). connect-src covers only the API's own responses; CORS preflight is CORSMiddleware's job.
        return (
            "default-src 'none'; "
            "script-src 'self'; "
            f"connect-src 'self' {' '.join(settings.FRONTEND_ORIGINS)}; "
            "worker-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; "
            "font-src 'self'; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response: Response = await call_next(request)
        response.headers.setdefault("Content-Security-Policy", self._build_csp())
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response
