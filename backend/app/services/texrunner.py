"""LaTeX runner shared by the backend and the LaTeX worker (`app/latex_worker.py`): TeX Live XeLaTeX with a format per template preamble (issue #341). Imports nothing that loads settings or secrets: the worker container runs it without either."""
from __future__ import annotations

import asyncio
import contextlib
import gzip
import hashlib
import logging
import os
import re
import shutil
import signal
import subprocess  # noqa: S404 - fixed arguments, never a shell
import sys
import tempfile
import time
import zlib
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any

from app.services import tex_box

logger = logging.getLogger(__name__)

PREVIEW_TIMEOUT_SECONDS = 30
COMPILE_TIMEOUT_SECONDS = 120

# Documents are untrusted: every tool starts through tex_box.py, which limits it to its job folder and the TeX installation; our texmf.cnf (read first through TEXMFCNF) forbids shell escape, and secrets stay out of the child's environment.
_CHILD_ENV_KEYS = ("PATH", "LANG", "LC_ALL", "TZ")
# Home and temporary files of the tools (font caches, generated bitmap fonts) live and die with the job folder.
_JOB_HOME = ".home"

_BACKEND_DIR = Path(__file__).resolve().parents[2]
ASSETS_DIR = _BACKEND_DIR / "latex-assets"
if not ASSETS_DIR.exists():
    ASSETS_DIR = Path("latex-assets")
CONFIG_DIR = _BACKEND_DIR / "latex-texlive"
# Formats built from template preambles; a run reads the one it uses and writes none (`_store_format` does).
FORMAT_DIR = Path(os.environ.get("LATEX_FORMAT_DIR", Path(tempfile.gettempdir()) / "examance-latex-formats"))
FORMAT_CACHE_ENTRIES = 64
FORMAT_CACHE_BYTES = 2 * 1024**3

_MAX_ERROR_LINES = 5
_PDF_NAME = "main.pdf"
_MAX_ERROR_LINE_CHARS = 200
_MAX_LOG_CHARS = 256 * 1024
_MAX_STDERR_BYTES = 64 * 1024

# Limits of one run. Memory: a full exam takes about 350 MB of address space and TeX's own tables end near that. The job's folder shares /tmp (512 MB in the worker) with one other job.
MAX_RUN_MEMORY_BYTES = 1024**3
MAX_RUN_FILE_BYTES = 100 * 1024**2
MAX_JOB_BYTES = 200 * 1024**2
MAX_PDF_BYTES = 64 * 1024**2
_SIZE_CHECK_SECONDS = 1.0
# Exit by "file too large", or by a kill of the kernel (container out of memory, CPU limit; `_kill` never gets this far).
_ENDED_BY_LIMIT = (-tex_box.SIGXFSZ, -9)
_TOO_LARGE = "The document needs more memory or writes larger files than a compile on the server may use."

# Auxiliary files a compile hands back and accepts as seeds (issue #341): a seeded run usually needs one TeX pass, not two.
AUX_FILE_NAMES = ("main.aux", "main.toc", "main.out")
MAX_AUX_FILE_BYTES = 512 * 1024
# Passes until the aux files settle; the browser engine uses the same limit (compiler.worker.ts).
MAX_TEX_PASSES = 4

_TEX_FLAGS = ["-no-shell-escape", "-no-parse-first-line", "-interaction=nonstopmode", "-halt-on-error"]
# The format ends right after the template load: everything before it is the same for every exam with the same layout options and packages.
_TEMPLATE_NAME = "{sty/Schulaufgabe}"
# XeTeX cannot dump OpenType fonts and the kernel loads one as soon as a font is selected: the dump runs in OT1 without Libertine (packages.sty), the document switches back after \endofdump.
_BEFORE_DUMP = "\\def\\ExamanceDeferFonts{}\\def\\encodingdefault{OT1}\\fontencoding{OT1}\n"
_AFTER_DUMP = (
    "\n\\csname endofdump\\endcsname\n"
    "\\def\\encodingdefault{TU}\\fontencoding{TU}\\RequirePackage{libertine}\\selectfont\n"
)


