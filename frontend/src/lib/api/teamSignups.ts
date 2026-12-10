/** Team sign-up links (issue #434): the teacher's calls under a sheet use and the students' session-less open and submit. Online-only and `silentError`: the panel and the student page report inline. */

import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import type { Sealed } from '#lib/sharing/signupCrypto';
import { api } from './client';

const quiet = { silentError: true } as const;

const base = (courseId: string, scopeKey: string) => `/courses/${courseId}/sheet-shares/${scopeKey}/signup`;

interface SealedOut {
  iv_b64: string;
  ciphertext_b64: string;
}

const sealedIn = (s: SealedOut): Sealed => ({ iv: base64ToUint8Array(s.iv_b64), ciphertext: base64ToUint8Array(s.ciphertext_b64) });
const sealedOut = (s: Sealed): SealedOut => ({ iv_b64: uint8ArrayToBase64(s.iv), ciphertext_b64: uint8ArrayToBase64(s.ciphertext) });

export interface SignupLinkInfo {
  id: string;
  wrappedKey: Uint8Array;
  header: Sealed;
  minSize: number;
  maxSize: number;
  codesRequired: boolean;
  codesLeft: number;
  createdAt: string;
  expiresAt: string;
  claims: string[];
  submissions: { id: string; sealed: Sealed; createdAt: string }[];
}

interface SignupLinkOut {
  id: string;
  wrapped_key_b64: string;
  header: SealedOut;
  min_size: number;
  max_size: number;
  codes_required: boolean;
  codes_left: number;
  created_at: string;
  expires_at: string;
  claims: string[];
  submissions: { id: string; iv_b64: string; ciphertext_b64: string; created_at: string }[];
}

function mapLink(out: SignupLinkOut): SignupLinkInfo {
  return {
    id: out.id,
    wrappedKey: base64ToUint8Array(out.wrapped_key_b64),
    header: sealedIn(out.header),
    minSize: out.min_size,
    maxSize: out.max_size,
    codesRequired: out.codes_required,
    codesLeft: out.codes_left,
    createdAt: out.created_at,
    expiresAt: out.expires_at,
    claims: out.claims,
    submissions: out.submissions.map((s) => ({ id: s.id, sealed: sealedIn(s), createdAt: s.created_at })),
  };
}

export interface SignupLinkWrite {
  id: string;
  lookupHash: string;
  wrappedKey: Uint8Array;
  header: Sealed;
  minSize: number;
  maxSize: number;
  codesRequired: boolean;
  expiresAt: string;
}

/** Opens the use's link or updates the live one (same id); a new id closes the old link with everything on it. */
export async function putSignupLink(courseId: string, scopeKey: string, link: SignupLinkWrite): Promise<SignupLinkInfo> {
  const body = {
    id: link.id,
    lookup_hash: link.lookupHash,
    wrapped_key_b64: uint8ArrayToBase64(link.wrappedKey),
    header: sealedOut(link.header),
    min_size: link.minSize,
    max_size: link.maxSize,
    codes_required: link.codesRequired,
    expires_at: link.expiresAt,
  };
  return mapLink(await api.put<SignupLinkOut>(base(courseId, scopeKey), body, quiet));
}

export async function getSignupLink(courseId: string, scopeKey: string): Promise<SignupLinkInfo | null> {
  const out = await api.get<SignupLinkOut | null>(base(courseId, scopeKey), quiet);
  return out ? mapLink(out) : null;
}

export async function changeSignupClaims(courseId: string, scopeKey: string, change: { add: string[]; remove: string[] }): Promise<void> {
  await api.post(`${base(courseId, scopeKey)}/claims`, change, quiet);
}

/** Answers how many codes are unspent. */
export async function addSignupCodes(courseId: string, scopeKey: string, codeHashes: string[]): Promise<number> {
  return api.post<number>(`${base(courseId, scopeKey)}/codes`, { code_hashes: codeHashes }, quiet);
}

export async function deleteSignupSubmission(courseId: string, scopeKey: string, submissionId: string): Promise<void> {
  await api.delete(`${base(courseId, scopeKey)}/submissions/${submissionId}`, quiet);
}

export async function closeSignupLink(courseId: string, scopeKey: string): Promise<void> {
  await api.delete(base(courseId, scopeKey), quiet);
}

export interface SignupContent {
  header: Sealed;
  taken: string[];
  minSize: number;
  maxSize: number;
  codesRequired: boolean;
  expiresAt: string;
}

/** Public: 404 `ERR_SIGNUP_NOT_FOUND` for unknown, closed, expired or wrong links alike; 403 `ERR_SIGNUP_CODE` without a valid code where codes are required (nothing is shown before). */
export async function openSignupLink(linkId: string, lookup: Uint8Array, code: string | null = null): Promise<SignupContent> {
  const out = await api.post<{ header: SealedOut; taken: string[]; min_size: number; max_size: number; codes_required: boolean; expires_at: string }>(`/signups/${linkId}/open`, { lookup_b64: uint8ArrayToBase64(lookup), code }, quiet);
  return { header: sealedIn(out.header), taken: out.taken, minSize: out.min_size, maxSize: out.max_size, codesRequired: out.codes_required, expiresAt: out.expires_at };
}

/** Public: 409 `ERR_SIGNUP_TAKEN` when a member is already in a team, 403 `ERR_SIGNUP_CODE` for a wrong or spent code. */
export async function submitSignupTeam(linkId: string, lookup: Uint8Array, submission: { id: string; members: string[]; code: string | null; sealed: Sealed }): Promise<void> {
  await api.post(`/signups/${linkId}/submit`, { lookup_b64: uint8ArrayToBase64(lookup), id: submission.id, members: submission.members, code: submission.code, ...sealedOut(submission.sealed) }, quiet);
}
