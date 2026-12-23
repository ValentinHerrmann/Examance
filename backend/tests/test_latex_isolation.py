"""What a TeX run inherits: an environment without secrets and our texmf.cnf (its files: test_tex_box.py)."""
from __future__ import annotations

from pathlib import Path

import pytest

from app.services import texrunner


def test_the_compiler_environment_holds_no_secrets(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("SECRET_KEY", "x" * 64)
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://u:pw@db/app")
    monkeypatch.setenv("SMTP_PASSWORD", "mail-secret")
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy:3128")
    monkeypatch.setenv("PATH", "/usr/local/bin:/usr/bin:/bin")

    env = texrunner._child_env(tmp_path)

    assert env["PATH"] == "/usr/local/bin:/usr/bin:/bin"
    # Our locked-down texmf.cnf comes first; the distribution's defaults follow (trailing colon).
    assert env["TEXMFCNF"] == f"{texrunner.CONFIG_DIR}:"
    assert env["TEXFORMATS"] == f"{texrunner.FORMAT_DIR}:"
    assert set(env) <= set(texrunner._CHILD_ENV_KEYS) | {"TEXMFCNF", "TEXFORMATS", "HOME", "TMPDIR"}
    # Home and temporary files stay in the job folder.
    assert Path(env["HOME"]).parent == Path(env["TMPDIR"]).parent == tmp_path
    # TeX Live needs no network: no proxy, and no secret of any kind.
    assert not {"SECRET_KEY", "DATABASE_URL", "SMTP_PASSWORD", "HTTPS_PROXY"} & set(env)


def test_the_texmf_cnf_locks_documents_in() -> None:
    cnf = (texrunner.CONFIG_DIR / "texmf.cnf").read_text(encoding="utf-8")
    for setting in ("shell_escape = f", "openout_any = p"):
        assert setting in cnf


@pytest.mark.asyncio
async def test_cancelled_compile_waits_for_workdir_preparation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression (#500): cleanup raced the still-running prepare thread and could leave a half-filled work dir."""
    import asyncio
    import time

    made: list[Path] = []
    finished: list[bool] = []
    started = asyncio.Event()
    loop = asyncio.get_running_loop()

    def slow_prepare(tmpdir: Path, files: dict[str, bytes], seed: dict[str, bytes]) -> None:
        made.append(tmpdir)
        loop.call_soon_threadsafe(started.set)
        time.sleep(0.3)
        (tmpdir / "late.txt").write_text("x")
        finished.append(True)

    monkeypatch.setattr(texrunner, "_prepare_workdir", slow_prepare)
    task = asyncio.create_task(texrunner.run_tex("x", {}, 5))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert finished == [True]
    assert not made[0].exists()