# Lines the format wrapper inserts before the document body: SyncTeX counts them, the client subtracts them (issue #347).
FORMAT_LINE_SHIFT = (_BEFORE_DUMP + _AFTER_DUMP).count("\n")
_ERROR_LINE = re.compile(r"^!", re.MULTILINE)
# What TeX, xdvipdfmx and the C library say when memory runs out.
_OUT_OF_MEMORY = re.compile(rb"memory exhausted|out of memory|cannot allocate memory|bad_alloc", re.IGNORECASE)
_LOG_LINE = re.compile(r"^l\.(\d+)(?: (.*))?$", re.MULTILINE)


def document_log(log: str, shift: int, tex: str) -> str:
    """The log with the `l.<n>` lines of the wrapped *tex* numbered as in the document sent, not the format wrapper TeX read (#470)."""
    if not shift:
        return log
    source = tex.split("\n")

    def renumber(m: re.Match[str]) -> str:
        n = int(m[1])
        # Same probe as the client's sourceMap.mapLine: lines TeX reports for \input files or packages keep their number.
        probe = (m[2] or "").strip()[-40:]
        if n <= shift or n > len(source) or (probe and probe not in source[n - 1]):
            return m[0]
        return f"l.{n - shift}" + (f" {m[2]}" if m[2] is not None else "")

    return _LOG_LINE.sub(renumber, log)


# A gzipped SyncTeX file of a long exam is a few hundred KB; anything far beyond that is dropped, not shipped.
MAX_SYNCTEX_BYTES = 4 * 1024 * 1024


@dataclass(frozen=True)
class TexResult:
    pdf: bytes
    aux: dict[str, bytes] = field(default_factory=dict)
    # Gzipped SyncTeX of main.tex for click-to-source (issue #347), only when asked for; lines past the preamble are shifted by synctex_line_shift.
    synctex: bytes | None = None
    synctex_line_shift: int = 0


class CompilationError(Exception):
    """Raised when TeX exits non-zero or the process fails. *log* is the sanitized TeX log (``_read_tex_log``), returned only to the requesting teacher and never logged (issue #166)."""

    def __init__(self, message: str, log: str | None = None) -> None:
        super().__init__(message)
        self.log = log


def _child_env(job: Path) -> dict[str, str]:
    env = {key: value for key in _CHILD_ENV_KEYS if (value := os.environ.get(key)) is not None}
    # The trailing ":" appends the distribution's defaults after ours.
    env["TEXMFCNF"] = f"{CONFIG_DIR}:"
    env["TEXFORMATS"] = f"{FORMAT_DIR}:"
    env["HOME"] = env["TMPDIR"] = str(job / _JOB_HOME)
    return env


def _box_command(cmd: list[str], job: Path, options: list[str]) -> list[str]:
    """*cmd* started through tex_box.py; as it is outside Linux (development only)."""
    if not sys.platform.startswith("linux"):
        return cmd
    # -I -S: the interpreter reads neither the environment nor site-packages, which also keeps the start short.
    return [sys.executable, "-I", "-S", tex_box.__file__, *options, str(job), *cmd]


@cache
def runs_confined() -> bool:
    """Whether this system can limit each run to its own files (Landlock), tried with the real tool until it gives an answer. OSError when it gave none (e.g. a timeout): nothing runs then and the next call tries again. Blocking: call it off the event loop."""
    if not sys.platform.startswith("linux"):
        return False
    job = Path(tempfile.mkdtemp(prefix="examance-box-"))
    try:
        (job / _JOB_HOME).mkdir()
        cmd = _box_command(["xelatex", "--version"], job, [f"--read={CONFIG_DIR}", "--self-test"])
        done = subprocess.run(cmd, cwd=job, env=_child_env(job), capture_output=True, timeout=30, check=False)  # noqa: S603 - fixed arguments
    except subprocess.SubprocessError as exc:
        raise OSError("The TeX box did not answer") from exc
    finally:
        shutil.rmtree(job, ignore_errors=True)
    if done.returncode not in (0, tex_box.TOOL_MISSING, tex_box.NO_LANDLOCK):
        raise OSError(f"The TeX box failed its test (code {done.returncode})")
    return done.returncode != tex_box.NO_LANDLOCK


# Process-wide cap on concurrent TeX runs; read from the environment, not app.config, so the worker never loads the backend settings.
_compile_slots = asyncio.Semaphore(max(1, int(os.environ.get("LATEX_MAX_CONCURRENT_COMPILES", 2))))
# Taken as well when runs cannot be confined: then only one job's files exist at a time.
_only_job = asyncio.Semaphore(1)


