/** Envelope lifecycle: how a signed-in browser gets the data key. `openWithPassword` on sign-in (creates the first set), `openWithRecoveryCode` when the password is gone, `rewrapFor*` after reset/change. None re-encrypt anything: the data key is stable, only its wraps are rewritten. */

import type { FactorConfirmation } from '#lib/api/mfa';
import {
  deriveKeyWithFallback,
  getUserSalt,
} from '#lib/crypto/keyDerivation';
import { deriveSessionMaterial, type SessionKeyMaterial } from '#lib/crypto/sessionMaterial';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import {
  ENVELOPE_VERSION,
  KEK_KDF_PARAMS,
  buildBundle,
  canonicalCredentialId,
  deriveAgentKek,
  derivePrfKek,
  deriveSecretKek,
  earlierFingerprints,
  envelopeFingerprint,
  generateDek,
  generateKeyId,
  generateRecoveryCode,
  normalizeRecoveryCode,
  randomBytes,
  unwrapBundle,
  unwrapWithSecret,
  verifyWrap,
  wrapBundle,
  type EnvelopeSet,
  type KeyEnvelope,
  type UnwrappedBundle,
} from '#lib/crypto/keyEnvelope';
import { ApiError } from '#lib/api/client';
import { ENVELOPE_EXISTS_CODE, fetchEnvelopes, fetchKeyState, saveEnvelopes } from '#lib/api/keyEnvelopes';
import { holdsDataOf } from '#lib/db/workspace';
import { opensExistingRecords } from '#lib/services/keyProof';
import { loginOptions } from '#lib/api/webauthn';
import { assertedCredentialId, authenticate } from '#lib/webauthn/client';
import { get } from 'svelte/store';
import { sessionStore } from '#lib/stores/session';
import { bytesEqual } from '#lib/utils/bytes';
import { safeLocalStorage, safeSessionStorage } from '#lib/utils/storage';

export const FINGERPRINT_PREFIX = 'bg_envelope_fp:';

/** Compare credential ids whatever their base64 spelling; a mismatch would look like "this passkey has no wrap". */
export function sameCredential(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return false;
  }
  return canonicalCredentialId(a) === canonicalCredentialId(b);
}
const KEY_ID_STORAGE = 'bg_key_id';

/** Remember which data-key generation this session opened: a non-secret random label so records can say which key sealed them. In sessionStorage, so it dies with the keys. */
export function rememberKeyId(keyId: Uint8Array): void {
  const label = uint8ArrayToBase64(keyId);
  safeSessionStorage.setItem(KEY_ID_STORAGE, label);
  unsavedKeyId = safeSessionStorage.getItem(KEY_ID_STORAGE) === label ? null : label;
}

/** The label when this browser refuses to store it. */
let unsavedKeyId: string | null = null;

/** The current data-key generation, or 16 zero bytes when unknown (matches placeholder identity rows and pre-envelope clients, so it stays a valid "none recorded" marker, not an error). */
export function currentKeyId(): Uint8Array {
  const stored = unsavedKeyId ?? safeSessionStorage.getItem(KEY_ID_STORAGE);
  if (!stored) {
    return new Uint8Array(16);
  }
  try {
    const bytes = base64ToUint8Array(stored);
    return bytes.length === 16 ? bytes : new Uint8Array(16);
  } catch {
    return new Uint8Array(16);
  }
}

/** The envelope set changed without this browser re-wrapping it; `teacherId` names whose pin `acceptChangedEnvelopes` would drop. */
export class EnvelopeChangedError extends Error {
  constructor(public readonly teacherId: string) {
    super('The stored key envelope changed unexpectedly.');
    this.name = 'EnvelopeChangedError';
  }
}

/** No wrap on the server matches the factor that was offered. */
export class EnvelopeFactorMissingError extends Error {
  constructor(kind: string) {
    super(`No usable ${kind} wrap is stored for this account.`);
    this.name = 'EnvelopeFactorMissingError';
  }
}

