"""Agent tokens for the local MCP bridge (issue #361, docs/dev/agent_bridge.md): `/user/agent-tokens` (cookie session only) and the agent-only `/agent/*`."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.dependencies import DB, AgentSession, CurrentTeacher, require_not_frozen
from app.middleware.rate_limit import limiter
from app.models.agent_token import AgentToken
from app.models.key_envelope import KeyEnvelope
from app.models.teacher import Teacher
from app.routers.latex_packages import account_latex_packages
from app.schemas.agent_tokens import (
    AgentEnvelopeIn,
    AgentEnvelopeOut,
    AgentScopeInfo,
    AgentTokenCreate,
    AgentTokenCreated,
    AgentTokenList,
    AgentTokenOut,
    AgentWhoami,
)
from app.schemas.binary import ARGON2_SALT_BYTES, GCM_IV_BYTES, decode_b64, encode_b64
from app.schemas.key_envelope import KEY_ID_BYTES
from app.services import agent_tokens
from app.services import audit as audit_svc
from app.services.agent_scopes import (
    ALL_SCOPES,
    EXAMS_READ,
    EXERCISES_READ,
    SCOPE_REQUIRES,
    STUDENT_SCOPES,
)
from app.services.capabilities import agent_scope_allowed, require_agent_access
from app.services.key_envelope import AGENT_KIND, MAX_WRAPPED_BUNDLE_BYTES, current_key_id
from app.services.step_up import confirm_factor

router = APIRouter(prefix="/user/agent-tokens", tags=["agents"])
agent_router = APIRouter(prefix="/agent", tags=["agents"])


def _bad_request(detail: str, code: str = "ERR_BAD_REQUEST") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST, detail=detail, headers={"code": code}
    )


def _to_out(token: AgentToken, teacher: Teacher) -> AgentTokenOut:
    return AgentTokenOut(
        id=token.id,
        name=token.name,
        scopes=list(token.scopes),
        effective_scopes=list(agent_tokens.effective_scopes(teacher, token)),
        has_key_envelope=token.has_key_envelope,
        created_at=token.created_at,
        expires_at=token.expires_at,
        last_used_at=token.last_used_at,
        last_bridge_version=token.last_bridge_version,
        bridge_outdated=agent_tokens.bridge_outdated(token.last_bridge_version),
    )


def _checked_scopes(teacher: Teacher, requested: list[str]) -> list[str]:
    """The requested scopes in canonical order, or 400/403 for an unknown or currently unavailable one."""
    unknown = sorted(set(requested) - set(ALL_SCOPES))
    if unknown:
        raise _bad_request(f"Unknown scope: {unknown[0]}.", "ERR_AGENT_SCOPE_UNKNOWN")
    for scope in requested:
        reason = agent_scope_allowed(teacher, scope)
        if reason is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"The scope {scope} is not available for this account.",
                headers={"code": "ERR_AGENT_SCOPE", "X-Agent-Scope-Reason": reason},
            )
    for scope, needed in SCOPE_REQUIRES.items():
        missing = [n for n in needed if n not in requested]
        if scope in requested and missing:
            raise _bad_request(
                f"The scope {scope} needs {', '.join(missing)}.", "ERR_AGENT_SCOPE_REQUIRES"
            )
    return [s for s in ALL_SCOPES if s in requested]


async def _envelope_row(
    db: AsyncSession, teacher: Teacher, token_id: uuid.UUID, body: AgentEnvelopeIn
) -> KeyEnvelope:
    """Validate the browser-built agent wrap; it must wrap the account's current data key."""
    salt = decode_b64(body.kdf_salt_b64, "kdf_salt_b64", expected_len=ARGON2_SALT_BYTES)
    iv = decode_b64(body.wrap_iv_b64, "wrap_iv_b64", expected_len=GCM_IV_BYTES)
    key_id = decode_b64(body.key_id_b64, "key_id_b64", expected_len=KEY_ID_BYTES)
    bundle = decode_b64(body.wrapped_bundle_b64, "wrapped_bundle_b64")
    if not bundle or len(bundle) > MAX_WRAPPED_BUNDLE_BYTES:
        raise _bad_request("Field 'wrapped_bundle_b64' has an implausible length.")
    if key_id != await current_key_id(db, teacher.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The agent key copy does not wrap this account's current data key.",
            headers={"code": "ERR_AGENT_ENVELOPE_STALE"},
        )
    return KeyEnvelope(
        teacher_id=teacher.id,
        kind=AGENT_KIND,
        credential_id=token_id.bytes,
        kdf=body.kdf,
        kdf_salt=salt,
        kdf_params=body.kdf_params,
        wrapped_bundle=bundle,
        wrap_iv=iv,
        key_id=key_id,
        envelope_version=body.envelope_version,
    )