@contextlib.asynccontextmanager
async def _compile_slot(wait_seconds: float) -> AsyncIterator[None]:
    """Hold one TeX slot; waiting longer than *wait_seconds* raises TimeoutError."""
    needed = [_compile_slots] if await asyncio.to_thread(runs_confined) else [_only_job, _compile_slots]
    held: list[asyncio.Semaphore] = []
    try:
        try:
            async with asyncio.timeout(wait_seconds):
                for slot in needed:
                    await slot.acquire()
                    held.append(slot)
        except TimeoutError:
            logger.warning("LaTeX compile waited %.0f s for a free slot and gave up", wait_seconds)
            raise
        yield
    finally:
        for slot in held:
            slot.release()


def safe_path(tmpdir: Path, rel_path: str) -> Path:
    """Resolve *rel_path* inside *tmpdir*, refusing anything that escapes it."""
    resolved_root = tmpdir.resolve()
    target = (resolved_root / rel_path).resolve()
    if target != resolved_root and resolved_root not in target.parents:
        raise CompilationError("Invalid extra file path.")
    return target


def _read_tail(path: Path, limit: int) -> tuple[bytes, bool]:
    """The last *limit* bytes of *path* and whether that cut something off; empty when it cannot be read. Documents decide how large these files get, so never read one whole."""
    try:
        with path.open("rb") as file:
            size = file.seek(0, os.SEEK_END)
            file.seek(max(0, size - limit))
            return file.read(limit), size > limit
    except OSError:
        return b"", False


def _read_tex_log(tmpdir: Path, stderr: bytes) -> str:
    """The TeX log for the requesting teacher only, with stderr when the log names no error: the tmpdir path becomes "./" and the size is capped, keeping the tail. Never write it to server logs."""
    tail, cut = _read_tail(tmpdir / "main.log", _MAX_LOG_CHARS)
    text = tail.decode("utf-8", errors="replace")
    if not text.strip():
        text = stderr.decode("utf-8", errors="replace")
    elif stderr and not _ERROR_LINE.search(text):
        text += "\n" + stderr.decode("utf-8", errors="replace")
    for prefix in {str(tmpdir), str(tmpdir.resolve())}:
        text = text.replace(prefix + os.sep, "./").replace(prefix, ".")
    return "[... log truncated ...]\n" + text if cut else text


def _too_large(tmpdir: Path, stderr: bytes = b"") -> CompilationError:
    """The error of a run over its limits; the "! " line lets the app explain it (lib/latex/errorHelp.ts)."""
    return CompilationError(
        f"LaTeX compilation failed: {_TOO_LARGE}", log=f"{_read_tex_log(tmpdir, stderr)}\n! {_TOO_LARGE}\n",
    )


def _extract_tex_error(tmpdir: Path) -> str:
    """TeX's own error lines (starting with "!") from main.log: the short ``detail`` that may also be written to server logs. The full log only goes back to the caller (``_read_tex_log``)."""
    error_lines: list[str] = []
    with contextlib.suppress(OSError), (tmpdir / "main.log").open("rb") as file:
        # Line by line with a cap: a document decides how long the log and its lines get.
        while len(error_lines) < _MAX_ERROR_LINES and (line := file.readline(_MAX_LOG_CHARS)):
            stripped = line.strip()
            if stripped.startswith(b"!"):
                error_lines.append(stripped.decode("utf-8", errors="replace")[:_MAX_ERROR_LINE_CHARS])
    if error_lines:
        return " | ".join(error_lines)
    return "No TeX diagnostic was produced; check the document for errors."


def _kill(proc: asyncio.subprocess.Process) -> None:
    """End *proc* and whatever it started (each tool leads its own process group)."""
    with contextlib.suppress(ProcessLookupError):
        os.killpg(proc.pid, signal.SIGKILL)


def _folder_bytes(folder: Path) -> int:
    total = 0
    for root, _dirs, names in os.walk(folder):
        for name in names:
            # Tools remove their temporary files while this walks.
            with contextlib.suppress(OSError):
                total += os.lstat(os.path.join(root, name)).st_size
    return total


