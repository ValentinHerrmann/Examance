/** Agent tokens for the local MCP bridge (issue #361, docs/dev/agent_bridge.md): list, create and revoke with the browser session; the bridge itself never uses this client. */

import type { AgentEnvelopePayload } from '#lib/services/keyEnvelopeService';
import { api } from './client';

export type AgentScope =
  | 'exercises:read'
  | 'exercises:write'
  | 'exams:read'
  | 'exams:write'
  | 'rubrics:read'
  | 'rubrics:write'
  | 'library:shared'
  | 'compile:server'
  | 'results:read'
  | 'students:read'
  | 'scans:read'
  | 'scores:write'
  | 'annotations:write'
  | 'gradebook:read'
  | 'gradebook:write'
  | 'grades:suggest'
  | 'seating:read'
  | 'seating:write'
  | 'participation:read';

/** Why a scope is unavailable right now, as `agent_scope_allowed` names it (`backend/app/services/capabilities.py`). */
export type AgentScopeReason = 'agent_access' | 'exercise_sharing' | 'server_latex' | 'agent_student_data' | 'storage_mode' | 'unknown_scope';

export interface AgentScopeInfo {
  scope: AgentScope;
  student_data: boolean;
  /** Scopes this one needs (ticked along in the dialog). */
  requires: AgentScope[];
  unavailable_reason: AgentScopeReason | null;
}

export interface AgentToken {
  id: string;
  name: string;
  scopes: AgentScope[];
  effective_scopes: AgentScope[];
  has_key_envelope: boolean;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  last_bridge_version: string | null;
  bridge_outdated: boolean;
}

export interface AgentTokenList {
  tokens: AgentToken[];
  server_version: string;
  min_bridge_version: string;
  scopes: AgentScopeInfo[];
}

/** One factor proven again inside the create request (`FactorConfirmation`). */
export type FactorConfirmation =
  | { factor: 'password'; password: string }
  | { factor: 'totp'; code: string }
  | { factor: 'passkey'; handle: string; challenge_b64: string; credential_json: string };

export type AgentLifetimeDays = 1 | 7 | 30 | 90;

export interface AgentTokenCreate {
  name: string;
  lifetime_days: AgentLifetimeDays;
  scopes: AgentScope[];
  envelope?: AgentEnvelopePayload;
  confirmation: FactorConfirmation;
}

export const listAgentTokens = () => api.get<AgentTokenList>('/user/agent-tokens');

/** The answer's `token` is the server part only; the dialog appends `.<keySecret>` for student scopes and shows it once. Errors are shown in the dialog, not the global modal. */
export const createAgentToken = (body: AgentTokenCreate) =>
  api.post<{ token: string; agent_token: AgentToken }>('/user/agent-tokens', body, { silentError: true });

export const revokeAgentToken = (id: string) => api.delete<void>(`/user/agent-tokens/${encodeURIComponent(id)}`);