/** The account holds data, but its key copies are gone and nothing proves another key: nothing was stored, an administrator has to bring the copies back. */
export class KeyCopiesMissingError extends Error {
  constructor() {
    super('The key copies of this account are missing.');
    this.name = 'KeyCopiesMissingError';
  }
}

/** This tab holds another data key than the stored copies: nothing was stored, a new sign-in loads the current key. */
export class OtherDataKeyError extends Error {
  constructor() {
    super('This tab does not hold the current data key.');
    this.name = 'OtherDataKeyError';
  }
}

/** The teacher closed the question for the second factor: nothing was stored. */
export class ConfirmationCancelledError extends Error {
  constructor() {
    super('The second factor was not confirmed.');
    this.name = 'ConfirmationCancelledError';
  }
}

/** Runs `send`; when the server wants the second factor, asks for it and passes it along, again after a refused one; rejects with `ConfirmationCancelledError` when the teacher gives up (`security/FactorConfirmDialog`). */
export type ConfirmKeyChange = (send: (confirmation?: FactorConfirmation) => Promise<void>) => Promise<void>;

/** The answer to a save got lost and the server cannot be asked: the new key copies may be stored or not. */
export class SaveUnclearError extends Error {
  constructor() {
    super('It is not known whether the key copies were stored.');
    this.name = 'SaveUnclearError';
  }
}

/** The session was locked while a prompt was open; no key copy was stored. */
export class SessionLockedError extends Error {
  constructor() {
    super('The session was locked in the meantime.');
    this.name = 'SessionLockedError';
  }
}

/** The server does not say whether the account is new (it is being updated); nothing was stored. */
export class KeyStateUnknownError extends Error {
  constructor() {
    super('The server did not report the state of the key copies.');
    this.name = 'KeyStateUnknownError';
  }
}

export interface OpenedVault extends UnwrappedBundle {
  keyId: Uint8Array;
  /** Set only when a new code was minted and must be shown to the teacher once. */
  newRecoveryCode?: string;
}

function usable(set: EnvelopeSet, kind: KeyEnvelope['kind']): KeyEnvelope | null {
  return (
    set.envelopes.find((e) => e.kind === kind && !e.invalidatedAt) ?? null
  );
}

async function pinFingerprint(teacherId: string, set: EnvelopeSet): Promise<void> {
  safeLocalStorage.setItem(FINGERPRINT_PREFIX + teacherId, await envelopeFingerprint(set));
}

function storedPin(teacherId: string): string | null {
  return safeLocalStorage.getItem(FINGERPRINT_PREFIX + teacherId);
}

/** A pinned set that vanished from the server is a changed set too (issue #289): raise the alarm instead of reporting a missing factor. */
function assertNotVanished(teacherId: string): void {
  if (storedPin(teacherId) !== null) throw new EnvelopeChangedError(teacherId);
}

/** Refuse an envelope set this browser hasn't seen. A server substituting a set whose data key it knows could read everything written afterwards; AAD can't catch that (server picks both sides), a pin can. Returns true when nothing is pinned yet: the caller pins only once the vault opened, so a set that fails to unwrap is never trusted. */
async function assertPinned(teacherId: string, set: EnvelopeSet): Promise<boolean> {
  const stored = storedPin(teacherId);
  if (stored === null) {
    return true;
  }
  if (stored !== (await envelopeFingerprint(set))) {
    if (!(await earlierFingerprints(set)).includes(stored)) throw new EnvelopeChangedError(teacherId);
    await pinFingerprint(teacherId, set);
  }
  return false;
}

/** Accounts whose changed set was confirmed in this tab: they had a key copy before, so a missing set never means a new account. */
const confirmedChanges = new Set<string>();

/** Drop the pin after the teacher explicitly confirmed they changed the key copies on another device; the next successful open pins the new set. Never call without that confirmation: it disarms the substitution alarm. */
export function acceptChangedEnvelopes(teacherId: string): void {
  confirmedChanges.add(teacherId);
  safeLocalStorage.removeItem(FINGERPRINT_PREFIX + teacherId);
}