async def _wait_within_limits(proc: asyncio.subprocess.Process, cwd: Path, deadline: float) -> None:
    """Wait for *proc* until *deadline* (TimeoutError) or until its folder outgrows MAX_JOB_BYTES (CompilationError)."""
    while True:
        try:
            await asyncio.wait_for(proc.wait(), timeout=max(0.1, min(_SIZE_CHECK_SECONDS, deadline - time.monotonic())))
            return
        except TimeoutError:
            if time.monotonic() >= deadline:
                raise
        if await asyncio.to_thread(_folder_bytes, cwd) > MAX_JOB_BYTES:
            raise await asyncio.to_thread(_too_large, cwd)


def _run_limits(deadline: float) -> list[str]:
    """tex_box.py options with the resource limits of one run; the CPU limit only catches what outlives the deadline."""
    limits = {
        "AS": MAX_RUN_MEMORY_BYTES,
        "FSIZE": MAX_RUN_FILE_BYTES,
        "CORE": 0,
        "CPU": max(1, int(deadline - time.monotonic())) + 5,
    }
    return [f"--limit={name}:{value}" for name, value in limits.items()]


async def _run(
    cmd: list[str], cwd: Path, deadline: float, label: str, read: tuple[Path, ...] = (),
) -> tuple[int, bytes]:
    """Run one TeX tool in *cwd* until *deadline* (monotonic), with *read* as the only extra files it may open; stderr goes to a file, so a run killed on timeout still shows how far it got. OSError when the tool never started, CompilationError when it hit a limit."""
    err_path = cwd / f"{label}.err"
    (cwd / _JOB_HOME).mkdir(exist_ok=True)
    options = [*_run_limits(deadline), *(f"--read={path}" for path in (CONFIG_DIR, *read))]
    if not await asyncio.to_thread(runs_confined):
        options.append("--open")
    with err_path.open("wb") as err:
        proc = await asyncio.create_subprocess_exec(
            *_box_command(cmd, cwd, options), stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
            stderr=err, cwd=str(cwd), env=_child_env(cwd), start_new_session=True,
        )
        try:
            await _wait_within_limits(proc, cwd, deadline)
        except TimeoutError:
            # The step only: document content is never logged.
            logger.warning("LaTeX %s timed out", label)
            raise
        finally:
            # Also on CancelledError (client disconnect): never leave an orphaned TeX running.
            if proc.returncode is None:
                _kill(proc)
                await proc.wait()
    if proc.returncode in (tex_box.NO_LANDLOCK, tex_box.BOX_FAILED, tex_box.TOOL_MISSING):
        raise OSError(f"{cmd[0]} could not be started (code {proc.returncode})")
    returncode = proc.returncode or 0
    stderr, _ = await asyncio.to_thread(_read_tail, err_path, _MAX_STDERR_BYTES)
    if returncode in _ENDED_BY_LIMIT or (returncode and _OUT_OF_MEMORY.search(stderr)):
        logger.warning("LaTeX %s went over its limits", label)
        raise await asyncio.to_thread(_too_large, cwd, stderr)
    return returncode, stderr


def _copy_assets(target: Path) -> None:
    if ASSETS_DIR.exists():
        for item in ASSETS_DIR.iterdir():
            dest = target / item.name
            if item.is_dir():
                shutil.copytree(item, dest, dirs_exist_ok=True)
            else:
                shutil.copy2(item, dest)


_assets_digest: str | None = None


def _environment_digest() -> str:
    """What a format depends on besides its preamble: the bundled assets and the TeX Live installation."""
    global _assets_digest
    if _assets_digest is None:
        h = hashlib.sha256(os.environ.get("TL_SNAPSHOT", "").encode())
        h.update(str(shutil.which("xelatex")).encode())
        # The dump wrapper and our TeX Live config shape the format too; the format volume outlives deploys.
        h.update((_BEFORE_DUMP + _AFTER_DUMP).encode())
        for root in (ASSETS_DIR, CONFIG_DIR):
            if root.exists():
                for path in sorted(p for p in root.rglob("*") if p.is_file()):
                    h.update(str(path.relative_to(root)).encode() + b"\0" + path.read_bytes())
        _assets_digest = h.hexdigest()
    return _assets_digest


