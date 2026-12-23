"""The TeX box (services/tex_box.py): a run opens its own job folder and the TeX installation, nothing else. With REQUIRE_TEX=1 (CI, inside the built image) nothing here may skip."""
from __future__ import annotations

import asyncio
import os
import re
import subprocess  # noqa: S404
import sys
import time
import tracemalloc
import zlib
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from app import latex_worker
from app.services import tex_box, texrunner
from app.services.texrunner import CompilationError, run_tex

MARKER = "examance-marker-text"


def _box(job: Path, *command: str, read: tuple[Path, ...] = ()) -> subprocess.CompletedProcess[str]:
    options = [f"--read={path}" for path in read]
    return subprocess.run(  # noqa: S603
        [sys.executable, "-I", "-S", tex_box.__file__, *options, str(job), *command],
        capture_output=True, text=True, timeout=30, check=False,
    )


@pytest.fixture
def folders(tmp_path: Path) -> tuple[Path, Path]:
    """The job's folder and another one beside it, each with a file."""
    for name in ("job", "other"):
        (tmp_path / name).mkdir()
        (tmp_path / name / "note.txt").write_text(MARKER)
    return tmp_path / "job", tmp_path / "other"


@pytest.mark.usefixtures("confined_runs")
def test_a_tool_opens_its_job_folder_only(folders: tuple[Path, Path]) -> None:
    job, other = folders
    assert _box(job, "cat", str(job / "note.txt")).stdout == MARKER
    assert MARKER not in _box(job, "cat", str(other / "note.txt")).stdout
    # What the tool starts is limited the same way.
    assert MARKER not in _box(job, "sh", "-c", f"cat '{other}/note.txt'; true").stdout
    # A path the runner grants, here the run's format file, opens for reading.
    assert _box(job, "cat", str(other / "note.txt"), read=(other / "note.txt",)).stdout == MARKER


@pytest.mark.usefixtures("confined_runs")
def test_a_tool_writes_its_job_folder_only(folders: tuple[Path, Path]) -> None:
    job, other = folders
    script = f"echo x > '{job}/new.txt'; echo x > '{other}/new.txt'; echo x > '{other}/note.txt'; echo x > /dev/null"
    _box(job, "sh", "-c", script, read=(other,))
    assert (job / "new.txt").exists()
    assert not (other / "new.txt").exists()
    assert (other / "note.txt").read_text() == MARKER


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="Linux only")
def test_box_exit_codes_name_what_is_missing(tmp_path: Path) -> None:
    assert _box(tmp_path, "examance-no-such-tool").returncode in (tex_box.TOOL_MISSING, tex_box.NO_LANDLOCK)
    assert tex_box.main(["--unknown", str(tmp_path), "true"]) == tex_box.BOX_FAILED


@pytest.mark.asyncio
@pytest.mark.parametrize("code", [tex_box.NO_LANDLOCK, tex_box.BOX_FAILED, tex_box.TOOL_MISSING])
async def test_a_tool_that_never_ran_is_a_service_problem(
    code: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """503 for the teacher, not a LaTeX error about the document."""
    monkeypatch.setattr(texrunner, "_box_command", lambda *_args: ["sh", "-c", f"exit {code}"])
    deadline = time.monotonic() + 10
    with pytest.raises(OSError, match="could not be started"):
        await texrunner._run(["xelatex"], tmp_path, deadline, "xelatex")


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="Linux only")
def test_the_box_is_asked_again_until_it_answers(monkeypatch: pytest.MonkeyPatch) -> None:
    """A slow start must not leave the server on the mode for systems without Landlock."""
    answers = iter([subprocess.TimeoutExpired("x", 30), 1, tex_box.NO_LANDLOCK])

    def answer(cmd: list[str], **_kwargs: object) -> subprocess.CompletedProcess[bytes]:
        value = next(answers)
        if isinstance(value, Exception):
            raise value
        return subprocess.CompletedProcess(cmd, value)

    monkeypatch.setattr(subprocess, "run", answer)
    texrunner.runs_confined.cache_clear()
    try:
        for _ in range(2):
            with pytest.raises(OSError, match="TeX box"):
                texrunner.runs_confined()
        assert texrunner.runs_confined() is False
        assert texrunner.runs_confined() is False
    finally:
        texrunner.runs_confined.cache_clear()


@pytest.mark.asyncio
async def test_the_worker_starts_before_the_box_answers(caplog: pytest.LogCaptureFixture) -> None:
    with patch.object(latex_worker, "runs_confined", side_effect=OSError("busy")):
        async with latex_worker.lifespan(latex_worker.app):
            pass
    assert "not checked yet: busy" in caplog.text