/** Run an open; on a changed envelope set ask `confirm` (the teacher's explicit "I changed this myself") and, only if accepted, drop the pin and try once more. A refusal rethrows the alarm. */
export async function openAcceptingChange<T>(
  openVault: () => Promise<T>,
  confirm: () => Promise<boolean>,
): Promise<T> {
  try {
    return await openVault();
  } catch (err) {
    if (!(err instanceof EnvelopeChangedError) || !(await confirm())) {
      throw err;
    }
    acceptChangedEnvelopes(err.teacherId);
    return await openVault();
  }
}

/** The stored set, only if its copies hold the vault's data key: a copy of any other key would open nothing that is saved from now on. */
async function fetchSetOf(vault: OpenedVault): Promise<EnvelopeSet | null> {
  const existing = await fetchEnvelopes();
  if (existing !== null && !bytesEqual(existing.keyId, vault.keyId)) throw new OtherDataKeyError();
  return existing;
}

/** @throws OtherDataKeyError when the open session cannot add or renew key copies. */
export async function assertCurrentDataKey(vault: OpenedVault): Promise<void> {
  await fetchSetOf(vault);
}

async function buildSet(
  teacherId: string,
  keyId: Uint8Array,
  bundleSource: UnwrappedBundle,
  password: string | null,
  recoveryCode: string,
  keep: KeyEnvelope[] = [],
): Promise<EnvelopeSet> {
  const bundle = buildBundle(bundleSource.dek, bundleSource.fallback, bundleSource.legacy);
  const envelopes: KeyEnvelope[] = [...keep];
  const salt = randomBytes(16);
  const recoverySalt = randomBytes(16);
  // Independent derivations, each in its own worker: the wait is one Argon2 run, not two.
  const [kek, recoveryKek] = await Promise.all([
    password === null ? null : deriveSecretKek(password, salt, 'password'),
    deriveSecretKek(normalizeRecoveryCode(recoveryCode), recoverySalt, 'recovery'),
  ]);

  if (kek !== null) {
    const wrapped = await wrapBundle(kek, bundle, teacherId, 'password', keyId);
    const envelope: KeyEnvelope = {
      kind: 'password',
      credentialIdB64: null,
      kdf: 'argon2id',
      kdfSalt: salt,
      kdfParams: { ...KEK_KDF_PARAMS },
      ...wrapped,
    };
    // Prove the wrap opens before it becomes the only copy of anything.
    if (!(await verifyWrap(kek, envelope, teacherId, keyId, bundleSource.dek))) {
      throw new Error('The password wrap failed its own round-trip check.');
    }
    envelopes.push(envelope);
  }

  const recoveryWrapped = await wrapBundle(recoveryKek, bundle, teacherId, 'recovery', keyId);
  const recoveryEnvelope: KeyEnvelope = {
    kind: 'recovery',
    credentialIdB64: null,
    kdf: 'argon2id',
    kdfSalt: recoverySalt,
    kdfParams: { ...KEK_KDF_PARAMS },
    ...recoveryWrapped,
  };
  if (!(await verifyWrap(recoveryKek, recoveryEnvelope, teacherId, keyId, bundleSource.dek))) {
    throw new Error('The recovery wrap failed its own round-trip check.');
  }
  envelopes.push(recoveryEnvelope);

  return { keyId, envelopes };
}

/** The data key of the first envelope set. While the account holds data, the key must open existing records, or nothing is stored. */
async function firstDataKey(teacherId: string, email: string, password: string, freshAccount: boolean | null): Promise<UnwrappedBundle> {
  if (freshAccount === null) throw new KeyStateUnknownError();
  if (freshAccount && !confirmedChanges.has(teacherId) && !(await holdsDataOf(teacherId, email))) {
    return { dek: generateDek(), fallback: null, legacy: null };
  }
  const derived = await deriveKeyWithFallback(password, await getUserSalt(email));
  const bundle = { dek: derived.rawMasterKey, fallback: derived.rawFallbackMasterKey, legacy: derived.rawLegacyMasterKey };
  if (!(await opensExistingRecords(bundle, teacherId, email))) throw new KeyCopiesMissingError();
  return bundle;
}