def split_preamble(main_tex: str) -> tuple[str, str] | None:
    """The document as (part up to and including the template load, rest), or None when it does not load the template."""
    # Plain string searches, no regex: documents are untrusted and a backtracking pattern could be made to run for minutes.
    name_at = main_tex.find(_TEMPLATE_NAME)
    class_at = main_tex.find("\\documentclass")
    if name_at < 0 or class_at < 0 or class_at > name_at:
        return None
    head = main_tex[:name_at]
    if head.endswith("]"):
        head = head[: head.rfind("[")] if "[" in head else ""
    if not head.endswith("\\usepackage"):
        return None
    end = name_at + len(_TEMPLATE_NAME)
    return main_tex[:end], main_tex[end:]


def format_key(preamble: str) -> str:
    return hashlib.sha256((_environment_digest() + "\0" + preamble).encode()).hexdigest()[:40]


def _prune_formats() -> None:
    """Least recently used formats go first, over FORMAT_CACHE_ENTRIES or FORMAT_CACHE_BYTES."""
    stats: list[tuple[float, int, Path]] = []
    for path in FORMAT_DIR.glob("*.fmt"):
        # Another worker process may prune the same directory at the same time.
        with contextlib.suppress(OSError):
            st = path.stat()
            stats.append((st.st_mtime, st.st_size, path))
    total = 0
    for index, (_mtime, size, path) in enumerate(sorted(stats, key=lambda s: s[0], reverse=True)):
        total += size
        if index >= FORMAT_CACHE_ENTRIES or total > FORMAT_CACHE_BYTES:
            with contextlib.suppress(OSError):
                path.unlink(missing_ok=True)


_format_locks: dict[str, asyncio.Lock] = {}
# Preambles whose format failed to build in this process (e.g. a package loads a native font at load time): they compile plainly at once.
_failed_formats: set[str] = set()
_MAX_FAILED_FORMATS = FORMAT_CACHE_ENTRIES * 4


async def _ensure_format(preamble: str, deadline: float) -> str | None:
    """The format name for *preamble*, built on first use; None when it cannot be built (the caller then compiles without one)."""
    # The first call hashes the bundled assets: off the event loop.
    key = await asyncio.to_thread(format_key, preamble)
    if key in _failed_formats:
        return None
    lock = _format_locks.setdefault(key, asyncio.Lock())
    try:
        async with lock:
            return await _build_format(key, preamble, deadline)
    finally:
        # Drop the lock once nobody holds or waits on it, so the dict stays as small as the set of builds in flight.
        if not lock.locked() and not getattr(lock, "_waiters", None):
            _format_locks.pop(key, None)


def _prepare_format_dir(work: Path, preamble: str) -> None:
    _copy_assets(work)
    (work / "fmt.tex").write_text(_BEFORE_DUMP + preamble + _AFTER_DUMP, encoding="utf-8")


def _store_format(built: Path, key: str) -> None:
    FORMAT_DIR.mkdir(parents=True, exist_ok=True)
    partial = FORMAT_DIR / f"{key}.fmt.part"
    shutil.copyfile(built, partial)
    os.replace(partial, FORMAT_DIR / f"{key}.fmt")


async def _to_thread_settled(fn: Callable[..., None], *args: Any) -> None:
    """`asyncio.to_thread` that, when cancelled, still waits for the thread, so cleanup never races a half-done write."""
    task = asyncio.ensure_future(asyncio.to_thread(fn, *args))
    try:
        await asyncio.shield(task)
    except asyncio.CancelledError:
        await asyncio.wait({task})
        raise


async def _build_format(key: str, preamble: str, deadline: float) -> str | None:
    path = FORMAT_DIR / f"{key}.fmt"
    if path.exists():
        with contextlib.suppress(OSError):
            os.utime(path)
        return key
    if key in _failed_formats:
        return None
    started = time.monotonic()
    work = Path(tempfile.mkdtemp(prefix="examance-format-"))
    try:
        await _to_thread_settled(_prepare_format_dir, work, preamble)
        cmd = ["xelatex", "-ini", *_TEX_FLAGS, f"-jobname={key}", "&xelatex", "mylatexformat.ltx", "fmt.tex"]
        try:
            returncode, _ = await _run(cmd, work, deadline, "format")
        except CompilationError:
            returncode = 1
        built = work / f"{key}.fmt"
        if returncode != 0 or not built.exists():
            # A preamble the format cannot hold still compiles, just without the head start; remembered so it never retries.
            if len(_failed_formats) >= _MAX_FAILED_FORMATS:
                _failed_formats.clear()
            _failed_formats.add(key)
            logger.info("LaTeX format build failed after %.1f s; compiling without", time.monotonic() - started)
            return None
        await asyncio.to_thread(_store_format, built, key)
    except TimeoutError:
        # TimeoutError is an OSError: it must reach the caller, not count as a storage failure.
        raise
    except OSError as exc:
        logger.warning("LaTeX format could not be stored: %s", exc)
        return None
    finally:
        await asyncio.to_thread(shutil.rmtree, work, ignore_errors=True)
    await asyncio.to_thread(_prune_formats)
    logger.info("LaTeX format built in %.1f s", time.monotonic() - started)
    return key