@router.get("")
async def list_agent_tokens(db: DB, teacher: CurrentTeacher) -> AgentTokenList:
    """The account's live agent tokens; expired ones stay listed until retention removes them."""
    rows = (
        await db.execute(
            select(AgentToken)
            .where(AgentToken.teacher_id == teacher.id)
            .order_by(AgentToken.created_at)
        )
    ).scalars().all()
    return AgentTokenList(
        tokens=[_to_out(row, teacher) for row in rows],
        server_version=settings.APP_VERSION,
        min_bridge_version=agent_tokens.min_bridge_version(),
        scopes=[
            AgentScopeInfo(
                scope=scope,
                student_data=scope in STUDENT_SCOPES,
                requires=list(SCOPE_REQUIRES.get(scope, ())),
                unavailable_reason=agent_scope_allowed(teacher, scope),
            )
            for scope in ALL_SCOPES
        ],
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_not_frozen)],
)
@limiter.limit("20/hour")
async def create_agent_token(
    body: AgentTokenCreate,
    request: Request,
    db: DB,
    teacher: Annotated[Teacher, Depends(require_agent_access)],
) -> AgentTokenCreated:
    """Create a token after a fresh factor confirmation; the full token is answered only here. A student scope needs the browser-built `agent` key envelope, stored in the same transaction."""
    scopes = _checked_scopes(teacher, body.scopes)
    wants_student_data = any(s in STUDENT_SCOPES for s in scopes)
    if wants_student_data and body.envelope is None:
        raise _bad_request("Student scopes need the agent key copy.", "ERR_AGENT_ENVELOPE_REQUIRED")
    if not wants_student_data and body.envelope is not None:
        raise _bad_request("Only student scopes take a key copy.", "ERR_AGENT_ENVELOPE_UNEXPECTED")
    held = await db.scalar(
        select(func.count()).select_from(AgentToken).where(AgentToken.teacher_id == teacher.id)
    )
    if (held or 0) >= agent_tokens.MAX_TOKENS_PER_ACCOUNT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This account holds the maximum number of agent tokens. Revoke one first.",
            headers={"code": "ERR_AGENT_TOKEN_LIMIT"},
        )
    token_id, raw, secret_hash = agent_tokens.mint()
    envelope = (
        await _envelope_row(db, teacher, token_id, body.envelope) if body.envelope else None
    )
    # Last check before writing: a refused factor commits its failure count.
    await confirm_factor(db, request, teacher, body.confirmation)

    token = AgentToken(
        id=token_id,
        teacher_id=teacher.id,
        name=body.name.strip() or "Agent",
        secret_hash=secret_hash,
        scopes=scopes,
        has_key_envelope=envelope is not None,
        expires_at=agent_tokens.expires_after(body.lifetime_days),
    )
    db.add(token)
    if envelope is not None:
        db.add(envelope)
    await db.flush()
    await db.refresh(token)
    await audit_svc.log(db, request, teacher, "AGENT_TOKEN_CREATED", token_id)
    return AgentTokenCreated(token=raw, agent_token=_to_out(token, teacher))


# A plain session, not the teaching gate: revoking must also work while maintenance pauses teaching writes.
@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_agent_token(
    token_id: uuid.UUID, request: Request, db: DB, teacher: CurrentTeacher
) -> None:
    """Revoke a token at once: the row and its key copy are deleted."""
    if await agent_tokens.revoke(db, teacher.id, [token_id]) == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agent token not found.",
            headers={"code": "ERR_AGENT_TOKEN_NOT_FOUND"},
        )
    await audit_svc.log(db, request, teacher, "AGENT_TOKEN_REVOKED", token_id)


@agent_router.get("/whoami")
async def whoami(agent: AgentSession) -> AgentWhoami:
    """What the bridge may do: account, scopes after the capability check, storage mode and the versions it must fit."""
    teacher, token = agent.teacher, agent.token
    return AgentWhoami(
        teacher_id=teacher.id,
        email=teacher.email,
        token_id=token.id,
        token_name=token.name,
        scopes=list(token.scopes),
        effective_scopes=list(agent.scopes),
        storage_mode=teacher.storage_mode,
        expires_at=token.expires_at,
        server_version=settings.APP_VERSION,
        min_bridge_version=agent_tokens.min_bridge_version(),
        latex_packages=(
            account_latex_packages(teacher)
            if {EXERCISES_READ, EXAMS_READ} & set(agent.scopes)
            else None
        ),
        retention_min_days=settings.RETENTION_MIN_DAYS,
        retention_max_days=settings.RETENTION_MAX_DAYS,
    )


@agent_router.get("/envelope")
async def agent_envelope(db: DB, agent: AgentSession) -> AgentEnvelopeOut:
    """The token's own `agent` key copy; only while a student scope holds (switch on, "all-server")."""
    if not any(s in STUDENT_SCOPES for s in agent.scopes):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This agent token has no student-data permission in effect.",
            headers={"code": "ERR_AGENT_SCOPE"},
        )
    row = await agent_tokens.envelope_of(db, agent.token)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This agent token holds no key copy.",
            headers={"code": "ERR_AGENT_ENVELOPE_NOT_FOUND"},
        )
    return AgentEnvelopeOut(
        teacher_id=agent.teacher.id,
        kdf=row.kdf,
        kdf_salt_b64=encode_b64(row.kdf_salt),
        kdf_params=row.kdf_params,
        wrapped_bundle_b64=encode_b64(row.wrapped_bundle),
        wrap_iv_b64=encode_b64(row.wrap_iv),
        key_id_b64=encode_b64(row.key_id),
        envelope_version=row.envelope_version,
    )
