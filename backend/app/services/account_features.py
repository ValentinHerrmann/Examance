"""Per-account feature switches shared by the admin user and allowed-domain endpoints."""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.allowed_email_domain import AllowedEmailDomain
from app.models.teacher import Teacher
from app.schemas.admin import AccountFeatures, AccountFeaturesUpdate
from app.services import agent_tokens
from app.services.app_modules import clean_blocked


def features_of(row: Teacher | AllowedEmailDomain) -> AccountFeatures:
    return AccountFeatures(
        server_results=row.allow_server_results,
        server_latex=row.allow_server_latex,
        exercise_sharing=row.allow_exercise_sharing,
        result_delivery=row.allow_result_delivery,
        student_signup=row.allow_student_signup,
        agent_access=row.allow_agent_access,
        agent_student_data=row.allow_agent_student_data,
        blocked_modules=clean_blocked(row.blocked_modules or ()),
    )


def apply_features(row: Teacher | AllowedEmailDomain, features: AccountFeatures) -> None:
    row.allow_server_results = features.server_results
    row.allow_server_latex = features.server_latex
    row.allow_exercise_sharing = features.exercise_sharing
    row.allow_result_delivery = features.result_delivery
    row.allow_student_signup = features.student_signup
    row.allow_agent_access = features.agent_access
    row.allow_agent_student_data = features.agent_student_data
    row.blocked_modules = clean_blocked(features.blocked_modules) or None


def patch_features(row: Teacher | AllowedEmailDomain, change: AccountFeaturesUpdate) -> None:
    """Apply the switches *change* names; omitted ones stay."""
    if change.server_results is not None:
        row.allow_server_results = change.server_results
    if change.server_latex is not None:
        row.allow_server_latex = change.server_latex
    if change.exercise_sharing is not None:
        row.allow_exercise_sharing = change.exercise_sharing
    if change.result_delivery is not None:
        row.allow_result_delivery = change.result_delivery
    if change.student_signup is not None:
        row.allow_student_signup = change.student_signup
    if change.agent_access is not None:
        row.allow_agent_access = change.agent_access
    if change.agent_student_data is not None:
        row.allow_agent_student_data = change.agent_student_data
    if change.blocked_modules is not None:
        row.blocked_modules = clean_blocked(change.blocked_modules) or None


async def withdraw_agent_rights(db: AsyncSession, teacher: Teacher) -> None:
    """Agent access off revokes every token at once, student data off drops the key copies (issue #361); same transaction as the switch."""
    if not teacher.allow_agent_access:
        await agent_tokens.revoke(db, teacher.id)
    elif not teacher.allow_agent_student_data:
        await agent_tokens.drop_envelopes(db, teacher.id)