/** Store the account's first envelope set; null when another device stored one first, so this key must be dropped unused. */
async function createFirstSet(teacherId: string, email: string, password: string, freshAccount: boolean | null): Promise<OpenedVault | null> {
  let source: UnwrappedBundle;
  try {
    source = await firstDataKey(teacherId, email, password, freshAccount);
  } catch (err) {
    // Another device may have stored the set since the first look.
    if (err instanceof KeyCopiesMissingError && (await fetchEnvelopes()) !== null) return null;
    throw err;
  }
  const keyId = generateKeyId();
  const recoveryCode = generateRecoveryCode();
  const set = await buildSet(teacherId, keyId, source, password, recoveryCode);
  try {
    await saveEnvelopes(set);
  } catch (err) {
    if (err instanceof ApiError && err.code === ENVELOPE_EXISTS_CODE) return null;
    throw err;
  }
  await pinFingerprint(teacherId, set);
  return { ...source, keyId, newRecoveryCode: recoveryCode };
}

/** Open the vault with the password, creating the envelope set on the account's first password sign-in (`firstDataKey`). */
export async function openWithPassword(
  teacherId: string,
  email: string,
  password: string,
  opts: { allowCreate: boolean },
): Promise<OpenedVault> {
  const { set: existing, freshAccount } = await fetchKeyState();
  if (existing !== null) return openSetWithPassword(teacherId, password, existing);

  // Only the teacher's confirmation of a vanished pinned set may let a new one be created.
  assertNotVanished(teacherId);
  // Only a password the server just accepted may create the set: an unchecked one (vault prompt after a passkey-only sign-in) would lock the data under a typo.
  if (!opts.allowCreate) {
    throw new EnvelopeFactorMissingError('password');
  }
  const created = await createFirstSet(teacherId, email, password, freshAccount);
  if (created !== null) return created;

  const winner = await fetchEnvelopes();
  if (winner === null) {
    throw new EnvelopeFactorMissingError('password');
  }
  return openSetWithPassword(teacherId, password, winner);
}

async function openSetWithPassword(teacherId: string, password: string, existing: EnvelopeSet): Promise<OpenedVault> {
  const firstSeen = await assertPinned(teacherId, existing);

  const envelope = usable(existing, 'password');
  if (envelope === null) {
    // Either the account never had a password wrap, or a server-side password write (admin reset, CLI) invalidated it. Both mean: recover another way.
    throw new EnvelopeFactorMissingError('password');
  }

  const { bundle, usedFallbackKdf } = await unwrapWithSecret(
    password,
    envelope,
    teacherId,
    existing.keyId,
    'password',
  );
  // Before the heal, which re-pins the set it rewrites.
  if (firstSeen) {
    await pinFingerprint(teacherId, existing);
  }
  const vault: OpenedVault = { ...bundle, keyId: existing.keyId };
  await healFallbackWrap(teacherId, vault, password, usedFallbackKdf);
  return vault;
}

/** Rewrite a password wrap that opened only under the superseded KDF (labelled `argon2id`, opens only with the PBKDF2 key). Best effort on the sign-in that noticed: the teacher already has the right key, and a failed repair write must not take that away. A recovery wrap stays as it is: it keeps opening, and replacing it would need the second factor. */
async function healFallbackWrap(
  teacherId: string,
  vault: OpenedVault,
  password: string,
  usedFallbackKdf: boolean,
): Promise<void> {
  if (!usedFallbackKdf) {
    return;
  }
  try {
    const set = await setWithReplacedWrap(teacherId, vault, 'password', password);
    await saveEnvelopes(set);
    await pinFingerprint(teacherId, set);
  } catch (err) {
    console.warn('[Crypto Warning] Could not rewrite the fallback-derived wrap:', err);
  }
}