@pytest.mark.asyncio
async def test_a_timeout_ends_everything_the_tool_started(tmp_path: Path) -> None:
    script = "sleep 60 & echo $! > child.pid; wait"
    deadline = time.monotonic() + 1.5
    with pytest.raises(TimeoutError):
        await texrunner._run(["sh", "-c", script], tmp_path, deadline, "xelatex")
    child = int((tmp_path / "child.pid").read_text())
    for _ in range(50):
        try:
            state = Path(f"/proc/{child}/stat").read_text().rpartition(")")[2].split()[0]
        except (FileNotFoundError, ProcessLookupError):
            return
        # The image's init collects ended children (REQUIRE_TEX: these tests run in the image); elsewhere one may stay as a zombie.
        if state == "Z" and not os.environ.get("REQUIRE_TEX"):
            return
        await asyncio.sleep(0.1)
    pytest.fail("the child still runs")


@pytest.mark.asyncio
async def test_without_the_box_only_one_job_exists_at_a_time(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "runs_confined", lambda: False)
    monkeypatch.setattr(texrunner, "_compile_slots", asyncio.Semaphore(4))
    monkeypatch.setattr(texrunner, "_only_job", asyncio.Semaphore(1))
    folders: list[Path] = []
    alone: list[bool] = []
    prepare = texrunner._prepare_workdir

    def prepare_and_note(job: Path, *args: object) -> None:
        alone.append(not any(folder.exists() for folder in folders))
        folders.append(job)
        prepare(job, *args)  # type: ignore[arg-type]

    async def compile_in(*_args: object) -> texrunner.TexResult:
        await asyncio.sleep(0.05)
        return texrunner.TexResult(pdf=b"%PDF-")

    monkeypatch.setattr(texrunner, "_prepare_workdir", prepare_and_note)
    monkeypatch.setattr(texrunner, "_compile_in", compile_in)
    await asyncio.gather(*(run_tex("x", {}, 10) for _ in range(3)))
    assert alone == [True, True, True]


@pytest.mark.asyncio
@pytest.mark.parametrize(("confined", "level"), [(True, "INFO"), (False, "WARNING")])
async def test_the_worker_logs_how_runs_are_limited(
    confined: bool, level: str, caplog: pytest.LogCaptureFixture
) -> None:
    with patch.object(latex_worker, "runs_confined", return_value=confined), caplog.at_level("INFO"):
        async with latex_worker.lifespan(latex_worker.app):
            pass
    assert [r.levelname for r in caplog.records if r.getMessage().startswith("TeX runs")] == [level]


def _document(body: str) -> str:
    return "\\documentclass{article}\\makeatletter\\begin{document}x" + body + "\\end{document}"


async def _output(body: str) -> str:
    """Everything a compile of *body* hands back, with the PDF's streams unpacked."""
    try:
        result = await run_tex(_document(body), {"inside.txt": MARKER.encode()}, time_limit=60)
    except CompilationError as exc:
        return exc.log or ""
    parts = [*result.aux.values(), result.pdf]
    for stream in re.findall(rb"stream\r?\n(.*?)endstream", result.pdf, re.DOTALL):
        try:
            parts.append(zlib.decompress(stream))
        except zlib.error:
            continue
    return b"\n".join(parts).decode("latin-1")


_READ_TO_AUX = r"\newread\f\openin\f=%s \ifeof\f\else\read\f to\x\immediate\write\@auxout{\@percentchar\x}\fi"
_ATTACH = r"\special{pdf:fstream @f (%s)}\special{pdf:put @catalog << /Marker @f >>}"


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex", "confined_runs")
@pytest.mark.parametrize("construct", [_READ_TO_AUX, _ATTACH])
async def test_documents_read_their_own_files_only(construct: str, tmp_path: Path) -> None:
    outside = tmp_path / "outside.txt"
    outside.write_text(MARKER)
    # The same construct does read a file of the job, so the checks below mean something.
    assert MARKER in await _output(construct % "inside.txt")
    assert MARKER not in await _output(construct % outside)
    relative = "../" * 8 + str(outside).lstrip("/")
    assert MARKER not in await _output(construct % relative)


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex", "confined_runs")
async def test_documents_do_not_read_the_system_state() -> None:
    assert "Name:" not in await _output(_READ_TO_AUX % "/proc/self/status")


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex", "confined_runs")
async def test_pictures_come_from_the_job_folder(tmp_path: Path) -> None:
    pixel = zlib.compress(b"\0\0")
    chunks = [(b"IHDR", b"\0\0\0\1\0\0\0\1\x08\0\0\0\0"), (b"IDAT", pixel), (b"IEND", b"")]
    png = b"\x89PNG\r\n\x1a\n" + b"".join(
        len(data).to_bytes(4, "big") + kind + data + zlib.crc32(kind + data).to_bytes(4, "big") for kind, data in chunks
    )
    (tmp_path / "outside.png").write_bytes(png)
    picture = r"\special{pdf:image width 10pt (%s)}"
    for name, found in (("inside.png", True), (str(tmp_path / "outside.png"), False)):
        try:
            pdf = (await run_tex(_document(picture % name), {"inside.png": png}, time_limit=60)).pdf
        except CompilationError:
            pdf = b""
        assert (b"/Image" in pdf) is found, name


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex")
@pytest.mark.parametrize("body", [
    r"\immediate\write18{touch %s}",
    r"\newwrite\f\immediate\openout\f=%s \immediate\write\f{x}",
])
async def test_documents_write_nothing_outside(body: str, tmp_path: Path) -> None:
    target = tmp_path / "written.txt"
    await _output(body % target)
    assert not target.exists()


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex")
async def test_symbols_from_generated_fonts_print() -> None:
    """bbding has no outline font: xdvipdfmx has its bitmaps made in the job folder."""
    assert "/Type3" in await _output(r"\font\b=bbding10 \b AB")


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex")
async def test_a_template_compile_uses_its_format(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "FORMAT_DIR", tmp_path)
    monkeypatch.setattr(texrunner, "_failed_formats", set())
    commands: list[list[str]] = []
    run = texrunner._run

    async def note(cmd: list[str], *args: object) -> tuple[int, bytes]:
        commands.append(cmd)
        return await run(cmd, *args)  # type: ignore[arg-type]

    monkeypatch.setattr(texrunner, "_run", AsyncMock(side_effect=note))
    doc = (texrunner._BACKEND_DIR / "latex-warmup" / "warmup.tex").read_text(encoding="utf-8")
    result = await run_tex(doc, {}, time_limit=120)
    assert result.pdf.startswith(b"%PDF-")
    fmt = next(tmp_path.glob("*.fmt")).stem
    assert any(f"-fmt={fmt}" in cmd for cmd in commands)


