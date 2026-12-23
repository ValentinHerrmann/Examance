"""LaTeX worker (S1): the backend hands compiles to the worker container and maps its answers."""
from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app import latex_worker
from app.config import settings
from app.models.teacher import Teacher
from app.services import latex
from app.services.capabilities import account_features, capabilities_for
from app.services.texrunner import CompilationError, TexResult


@pytest.fixture
def worker(monkeypatch: pytest.MonkeyPatch) -> None:
    """Route the backend's worker calls into the worker app in-process."""
    real_client = httpx.AsyncClient

    def client(**kwargs: object) -> httpx.AsyncClient:
        return real_client(transport=httpx.ASGITransport(app=latex_worker.app), **kwargs)

    monkeypatch.setattr(settings, "LATEX_WORKER_URL", "http://latex:8001")
    monkeypatch.setattr(latex.httpx, "AsyncClient", client)


@pytest.mark.asyncio
async def test_worker_returns_the_pdf_and_receives_resources(worker: None) -> None:
    run = AsyncMock(return_value=TexResult(pdf=b"%PDF-1.7 worker", aux={"main.aux": b"\\relax"}))
    with patch.object(latex_worker, "run_tex", run):
        result = await latex.compile_latex(
            "Hello", binary_files={"img.png": b"\x89PNG"}, seed_aux={"main.aux": b"\\relax old"}
        )
    assert result.pdf == b"%PDF-1.7 worker"
    assert result.aux == {"main.aux": b"\\relax"}
    main_tex, files, _timeout, seed_aux, synctex = run.call_args.args
    assert "\\documentclass" in main_tex
    assert files == {"img.png": b"\x89PNG"}
    assert seed_aux == {"main.aux": b"\\relax old"}
    assert synctex is False
    assert result.synctex is None


@pytest.mark.asyncio
async def test_worker_returns_synctex_when_asked(worker: None) -> None:
    """Click-to-source (issue #347): the worker passes the gzipped SyncTeX and the format's line shift through."""
    run = AsyncMock(return_value=TexResult(pdf=b"%PDF-1.7", synctex=b"\x1f\x8bsync", synctex_line_shift=4))
    with patch.object(latex_worker, "run_tex", run):
        result = await latex.compile_latex("Hello", synctex=True)
    assert run.call_args.args[4] is True
    assert result.synctex == b"\x1f\x8bsync"
    assert result.synctex_line_shift == 4


@pytest.mark.asyncio
async def test_worker_errors_map_back(worker: None) -> None:
    failing = AsyncMock(side_effect=CompilationError("! Boom", log="full log"))
    with patch.object(latex_worker, "run_tex", failing), pytest.raises(CompilationError) as exc:
        await latex.compile_latex("\\documentclass{article}")
    assert str(exc.value) == "! Boom"
    assert exc.value.log == "full log"

    with patch.object(latex_worker, "run_tex", AsyncMock(side_effect=TimeoutError)), \
            pytest.raises(TimeoutError):
        await latex.compile_latex("\\documentclass{article}")

    with patch.object(latex_worker, "run_tex", AsyncMock(side_effect=OSError)), \
            pytest.raises(OSError):
        await latex.compile_latex("\\documentclass{article}")


@pytest.mark.asyncio
async def test_unreachable_worker_is_unavailable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LATEX_WORKER_URL", "http://127.0.0.1:9")
    with pytest.raises(OSError):
        await latex.compile_latex("\\documentclass{article}")