/** Open the vault with the printable recovery code. */
export async function openWithRecoveryCode(
  teacherId: string,
  recoveryCode: string,
): Promise<OpenedVault> {
  const existing = await fetchEnvelopes();
  if (existing === null) {
    assertNotVanished(teacherId);
    throw new EnvelopeFactorMissingError('recovery');
  }
  const firstSeen = await assertPinned(teacherId, existing);
  const envelope = usable(existing, 'recovery');
  if (envelope === null) {
    throw new EnvelopeFactorMissingError('recovery');
  }
  const { bundle } = await unwrapWithSecret(
    normalizeRecoveryCode(recoveryCode),
    envelope,
    teacherId,
    existing.keyId,
    'recovery',
  );
  if (firstSeen) {
    await pinFingerprint(teacherId, existing);
  }
  return { ...bundle, keyId: existing.keyId };
}

/** `saveEnvelopes` for a set with a new recovery code, shown only once: when the answer is lost, the server is asked whether it holds the set. */
async function saveOrFindStored(set: EnvelopeSet, options: Parameters<typeof saveEnvelopes>[1]): Promise<void> {
  try {
    await saveEnvelopes(set, options);
  } catch (err) {
    // A refusal is an answer; no usable answer (0) and a gateway's 5xx are not.
    if (err instanceof ApiError && err.status > 0 && err.status < 500) throw err;
    const stored = await fetchEnvelopes().catch(() => {
      throw new SaveUnclearError();
    });
    const code = (s: EnvelopeSet | null) => s?.envelopes.find((e) => e.kind === 'recovery')?.wrappedBundle;
    const [mine, theirs] = [code(set), code(stored)];
    if (!mine || !theirs || !bytesEqual(mine, theirs)) throw err;
  }
}

/** Re-wrap the same data key under a new password (change or reset), issuing a fresh recovery code to show once. Passkey wraps are carried through (see `setWithReplacedWrap`): rebuilding from two secrets would delete every other factor's wrap. */
export async function rewrapForNewPassword(
  teacherId: string,
  vault: OpenedVault,
  newPassword: string,
  confirm: ConfirmKeyChange,
): Promise<string> {
  const recoveryCode = generateRecoveryCode();
  const existing = await fetchSetOf(vault);
  const set = await buildSet(
    teacherId,
    vault.keyId,
    { dek: vault.dek, fallback: vault.fallback, legacy: vault.legacy },
    newPassword,
    recoveryCode,
    (existing?.envelopes ?? []).filter((e) => e.kind === 'passkey'),
  );
  await confirm((confirmation) => saveOrFindStored(set, { confirmation }));
  await pinFingerprint(teacherId, set);
  return recoveryCode;
}

/** Abandon the old data key and start over under the current password, for a teacher whose password was reset and whose recovery code is gone. IRREVERSIBLE: `keep` is empty so passkey wraps go too (they hold the *old* key; re-add them), and everything sealed under the old key stays sealed forever. Spell that cost out before calling. */
export async function startFreshVault(
  teacherId: string,
  password: string,
  confirm: ConfirmKeyChange,
): Promise<OpenedVault> {
  const keyId = generateKeyId();
  const dek = generateDek();
  const recoveryCode = generateRecoveryCode();
  const source: UnwrappedBundle = { dek, fallback: null, legacy: null };

  const replaced = await fetchEnvelopes();
  const set = await buildSet(teacherId, keyId, source, password, recoveryCode);
  // An account without key copies replaces nothing, so nothing is asked.
  if (replaced === null) await saveEnvelopes(set);
  else await confirm((confirmation) => saveOrFindStored(set, { replacesKeyId: replaced.keyId, confirmation }));
  await pinFingerprint(teacherId, set);
  return { ...source, keyId, newRecoveryCode: recoveryCode };
}

