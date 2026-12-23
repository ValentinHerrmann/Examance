"""LaTeX compilation: validates the request, then runs TeX in the worker or here."""
from __future__ import annotations

import ctypes
import logging
import re
import sys

import httpx
from fastapi.responses import JSONResponse

from app.config import settings
from app.schemas.binary import encode_b64, strict_b64decode
from app.services.latex_packages import PackageLayer, document_body, exercise_entries, with_packages
from app.services.latex_resources import validate_resource_name
from app.services.logo import ResolvedLogo
from app.services.texrunner import (
    COMPILE_TIMEOUT_SECONDS,
    PREVIEW_TIMEOUT_SECONDS,
    CompilationError,
    TexResult,
    run_tex,
)

__all__ = ["CompilationError", "TexResult", "compilation_failed_response", "compile_latex"]

logger = logging.getLogger(__name__)

_PR_SET_DUMPABLE = 4

# A tripwire for the obvious ways a document asks for a file outside its directory, not the boundary (that is the worker container): TeX can build paths in many ways.
_ABSOLUTE_OR_PARENT_PATH = re.compile(
    r"\\(?:input|include|InputIfFileExists|openin|openout|write|read|usepackage|RequirePackage"
    r"|lstinputlisting|includegraphics|import|subimport|verbatiminput)"
    r"\s*(?:\[[^\]]*\])?\s*\{?\s*(?:/|\.\./|~|\\\\)",
)


def forbid_environ_reads() -> None:
    """Make this process's /proc/<pid>/environ and memory unreadable to its same-user children. Linux only, called once at startup; matters when TeX runs here instead of the worker."""
    if not sys.platform.startswith("linux"):
        return
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.prctl(_PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
            raise OSError(ctypes.get_errno(), "prctl(PR_SET_DUMPABLE, 0) failed")
    except (OSError, AttributeError) as exc:
        logger.warning("Could not hide the server environment from LaTeX compiles: %s", exc)


def compilation_failed_response(exc: CompilationError) -> JSONResponse:
    """422 ``ERR_COMPILE_FAILED``: the TeX diagnostic as ``detail``, the full log as ``log``."""
    return JSONResponse(
        status_code=422,
        content={"detail": str(exc), "code": "ERR_COMPILE_FAILED", "log": exc.log},
        headers={"code": "ERR_COMPILE_FAILED"},
    )


def reject_unsafe_paths(latex_source: str) -> None:
    """Raise CompilationError if *latex_source* references an absolute or parent path (fails fast with a clear message on the common cases)."""
    if _ABSOLUTE_OR_PARENT_PATH.search(latex_source):
        raise CompilationError("Absolute and parent-directory file references are not permitted.")


def _with_body_packages(doc: str) -> str:
    return with_packages(doc, [PackageLayer("exercise", exercise_entries(document_body(doc)))])


async def _run_in_worker(
    main_tex: str, files: dict[str, bytes], time_limit: float, seed_aux: dict[str, bytes], synctex: bool
) -> TexResult:
    """POST the job to the LaTeX worker and map its answer back onto the local runner's errors."""
    job = {
        "main_tex": main_tex,
        "files": {path: encode_b64(blob) for path, blob in files.items()},
        "seed_aux": {name: encode_b64(blob) for name, blob in seed_aux.items()},
        "timeout": time_limit,
        "synctex": synctex,
    }
    try:
        # Slot wait plus the run; internal only, since the browser polls a background job (services/compile_jobs.py).
        async with httpx.AsyncClient(timeout=2 * time_limit + 10) as client:
            res = await client.post(f"{settings.LATEX_WORKER_URL.rstrip('/')}/compile", json=job)
    except httpx.TimeoutException:
        raise TimeoutError from None
    except httpx.HTTPError as exc:
        raise OSError(f"LaTeX worker unreachable: {exc}") from exc
    if res.status_code == 200:
        body = res.json()
        return TexResult(
            pdf=strict_b64decode(body["pdf_b64"]),
            aux={name: strict_b64decode(blob) for name, blob in body.get("aux", {}).items()},
            synctex=strict_b64decode(body["synctex_b64"]) if body.get("synctex_b64") else None,
            synctex_line_shift=int(body.get("synctex_line_shift", 0)),
        )
    if res.status_code == 422:
        body = res.json()
        raise CompilationError(str(body.get("detail", "")), log=body.get("log"))
    if res.status_code == 504:
        raise TimeoutError
    raise OSError(f"LaTeX worker answered {res.status_code}")


async def compile_latex(
    latex_source: str,
    preview: bool = True,
    binary_files: dict[str, bytes] | None = None,
    logo: ResolvedLogo | None = None,
    seed_aux: dict[str, bytes] | None = None,
    synctex: bool = False,
) -> TexResult:
    """Compile *latex_source* (OSError when this server compiles no LaTeX) and return the PDF and aux files (with *synctex* also the gzipped SyncTeX, issue #347). *binary_files* are teacher resources by flat name, validated so they cannot escape the workdir or shadow a .sty; *logo* is the logo; *seed_aux* the previous compile's aux files (TeX reads them as code, so they pass the same path tripwire)."""
    if not settings.server_latex_available:
        raise OSError("LATEX_WORKER_URL is not set, so this server compiles no LaTeX")
    reject_unsafe_paths(latex_source)
    seed_aux = seed_aux or {}
    for blob in seed_aux.values():
        reject_unsafe_paths(blob.decode("utf-8", errors="replace"))
    if "\\documentclass" not in latex_source:
        latex_source = _with_body_packages(f"""\\documentclass[a4paper]{{article}}
\\usepackage[sans,punkte]{{sty/Schulaufgabe}}
\\usetikzlibrary{{shapes.geometric, arrows}}
\\neverindent
\\WarningsOff
\\begin{{document}}
{latex_source}
\\end{{document}}
""")
    files = {validate_resource_name(name): blob for name, blob in (binary_files or {}).items()}
    if logo is not None:
        files[logo.filename] = logo.content
    time_limit = PREVIEW_TIMEOUT_SECONDS if preview else COMPILE_TIMEOUT_SECONDS
    # Document content is NEVER logged (see schemas/latex.py). Sizes only.
    logger.debug(
        "Starting LaTeX compilation (preview=%s, main.tex=%d chars, files=%d/%d bytes)",
        preview, len(latex_source), len(files), sum(len(b) for b in files.values()),
    )
    if settings.LATEX_WORKER_URL:
        return await _run_in_worker(latex_source, files, time_limit, seed_aux, synctex)
    return await run_tex(latex_source, files, time_limit, seed_aux, synctex)