@pytest.mark.asyncio
async def test_worker_rejects_paths_outside_its_workdir() -> None:
    transport = httpx.ASGITransport(app=latex_worker.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://latex") as client:
        res = await client.post(
            "/compile",
            json={"main_tex": "x", "files": {"../escape.tex": "eA=="}, "timeout": 5},
        )
    assert res.status_code == 422
    assert "Invalid extra file path" in res.json()["detail"]


@pytest.mark.asyncio
async def test_pass_timeout_logs_counts_never_document_names(
    caplog: pytest.LogCaptureFixture,
) -> None:
    from app.services import texrunner

    procs: list[AsyncMock] = []

    async def hanging_exec(*_args: object, stderr: object, **_kwargs: object) -> AsyncMock:
        stderr.write(b"note: downloading secret-student-name.tex\nnote: downloading x.sty\n")  # type: ignore[attr-defined]
        stderr.flush()  # type: ignore[attr-defined]
        proc = AsyncMock()
        proc.returncode = None
        proc.pid = 4711

        async def wait() -> int:
            if proc.returncode is None:
                await asyncio.sleep(10)
            return proc.returncode

        proc.wait = wait
        procs.append(proc)
        return proc

    def killpg(pid: int, _signal: int) -> None:
        assert pid == 4711
        procs[0].returncode = -9

    with patch("asyncio.create_subprocess_exec", side_effect=hanging_exec), \
            patch("os.killpg", side_effect=killpg), \
            caplog.at_level("WARNING"), pytest.raises(TimeoutError):
        await texrunner.run_tex("\\documentclass{article}", {}, time_limit=0.05)

    assert procs[0].returncode == -9  # killed, never orphaned
    assert "timed out" in caplog.text
    assert "secret-student-name" not in caplog.text


@pytest.mark.asyncio
async def test_each_run_logs_its_duration(caplog: pytest.LogCaptureFixture) -> None:
    from app.services import texrunner

    async def quick_exec(*_args: object, **_kwargs: object) -> AsyncMock:
        proc = AsyncMock()
        proc.returncode = 0
        return proc

    original_mkdtemp = tempfile.mkdtemp

    def fake_mkdtemp(**kwargs: object) -> str:
        d = original_mkdtemp(**kwargs)  # type: ignore[call-overload]
        (Path(d) / "main.pdf").write_bytes(b"%PDF-1.4 fake")
        return str(d)

    with patch("asyncio.create_subprocess_exec", side_effect=quick_exec), \
            patch("tempfile.mkdtemp", side_effect=fake_mkdtemp), caplog.at_level("INFO"):
        await texrunner.run_tex("\\documentclass{article} secret-exam-text", {}, time_limit=5)

    durations = [r.getMessage() for r in caplog.records if "took" in r.getMessage()]
    # One summary line per compile, with the passes it took (issue #341).
    assert len(durations) == 1
    assert durations[0].startswith("LaTeX compile took ")
    assert "2 passes" in durations[0]
    assert "secret-exam-text" not in caplog.text


@pytest.mark.asyncio
@pytest.mark.parametrize(("environment", "worker_url", "available"), [
    ("production", "", False),
    ("production", "http://latex:8001", True),
    ("development", "", True),
])
async def test_the_server_compiles_only_through_its_worker_outside_development(
    environment: str, worker_url: str, available: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "ENVIRONMENT", environment)
    monkeypatch.setattr(settings, "LATEX_WORKER_URL", worker_url)
    run = AsyncMock(return_value=TexResult(pdf=b"%PDF-1.7"))
    monkeypatch.setattr(latex, "run_tex", run)
    monkeypatch.setattr(latex, "_run_in_worker", run)
    if available:
        assert (await latex.compile_latex("Hello")).pdf == b"%PDF-1.7"
    else:
        with pytest.raises(OSError, match="LATEX_WORKER_URL"):
            await latex.compile_latex("Hello")
        run.assert_not_called()

    # The app reads the same answer from the capabilities and then compiles in the browser; the admin's switch stays as set.
    account = Teacher(
        role="teacher", allow_server_latex=True, allow_server_results=True, allow_exercise_sharing=True,
        allow_result_delivery=True, allow_student_signup=True, allow_agent_access=False, allow_agent_student_data=False,
        blocked_modules=[],
    )
    assert capabilities_for(account).features["server_latex"] is available
    assert account_features(account)["server_latex"] is True
    assert capabilities_for(account).features["server_latex_installed"] is available
    # An admin gets the fact as well, for the switch in the account list.
    account.role = "admin"
    assert capabilities_for(account).features["server_latex_installed"] is available