/** Rebuild exactly one Argon2id wrap, carrying all others through untouched: `saveEnvelopes` replaces the whole set and `buildSet` only emits wraps it has a secret for, so building a set to change one factor silently deletes the others (passkeys stop opening the vault with no signal until tried). */
async function setWithReplacedWrap(
  teacherId: string,
  vault: OpenedVault,
  kind: 'password' | 'recovery',
  secret: string,
): Promise<EnvelopeSet> {
  const existing = await fetchSetOf(vault);
  const keyId = vault.keyId;
  const kept = (existing?.envelopes ?? []).filter((e) => e.kind !== kind);

  const salt = randomBytes(16);
  const kek = await deriveSecretKek(secret, salt, kind);
  const bundle = buildBundle(vault.dek, vault.fallback, vault.legacy);
  const wrapped = await wrapBundle(kek, bundle, teacherId, kind, keyId);

  const envelope: KeyEnvelope = {
    kind,
    credentialIdB64: null,
    kdf: 'argon2id',
    kdfSalt: salt,
    kdfParams: { ...KEK_KDF_PARAMS },
    ...wrapped,
  };
  // Prove the wrap opens before it becomes the only copy of anything.
  if (!(await verifyWrap(kek, envelope, teacherId, keyId, vault.dek))) {
    throw new Error(`The ${kind} wrap failed its own round-trip check.`);
  }

  return { keyId, envelopes: [...kept, envelope] };
}

/** Issue a replacement recovery code from an open vault (codes are single-use and shown once, so a mislaid one must not mean data loss). */
export async function regenerateRecoveryCode(
  teacherId: string,
  vault: OpenedVault,
  confirm: ConfirmKeyChange,
): Promise<string> {
  const recoveryCode = generateRecoveryCode();
  const set = await setWithReplacedWrap(
    teacherId,
    vault,
    'recovery',
    normalizeRecoveryCode(recoveryCode),
  );
  await confirm(async (confirmation) => {
    assertSessionStillHolds(vault);
    await saveOrFindStored(set, { confirmation });
  });
  await pinFingerprint(teacherId, set);
  return recoveryCode;
}

/** Re-wrap the data key for an in-session password change. Returns the set instead of saving it: the server writes password and key copy in one transaction, so it travels in the change-password request (`pinEnvelopeSet` it on success). The recovery wrap is carried through, since it can't be rebuilt without the gone code plaintext. */
export async function rewrapForChangedPassword(
  teacherId: string,
  vault: OpenedVault,
  newPassword: string,
): Promise<EnvelopeSet> {
  return setWithReplacedWrap(teacherId, vault, 'password', newPassword);
}

export { ENVELOPE_VERSION } from '#lib/crypto/keyEnvelope';

/** Turn an opened vault into the keys the session store holds (`deriveSessionMaterial`), remembering its key id. */
export async function materializeSession(vault: OpenedVault, email: string): Promise<SessionKeyMaterial> {
  rememberKeyId(vault.keyId);
  return deriveSessionMaterial(vault, email);
}

/** Build the envelope set for a password reset, without saving it: the reset endpoint writes the new password and this set in one transaction, since two round trips could leave a changed password with a stale key copy (opens nothing at next sign-in). Returns the fresh recovery code to show once. Passkey wraps are carried through, else they would sign in but open nothing. */
export async function buildResetEnvelopeSet(
  teacherId: string,
  vault: OpenedVault,
  newPassword: string,
): Promise<{ set: EnvelopeSet; recoveryCode: string }> {
  const recoveryCode = generateRecoveryCode();
  const existing = await fetchSetOf(vault);
  const set = await buildSet(
    teacherId,
    vault.keyId,
    { dek: vault.dek, fallback: vault.fallback, legacy: vault.legacy },
    newPassword,
    recoveryCode,
    (existing?.envelopes ?? []).filter((e) => e.kind === 'passkey'),
  );
  return { set, recoveryCode };
}

