"""Background compile jobs: the browser polls short requests, so no compile meets the proxy's timeout."""
from __future__ import annotations

import asyncio
import time
from unittest.mock import patch

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import compile_jobs
from app.services.latex import CompilationError
from app.services.texrunner import TexResult

from .factors import poll_compile_job, sign_in

DOC = {"latex": "\\documentclass{article}"}


@pytest.mark.asyncio
async def test_job_runs_with_the_full_budget_and_hands_out_the_pdf_once(
    client: AsyncClient, db: AsyncSession
) -> None:
    await sign_in(client, db, "jobs-pdf@example.com")
    gate = asyncio.Event()
    seen: list[bool] = []

    async def fake_compile(latex, preview=True, binary_files=None, logo=None, seed_aux=None, synctex=False):  # type: ignore[no-untyped-def]
        seen.append(preview)
        await gate.wait()
        return TexResult(pdf=b"%PDF-1.4 job")

    with patch("app.routers.compile.compile_latex", side_effect=fake_compile):
        start = await client.post("/api/v1/compile/latex/jobs", json=DOC)
        assert start.status_code == 202
        job_id = start.json()["job_id"]
        pending = await client.get(f"/api/v1/compile/latex/jobs/{job_id}")
        assert pending.status_code == 202
        assert pending.json() == {"status": "pending"}
        gate.set()
        done = await poll_compile_job(client, job_id)

    assert done.status_code == 200
    assert done.content == b"%PDF-1.4 job"
    assert seen == [False]  # final budget, not the 30 s preview one
    gone = await client.get(f"/api/v1/compile/latex/jobs/{job_id}")
    assert gone.status_code == 404
    assert gone.headers["code"] == "ERR_COMPILE_JOB_UNKNOWN"


@pytest.mark.asyncio
async def test_job_errors_keep_their_shape(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "jobs-errors@example.com")
    cases = [
        (CompilationError("! Boom", log="full log"), 422, "ERR_COMPILE_FAILED"),
        (TimeoutError(), 504, "ERR_COMPILE_TIMEOUT"),
        (OSError("worker down"), 503, "ERR_COMPILE_UNAVAILABLE"),
    ]
    for error, status_code, code in cases:
        with patch("app.routers.compile.compile_latex", side_effect=error):
            job_id = (await client.post("/api/v1/compile/latex/jobs", json=DOC)).json()["job_id"]
            res = await poll_compile_job(client, job_id)
        assert res.status_code == status_code
        assert res.headers["code"] == code
    with patch("app.routers.compile.compile_latex", side_effect=cases[0][0]):
        job_id = (await client.post("/api/v1/compile/latex/jobs", json=DOC)).json()["job_id"]
        body = (await poll_compile_job(client, job_id)).json()
    assert body["detail"] == "! Boom"
    assert body["log"] == "full log"


@pytest.mark.asyncio
async def test_jobs_are_private_and_capped(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "jobs-owner@example.com")
    gate = asyncio.Event()

    async def slow(latex, preview=True, binary_files=None, logo=None, seed_aux=None, synctex=False):  # type: ignore[no-untyped-def]
        await gate.wait()
        return TexResult(pdf=b"%PDF")

    with patch("app.routers.compile.compile_latex", side_effect=slow):
        ids = [
            (await client.post("/api/v1/compile/latex/jobs", json=DOC)).json()["job_id"]
            for _ in range(compile_jobs.MAX_PER_TEACHER)
        ]
        # A refused job never loads its resources from the database.
        with patch("app.routers.compile._load_inputs") as load:
            busy = await client.post("/api/v1/compile/latex/jobs", json=DOC)
        load.assert_not_called()
        assert busy.status_code == 429
        assert busy.headers["code"] == "ERR_COMPILE_BUSY"

        client.cookies.clear()
        await sign_in(client, db, "jobs-intruder@example.com")
        foreign = await client.get(f"/api/v1/compile/latex/jobs/{ids[0]}")
        assert foreign.status_code == 404
        gate.set()
        await asyncio.sleep(0)


@pytest.mark.asyncio
async def test_unfetched_results_expire(client: AsyncClient, db: AsyncSession) -> None:
    await sign_in(client, db, "jobs-expiry@example.com")

    def quick(latex, preview=True, binary_files=None, logo=None, seed_aux=None, synctex=False):  # type: ignore[no-untyped-def]
        return TexResult(pdf=b"%PDF")

    with patch("app.routers.compile.compile_latex", side_effect=quick):
        job_id = (await client.post("/api/v1/compile/latex/jobs", json=DOC)).json()["job_id"]
        await asyncio.sleep(0.01)
    later = time.monotonic() + compile_jobs.RESULT_TTL_SECONDS + 1
    with patch.object(compile_jobs.time, "monotonic", return_value=later):
        compile_jobs._sweep()  # marks the job finished "now"
    with patch.object(compile_jobs.time, "monotonic", return_value=later + compile_jobs.RESULT_TTL_SECONDS + 1):
        res = await client.get(f"/api/v1/compile/latex/jobs/{job_id}")
    assert res.status_code == 404
