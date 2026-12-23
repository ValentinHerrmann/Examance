"""Shared pytest fixtures."""
from __future__ import annotations

import os
import shutil

# Must be set before `app.config` is imported: Settings is built at import time and refuses a placeholder SECRET_KEY outside development. Rate limiting is off so the suite can log in repeatedly.
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
os.environ.setdefault("RATE_LIMIT_STORAGE_URI", "memory://")

import asyncio  # noqa: E402
from collections.abc import AsyncGenerator, Awaitable, Callable  # noqa: E402
from contextlib import AsyncExitStack  # noqa: E402

import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy.ext.asyncio import (  # noqa: E402
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.texrunner import runs_confined  # noqa: E402

# In-memory SQLite for tests (fast, no Docker dependency for unit tests)
TEST_DATABASE_URL = "sqlite+aiosqlite:///:memory:"


def _missing(what: str) -> None:
    """Skip, or fail where the environment promises TeX (REQUIRE_TEX=1: CI inside the built image)."""
    if os.environ.get("REQUIRE_TEX"):
        pytest.fail(f"{what} is missing")
    pytest.skip(f"{what} not available")


@pytest.fixture
def tex() -> None:
    """The test runs the real TeX Live."""
    if not shutil.which("xelatex"):
        _missing("TeX Live xelatex")


@pytest.fixture
def confined_runs() -> None:
    """The test needs a system that can put TeX into its box (services/tex_box.py)."""
    if not runs_confined():
        _missing("Landlock")


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest_asyncio.fixture(scope="session")
async def engine():
    _engine = create_async_engine(TEST_DATABASE_URL, echo=False)
    async with _engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield _engine
    await _engine.dispose()


@pytest_asyncio.fixture
async def db(engine) -> AsyncGenerator[AsyncSession, None]:
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        yield session
        await session.rollback()


@pytest_asyncio.fixture
async def client(engine) -> AsyncGenerator[AsyncClient, None]:
    """HTTP test client with overridden DB dependency."""
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as ac:
        yield ac
    app.dependency_overrides.clear()


ClientFactory = Callable[[int], Awaitable[tuple[AsyncClient, ...]]]


@pytest_asyncio.fixture
async def client_factory(engine) -> AsyncGenerator[ClientFactory, None]:
    """`await make(n)`: n independent clients (own cookie jars) on the test database."""
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncExitStack() as stack:

        async def make(n: int) -> tuple[AsyncClient, ...]:
            return tuple(
                [
                    await stack.enter_async_context(
                        AsyncClient(transport=transport, base_url="https://test")
                    )
                    for _ in range(n)
                ]
            )

        yield make
    app.dependency_overrides.clear()