def _read_aux_files(tmpdir: Path) -> dict[str, bytes]:
    aux: dict[str, bytes] = {}
    for name in AUX_FILE_NAMES:
        path = tmpdir / name
        if path.is_file() and 0 < path.stat().st_size <= MAX_AUX_FILE_BYTES:
            aux[name] = path.read_bytes()
    return aux


def _prepare_workdir(tmpdir: Path, files: dict[str, bytes], seed_aux: dict[str, bytes]) -> None:
    _copy_assets(tmpdir)
    for rel_path, content in files.items():
        target_path = safe_path(tmpdir, rel_path)
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(content)
    for name, content in seed_aux.items():
        if name not in AUX_FILE_NAMES or len(content) > MAX_AUX_FILE_BYTES:
            raise CompilationError("Invalid auxiliary file.")
        (tmpdir / name).write_bytes(content)


async def _run_passes(
    tmpdir: Path, tex_args: list[str], seeded: bool, deadline: float, read: tuple[Path, ...],
) -> int:
    """XeLaTeX without PDF output until the aux files settle (at most MAX_TEX_PASSES); returns the number of passes."""
    aux = _read_aux_files(tmpdir)
    passes = 0
    while True:
        passes += 1
        cmd = ["xelatex", *_TEX_FLAGS, "-no-pdf", *tex_args, "main.tex"]
        returncode, stderr = await _run(cmd, tmpdir, deadline, "xelatex", read)
        if returncode != 0:
            raise CompilationError(
                f"LaTeX compilation failed: {await asyncio.to_thread(_extract_tex_error, tmpdir)}",
                log=await asyncio.to_thread(_read_tex_log, tmpdir, stderr),
            )
        # A first run without seeds read no aux at all, so it never counts as settled.
        settled = _read_aux_files(tmpdir)
        if (settled == aux and (passes > 1 or seeded)) or passes >= MAX_TEX_PASSES:
            return passes
        aux = settled


async def _run_passes_or_unseeded(
    tmpdir: Path, tex_args: list[str], seeded: bool, deadline: float, read: tuple[Path, ...],
) -> int:
    """``_run_passes``, retried once without the seeds when a seeded run fails: a stale seed (a macro the document no longer defines) must not fail the compile."""
    try:
        return await _run_passes(tmpdir, tex_args, seeded, deadline, read)
    except CompilationError:
        if not seeded:
            raise
    for name in AUX_FILE_NAMES:
        (tmpdir / name).unlink(missing_ok=True)
    return await _run_passes(tmpdir, tex_args, False, deadline, read)


def _public_input_path(path: str, tmpdir: Path) -> str:
    """A SyncTeX input path without the server's layout: work-dir files relative to it, TeX Live files from `texmf-dist/`, anything else by its name."""
    for root in (str(tmpdir), str(tmpdir.resolve())):
        if path.startswith(root + "/"):
            return "./" + os.path.normpath(path[len(root) + 1:])
    marker = path.find("texmf-dist/")
    return path[marker:] if marker >= 0 else Path(path).name


def _strip_server_paths(synctex: str, tmpdir: Path) -> str:
    """The SyncTeX text with every `Input:<tag>:<path>` line's path made public (`_public_input_path`); the client resolves only main.tex."""
    lines = synctex.split("\n")
    for i, line in enumerate(lines):
        if not line.startswith("Input:"):
            continue
        head, sep, path = line.partition(":")[2].partition(":")
        if sep:
            lines[i] = f"Input:{head}:{_public_input_path(path, tmpdir)}"
    return "\n".join(lines)