# --- Limits of one run -------------------------------------------------------


@pytest.mark.asyncio
async def test_a_tool_over_the_file_limit_gives_a_clear_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "MAX_RUN_FILE_BYTES", 1000)
    (tmp_path / "big.txt").write_bytes(b"x" * 5000)
    command = ["sh", "-c", "exec head -c 5000 big.txt > big"]
    deadline = time.monotonic() + 10
    with pytest.raises(CompilationError, match="writes larger files") as exc:
        await texrunner._run(command, tmp_path, deadline, "xelatex")
    assert (tmp_path / "big").stat().st_size <= 1000
    # The app explains the error by this line (frontend lib/latex/errorHelp.ts).
    assert "\n! The document needs more memory or writes larger files" in (exc.value.log or "")


@pytest.mark.asyncio
async def test_a_growing_job_folder_ends_the_run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "MAX_JOB_BYTES", 10_000)
    monkeypatch.setattr(texrunner, "_SIZE_CHECK_SECONDS", 0.1)
    (tmp_path / "big.txt").write_bytes(b"x" * 5000)
    script = "cat big.txt > a; cat big.txt > b; sleep 30"
    started = time.monotonic()
    with pytest.raises(CompilationError, match="writes larger files"):
        await texrunner._run(["sh", "-c", script], tmp_path, started + 30, "xelatex")
    assert time.monotonic() - started < 10


@pytest.mark.asyncio
async def test_running_out_of_memory_gives_a_clear_error(tmp_path: Path) -> None:
    script = "echo 'fatal: memory exhausted (xmalloc of 8 bytes).' >&2; exit 1"
    deadline = time.monotonic() + 10
    with pytest.raises(CompilationError, match="needs more memory"):
        await texrunner._run(["sh", "-c", script], tmp_path, deadline, "xelatex")


def test_long_logs_are_read_from_the_end(tmp_path: Path) -> None:
    with (tmp_path / "main.log").open("wb") as log:
        log.truncate(300 * 1024**2)
        log.seek(0, os.SEEK_END)
        log.write(b"\n! Undefined control sequence.\nl.3 \\foo\n")
    tracemalloc.start()
    try:
        text = texrunner._read_tex_log(tmp_path, b"")
        error = texrunner._extract_tex_error(tmp_path)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert text.endswith("l.3 \\foo\n")
    assert error == "! Undefined control sequence."
    assert peak < 8 * 1024**2


def test_the_log_carries_the_tools_message_when_tex_names_no_error(tmp_path: Path) -> None:
    (tmp_path / "main.log").write_text("This is XeTeX\n")
    assert "cannot open" in texrunner._read_tex_log(tmp_path, b"xelatex: cannot open x")
    (tmp_path / "main.log").write_text("This is XeTeX\n! Boom.\n")
    assert "cannot open" not in texrunner._read_tex_log(tmp_path, b"xelatex: cannot open x")


def test_an_oversized_pdf_is_not_returned(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "MAX_PDF_BYTES", 10)
    (tmp_path / "main.pdf").write_bytes(b"%PDF-1.7 long")
    with pytest.raises(CompilationError, match="writes larger files"):
        texrunner._collect_result(tmp_path, synctex=False, formatted=False)


@pytest.mark.asyncio
@pytest.mark.usefixtures("tex")
async def test_a_document_that_never_stops_writing_ends_early(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(texrunner, "MAX_RUN_FILE_BYTES", 2 * 1024**2)
    document = _document(r"\loop\immediate\write-1{more}\iftrue\repeat")
    with pytest.raises(CompilationError, match="writes larger files"):
        await run_tex(document, {}, time_limit=60)
