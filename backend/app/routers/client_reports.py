"""POST /api/v1/client-reports: one anonymous log line per failure a student page could not recover from, so a link that fails for some students can be diagnosed. Nothing is stored."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Request, Response, status

from app.middleware.rate_limit import limiter
from app.schemas.client_report import ClientReport

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/client-reports", tags=["client-reports"])


def _clean(text: str) -> str:
    """Printable characters only, so a report cannot forge further log lines."""
    return "".join(c if c.isprintable() else "?" for c in text)


@router.post("", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/minute")
async def create_client_report(
    body: ClientReport,
    request: Request,  # required by slowapi
) -> Response:
    """Public, no session; logs the report without the client's address."""
    logger.warning(
        "client report page=%s stage=%s status=%s browser=%r version=%r error=%r",
        body.page,
        body.stage,
        body.status,
        _clean(body.browser),
        _clean(body.version),
        _clean(body.error),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
