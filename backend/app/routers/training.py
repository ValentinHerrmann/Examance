"""Training router: opt-in OMR training-data donation (see docs/dev/training_donation.md). Full session only; the account is used for the daily quota and never stored, audited or logged. Quota answers are 429 without ``Retry-After`` (client login lockout), hence no slowapi limit."""
from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select

from app.config import settings
from app.dependencies import DB, TeachingTeacher
from app.middleware.rate_limit import limiter
from app.models.omr_training_sample import OmrTrainingSample
from app.schemas.binary import decode_b64
from app.schemas.training import (
    OMR_CROP_BYTES,
    OMR_CROP_HEIGHT,
    OMR_CROP_WIDTH,
    OmrSampleBatch,
    TrainingStatus,
)
from app.services import ephemeral_store
from app.services.capabilities import ensure_module

router = APIRouter(prefix="/training", tags=["training"])

_QUOTA_PREFIX = "train:q:"


def _quota_exceeded() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Daily training-sample quota reached.",
        headers={"code": "ERR_TRAINING_QUOTA"},
    )


@router.get("/status")
@limiter.limit("60/minute")
async def training_status(request: Request) -> TrainingStatus:  # request: required by slowapi
    """Whether this deployment accepts training-data donations. Public, read-only."""
    return TrainingStatus(
        enabled=settings.TRAINING_DONATION_ENABLED,
        retention_days=settings.TRAINING_SAMPLE_RETENTION_DAYS,
    )


@router.post("/omr-samples", status_code=status.HTTP_204_NO_CONTENT)
async def donate_omr_samples(
    body: OmrSampleBatch,
    teacher: TeachingTeacher,
    db: DB,
) -> Response:
    """Store a batch of teacher-verified checkbox crops, unlinked from the account."""
    if not settings.TRAINING_DONATION_ENABLED:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    ensure_module(teacher, "omr")

    n = len(body.samples)
    now = datetime.now(tz=UTC)

    # Decoded before the reservation, so a malformed batch (422) never spends quota.
    crops = [
        decode_b64(sample.crop_b64, "crop_b64", expected_len=OMR_CROP_BYTES)
        for sample in body.samples
    ]

    # Per account, per UTC day.
    reservation = await ephemeral_store.reserve_daily_quota(
        _QUOTA_PREFIX, teacher.id, settings.TRAINING_SAMPLES_PER_TEACHER_PER_DAY, n, now=now
    )
    if reservation is None:
        raise _quota_exceeded()

    # All accounts together — a backstop that holds even when Redis is down.
    today_total = await db.scalar(
        select(func.count())
        .select_from(OmrTrainingSample)
        .where(OmrTrainingSample.created_on == now.date())
    )
    if (today_total or 0) + n > settings.TRAINING_SAMPLES_PER_DAY_MAX:
        await reservation.release()
        raise _quota_exceeded()

    # A known token means the teacher changed the verified label: replace the row.
    tokens = [s.sample_token for s in body.samples if s.sample_token is not None]
    if tokens:
        await db.execute(
            delete(OmrTrainingSample).where(OmrTrainingSample.sample_token.in_(tokens))
        )

    db.add_all(
        OmrTrainingSample(
            sample_token=sample.sample_token,
            schema_version=sample.schema_version,
            algorithm_version=sample.algorithm_version,
            label_selected=sample.label_selected,
            crop_width=OMR_CROP_WIDTH,
            crop_height=OMR_CROP_HEIGHT,
            crop=crop,
            meta={
                "detected_state": sample.detected_state,
                "provisional": sample.provisional,
                "alt_state": sample.alt_state,
                "reasons": list(sample.reasons),
                "has_redo_zone": sample.has_redo_zone,
                "features": sample.features.model_dump(),
            },
        )
        for sample, crop in zip(body.samples, crops, strict=True)
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
