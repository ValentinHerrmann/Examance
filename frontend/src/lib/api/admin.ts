/** Account administration (admin only): registrations awaiting approval, invitations, per-account feature switches and the always-allowed domains. Every call is `silentError`; the admin page reports failures inline. */

import type { TranslationKey } from '#lib/i18n';
import type { ModuleName } from '#lib/stores/capabilities';
import { api } from './client';
import { readAllPages, type OffsetPage } from './paging';

/** The switches an admin sets per account. Exams and exercises always live on the server and need none. Keys mirror `AccountFeatures` in backend/app/schemas/admin.py; the UI renders them in this order. */
export const ACCOUNT_FEATURES = ['server_results', 'server_latex', 'exercise_sharing', 'result_delivery', 'student_signup', 'agent_access', 'agent_student_data'] as const;
export type AccountFeature = (typeof ACCOUNT_FEATURES)[number];
/** The switches, plus the app modules hidden from the account (issue #219); unknown module names are dropped by the server. */
export type AccountFeatures = Record<AccountFeature, boolean> & { blocked_modules: ModuleName[] };

/** What a new account or domain gets unless the admin changes it; agent access stays off until an admin allows it (issue #361). */
export const DEFAULT_FEATURES: AccountFeatures = { server_results: true, server_latex: true, exercise_sharing: true, result_delivery: true, student_signup: true, agent_access: false, agent_student_data: false, blocked_modules: [] };

/** Short column headers for the switches in the admin tables. */
export const FEATURE_COLUMNS = {
  server_results: 'admin.accounts.columnResults',
  server_latex: 'admin.accounts.columnLatex',
  exercise_sharing: 'admin.accounts.columnSharing',
  result_delivery: 'admin.accounts.columnDelivery',
  student_signup: 'admin.accounts.columnSignup',
  agent_access: 'admin.accounts.columnAgents',
  agent_student_data: 'admin.accounts.columnAgentStudents',
} as const satisfies Record<AccountFeature, TranslationKey>;

export interface AdminUser {
  id: string;
  email: string;
  role: 'teacher' | 'admin';
  created_at: string;
  /** Null while the account waits for approval. */
  approved_at: string | null;
  /** The registrant's note for the approving admin; only present while pending. */
  registration_note: string | null;
  features: AccountFeatures;
  /** False for an invitation nobody has accepted yet and for a blocked password. */
  password_set: boolean;
  /** An admin blocked the password after suspected misuse; the owner sets a new one through the mailed link. */
  password_blocked: boolean;
}

export interface AllowedDomain {
  id: string;
  domain: string;
  features: AccountFeatures;
  created_at: string;
}

/** Every account, newest first. The server answers at most 200 per page. */
export async function listUsers(): Promise<AdminUser[]> {
  const read = (offset: number, limit: number) =>
    api.get<OffsetPage<AdminUser>>(`/admin/users?limit=${limit}&offset=${offset}`, { silentError: true });
  return (await readAllPages(read, 200)).items;
}

/** Invites `email`: the account is created approved and receives a set-password link. */
export async function inviteUser(
  email: string,
  role: 'teacher' | 'admin',
  features: AccountFeatures,
): Promise<{ password_reset_sent: boolean }> {
  return api.post('/admin/users', { email, role, features }, { silentError: true });
}

export async function approveUser(id: string, features: AccountFeatures): Promise<AdminUser> {
  return api.post<AdminUser>(`/admin/users/${id}/approve`, { features }, { silentError: true });
}

/** Deletes a pending registration and tells the registrant. */
export async function rejectUser(id: string): Promise<void> {
  await api.post(`/admin/users/${id}/reject`, {}, { silentError: true });
}

/** Deletes an approved account and everything it owns (its library exercises stay ownerless with `keepExercises`). Not for the admin's own account, nor a pending one. */
export async function deleteUser(id: string, keepExercises: boolean): Promise<void> {
  await api.delete(`/admin/users/${id}${keepExercises ? '?keep_exercises=true' : ''}`, { silentError: true });
}

export async function updateUserFeatures(id: string, features: Partial<AccountFeatures>): Promise<AdminUser> {
  return api.patch<AdminUser>(`/admin/users/${id}/features`, features, { silentError: true });
}

/** Why an admin resets the sign-in factors; `suspected_misuse` also blocks the password. */
export type FactorResetReason = 'device_lost' | 'suspected_misuse';

/** Removes authenticator, backup codes and passkeys and signs the account out everywhere. `password_reset_sent` is null when no link was needed. */
export async function resetFactors(id: string, reason: FactorResetReason): Promise<{ user: AdminUser; password_reset_sent: boolean | null }> {
  return api.post(`/admin/users/${id}/reset-factors`, { reason }, { silentError: true });
}

/** Re-sends the set-password link (for an invitation: the invitation itself). */
export async function resendSetPasswordLink(id: string): Promise<{ password_reset_sent: boolean }> {
  return api.post(`/admin/users/${id}/reset-password`, {}, { silentError: true });
}

export async function listAllowedDomains(): Promise<AllowedDomain[]> {
  return api.get<AllowedDomain[]>('/admin/allowed-domains', { silentError: true });
}

export async function addAllowedDomain(domain: string, features: AccountFeatures): Promise<AllowedDomain> {
  return api.post<AllowedDomain>('/admin/allowed-domains', { domain, features }, { silentError: true });
}

export async function updateAllowedDomain(id: string, features: Partial<AccountFeatures>): Promise<AllowedDomain> {
  return api.patch<AllowedDomain>(`/admin/allowed-domains/${id}`, features, { silentError: true });
}

export async function removeAllowedDomain(id: string): Promise<void> {
  await api.delete(`/admin/allowed-domains/${id}`, { silentError: true });
}