/** Pin an envelope set this browser didn't write itself, e.g. right after a reset (uploaded inside the reset request, so known-good). */
export async function pinEnvelopeSet(teacherId: string, set: EnvelopeSet): Promise<void> {
  await pinFingerprint(teacherId, set);
}

/** Reconstruct the opened vault from the live session, which already holds the data key and decrypt chain, so adding a wrap needs no password. */
export function vaultFromSession(): OpenedVault | null {
  const state = get(sessionStore);
  if (!state.masterKeyRaw) {
    return null;
  }
  // Own copies: a lock zero-fills the session's arrays while a caller may still be waiting.
  return {
    dek: state.masterKeyRaw.slice(),
    fallback: state.fallbackMasterKeyRaw?.slice() ?? null,
    legacy: state.legacyMasterKeyRaw?.slice() ?? null,
    keyId: currentKeyId(),
  };
}

/** Call after every prompt, before storing a copy of `vault`: throws unless the session is still open with the same data key. */
export function assertSessionStillHolds(vault: OpenedVault): void {
  const now = vaultFromSession();
  if (now === null) throw new SessionLockedError();
  if (!bytesEqual(now.keyId, vault.keyId) || !bytesEqual(now.dek, vault.dek)) throw new OtherDataKeyError();
}

/** An agent token's key copy as the API takes it (`AgentEnvelopeIn`). */
export interface AgentEnvelopePayload {
  kdf: 'hkdf';
  kdf_salt_b64: string;
  kdf_params: Record<string, number>;
  wrapped_bundle_b64: string;
  wrap_iv_b64: string;
  key_id_b64: string;
  envelope_version: number;
}

/** Wrap the open session's key bundle for one agent token (issue #361): returns the payload for the create request and the key secret, which only the token string shown once carries. The pin is left alone on purpose: the server never lists agent wraps with the browser's set, and it cannot forge one without the secret. */
export async function buildAgentEnvelope(
  teacherId: string,
  vault: OpenedVault,
): Promise<{ payload: AgentEnvelopePayload; keySecret: Uint8Array }> {
  const keySecret = randomBytes(32);
  const salt = randomBytes(16);
  const kek = await deriveAgentKek(keySecret, salt);
  const bundle = buildBundle(vault.dek, vault.fallback, vault.legacy);
  const wrapped = await wrapBundle(kek, bundle, teacherId, 'agent', vault.keyId);
  const envelope: KeyEnvelope = { kind: 'agent', credentialIdB64: null, kdf: 'hkdf', kdfSalt: salt, kdfParams: {}, ...wrapped };
  if (!(await verifyWrap(kek, envelope, teacherId, vault.keyId, vault.dek))) {
    throw new Error('The agent key copy failed its own round-trip check.');
  }
  return {
    keySecret,
    payload: {
      kdf: 'hkdf',
      kdf_salt_b64: uint8ArrayToBase64(salt),
      kdf_params: {},
      wrapped_bundle_b64: uint8ArrayToBase64(wrapped.wrappedBundle),
      wrap_iv_b64: uint8ArrayToBase64(wrapped.wrapIv),
      key_id_b64: uint8ArrayToBase64(vault.keyId),
      envelope_version: ENVELOPE_VERSION,
    },
  };
}

