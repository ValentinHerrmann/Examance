"""The one way to build an HTTP error: the `code` header is what the frontend translates."""

from typing import Any

from fastapi import HTTPException


def api_error(
    status_code: int, detail: Any, code: str, headers: dict[str, str] | None = None
) -> HTTPException:
    """An `HTTPException` carrying the stable `ERR_*` code (extra headers merged in)."""
    return HTTPException(status_code=status_code, detail=detail, headers={"code": code, **(headers or {})})
