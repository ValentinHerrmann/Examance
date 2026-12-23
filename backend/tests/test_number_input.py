"""Points and levels are numbers; a request schema takes neither NaN nor infinity. Negative values stay allowed: older data holds them, and an import or a move must not be turned away."""
from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.criterion_sheets import RubricContent, RubricRow
from app.schemas.exam import ExerciseCreate, ExerciseUpdate
from app.schemas.submission import SubmissionCreate, SubmissionScoreUpdate

from .factors import sign_in, unique_email

ROW = {"id": str(uuid.uuid4()), "kind": "criterion", "title": "x"}


@pytest.mark.parametrize("value", [float("nan"), float("inf"), float("-inf")])
@pytest.mark.parametrize(
    ("schema", "field", "base"),
    [
        (ExerciseCreate, "max_points", {}),
        (ExerciseCreate, "penalty", {}),
        (ExerciseUpdate, "max_points", {}),
        (ExerciseUpdate, "penalty", {}),
        (SubmissionCreate, "total_score", {"pseudonym_hmac": "a" * 64}),
        (SubmissionScoreUpdate, "total_score", {}),
        (RubricRow, "factor", ROW),
        (RubricRow, "weight", ROW),
        (RubricRow, "max_level", ROW),
    ],
)
def test_only_finite_numbers(schema: type[BaseModel], field: str, base: dict[str, Any], value: float) -> None:
    with pytest.raises(ValidationError) as err:
        schema(**base, **{field: value})
    assert [e["loc"] for e in err.value.errors()] == [(field,)]


def test_levels_are_finite_numbers() -> None:
    with pytest.raises(ValidationError) as err:
        RubricContent(mode="points", levels=[0.0, float("nan")], grades=[])
    assert ("levels", 1) in [e["loc"] for e in err.value.errors()]


def test_older_negative_values_still_load() -> None:
    assert ExerciseCreate(penalty=-0.5).penalty == -0.5
    assert SubmissionCreate(pseudonym_hmac="a" * 64, total_score=-1).total_score == -1


@pytest.mark.asyncio
async def test_a_request_with_nan_is_answered_with_422(client: AsyncClient, db: AsyncSession) -> None:
    """Not a 5xx: a queued write would be sent again for ever."""
    await sign_in(client, db, unique_email("nan"))
    body = b'{"name": "x", "latex_body": "y", "max_points": NaN}'
    resp = await client.post("/api/v1/exercises", content=body, headers={"Content-Type": "application/json"})
    assert resp.status_code == 422