def _read_synctex(tmpdir: Path) -> bytes | None:
    """The gzipped SyncTeX of the run, with server paths removed; None when missing or over MAX_SYNCTEX_BYTES (compressed or ten times that unpacked)."""
    path = tmpdir / "main.synctex.gz"
    if not path.is_file() or path.stat().st_size > MAX_SYNCTEX_BYTES:
        return None
    unpacker = zlib.decompressobj(wbits=31)
    raw = unpacker.decompress(path.read_bytes(), 10 * MAX_SYNCTEX_BYTES)
    if unpacker.unconsumed_tail:
        return None
    text = _strip_server_paths(raw.decode("utf-8", errors="replace"), tmpdir)
    return gzip.compress(text.encode("utf-8"), mtime=0)


def _collect_result(tmpdir: Path, synctex: bool, formatted: bool) -> TexResult:
    if (tmpdir / _PDF_NAME).stat().st_size > MAX_PDF_BYTES:
        raise _too_large(tmpdir)
    return TexResult(
        pdf=(tmpdir / _PDF_NAME).read_bytes(), aux=_read_aux_files(tmpdir),
        synctex=_read_synctex(tmpdir) if synctex else None,
        synctex_line_shift=FORMAT_LINE_SHIFT if formatted else 0,
    )


async def run_tex(
    main_tex: str,
    files: dict[str, bytes],
    time_limit: float,
    seed_aux: dict[str, bytes] | None = None,
    synctex: bool = False,
) -> TexResult:
    """Compile *main_tex* with the bundled assets plus *files* (relative path -> bytes, written after the assets) and return the PDF and the aux files (and with *synctex* the gzipped SyncTeX). TeX runs until the aux files settle, starting from *seed_aux* (names from AUX_FILE_NAMES) when given; the PDF is written once at the end. Raises CompilationError or TimeoutError."""
    # The folder exists only while the job holds its slot, so waiting jobs have no files on disk.
    async with _compile_slot(time_limit):
        tmpdir = Path(tempfile.mkdtemp(prefix="blindgrade-latex-"))
        try:
            await _to_thread_settled(_prepare_workdir, tmpdir, files, seed_aux or {})
            return await _compile_in(tmpdir, main_tex, time_limit, bool(seed_aux), synctex)
        finally:
            await asyncio.to_thread(shutil.rmtree, tmpdir, ignore_errors=True)


async def _compile_in(tmpdir: Path, main_tex: str, time_limit: float, seeded: bool, synctex: bool) -> TexResult:
    """`run_tex` in the prepared *tmpdir*: format, TeX passes, PDF."""
    # The run gets the whole limit; the wait for a slot has its own.
    started = time.monotonic()
    deadline = started + time_limit
    fmt_args: list[str] = []
    fmt_files: tuple[Path, ...] = ()
    parts = split_preamble(main_tex)
    if parts is not None and (fmt := await _ensure_format(parts[0], deadline)) is not None:
        fmt_args = [f"-fmt={fmt}"]
        fmt_files = (FORMAT_DIR / f"{fmt}.fmt",)
        main_tex = _BEFORE_DUMP + parts[0] + _AFTER_DUMP + parts[1]
    (tmpdir / "main.tex").write_text(main_tex, encoding="utf-8")
    format_ready = time.monotonic()
    tex_args = [*fmt_args, "-synctex=1"] if synctex else fmt_args
    try:
        passes = await _run_passes_or_unseeded(tmpdir, tex_args, seeded, deadline, fmt_files)
    except CompilationError as err:
        if fmt_args and err.log:
            err.log = document_log(err.log, FORMAT_LINE_SHIFT, main_tex)
        raise
    returncode, stderr = await _run(
        ["xdvipdfmx", "-q", "-E", "-o", _PDF_NAME, "main.xdv"], tmpdir, deadline, "xdvipdfmx",
    )
    # Durations and counts only: shows where the time goes; document content is never logged.
    logger.info(
        "LaTeX compile took %.1f s (format %s %.1f s, %d passes, seeded=%s)",
        time.monotonic() - started, "used" if fmt_args else "none",
        format_ready - started, passes, seeded,
    )
    if returncode != 0 or not (tmpdir / _PDF_NAME).exists():
        raise CompilationError(
            "LaTeX compilation failed: the PDF could not be written.",
            log=await asyncio.to_thread(_read_tex_log, tmpdir, stderr),
        )
    return await asyncio.to_thread(_collect_result, tmpdir, synctex, bool(fmt_args))