/** Add a passkey's PRF wrap to the existing set, after registering a PRF-capable passkey in an open session. Password and recovery wraps are carried through as opaque ciphertext (re-deriving them needs secrets we lack); only the new wrap is built. */
export async function addPasskeyWrap(
  teacherId: string,
  vault: OpenedVault,
  credentialIdB64: string,
  prfOutput: Uint8Array,
): Promise<void> {
  const existing = await fetchSetOf(vault);
  if (existing === null) {
    throw new EnvelopeFactorMissingError('recovery');
  }

  const salt = randomBytes(16);
  const kek = await derivePrfKek(prfOutput, salt);
  const bundle = buildBundle(vault.dek, vault.fallback, vault.legacy);
  const wrapped = await wrapBundle(kek, bundle, teacherId, 'passkey', existing.keyId);

  const envelope: KeyEnvelope = {
    kind: 'passkey',
    credentialIdB64,
    kdf: 'hkdf',
    kdfSalt: salt,
    kdfParams: {},
    ...wrapped,
  };
  if (!(await verifyWrap(kek, envelope, teacherId, existing.keyId, vault.dek))) {
    throw new Error('The passkey wrap failed its own round-trip check.');
  }

  const kept = existing.envelopes.filter(
    (e) => !(e.kind === 'passkey' && sameCredential(e.credentialIdB64, credentialIdB64)),
  );
  const set: EnvelopeSet = { keyId: existing.keyId, envelopes: [...kept, envelope] };
  await saveEnvelopes(set);
  await pinFingerprint(teacherId, set);
}

/** Open the vault with a passkey's PRF secret. */
export async function openWithPasskey(
  teacherId: string,
  credentialIdB64: string,
  prfOutput: Uint8Array,
): Promise<OpenedVault> {
  const existing = await fetchEnvelopes();
  if (existing === null) {
    assertNotVanished(teacherId);
    throw new EnvelopeFactorMissingError('passkey');
  }
  const firstSeen = await assertPinned(teacherId, existing);
  const envelope = existing.envelopes.find(
    (e) =>
      e.kind === 'passkey' &&
      sameCredential(e.credentialIdB64, credentialIdB64) &&
      !e.invalidatedAt,
  );
  if (!envelope) {
    throw new EnvelopeFactorMissingError('passkey');
  }
  const kek = await derivePrfKek(prfOutput, envelope.kdfSalt);
  const bundle = await unwrapBundle(kek, envelope, teacherId, existing.keyId);
  if (firstSeen) {
    await pinFingerprint(teacherId, existing);
  }
  return { ...bundle, keyId: existing.keyId };
}

/** The authenticator signed the assertion but returned no PRF secret. */
export class PrfUnavailableError extends Error {
  constructor() {
    super('This passkey does not provide the PRF extension.');
    this.name = 'PrfUnavailableError';
  }
}

/** Credential ids of passkeys that can open the vault now; null when the account has no key envelope at all. The stored wrap is the truth, not the registration-time `supports_prf` flag (a guess some authenticators get wrong, never updated). */
export async function vaultPasskeyIds(): Promise<string[] | null> {
  const existing = await fetchEnvelopes();
  if (existing === null) {
    return null;
  }
  return existing.envelopes
    .filter((e) => e.kind === 'passkey' && !e.invalidatedAt && e.credentialIdB64 !== null)
    .map((e) => e.credentialIdB64 as string);
}

/** `vaultPasskeyIds`, with no envelope read as no passkey. */
export async function passkeyWrapIds(): Promise<string[]> {
  return (await vaultPasskeyIds()) ?? [];
}

/** Let an already-registered passkey open the vault, from an open session. Needs only the passkey (the session holds the data key); the ceremony is pinned to the credential and not sent to the server, only producing its PRF secret. */
export async function enablePasskeyUnlock(
  teacherId: string,
  credentialIdB64: string,
  opts: { legacy?: boolean } = {},
): Promise<void> {
  const vault = vaultFromSession();
  if (vault === null) {
    throw new EnvelopeFactorMissingError('session');
  }
  const assertion = await authenticate(await loginOptions(opts), { credentialIdsB64: [credentialIdB64] });
  const assertedId = assertedCredentialId(assertion);
  if (!sameCredential(assertedId, credentialIdB64)) {
    throw new Error('The browser answered with a different passkey.');
  }
  if (!assertion.prfOutput) {
    throw new PrfUnavailableError();
  }
  assertSessionStillHolds(vault);
  await addPasskeyWrap(teacherId, vault, credentialIdB64, assertion.prfOutput);
}
