/** Key-envelope API: wrapped copies of the teacher's data key. The server only sees ciphertext, a public salt and public KDF params; wrapping happens in `lib/crypto/keyEnvelope.ts`, in the browser. */

import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import type { EnvelopeKind, EnvelopeSet, KeyEnvelope } from '#lib/crypto/keyEnvelope';
import { timed } from '#lib/auth/unlockTrace';
import { api } from './client';
import type { FactorConfirmation } from './mfa';

interface KeyEnvelopeDto {
  id: string;
  kind: EnvelopeKind;
  credential_id_b64: string | null;
  kdf: 'argon2id' | 'hkdf';
  kdf_salt_b64: string;
  kdf_params: Record<string, number>;
  wrapped_bundle_b64: string;
  wrap_iv_b64: string;
  key_id_b64: string;
  envelope_version: number;
  invalidated_at: string | null;
  created_at: string;
}

interface KeyEnvelopeListDto {
  key_id_b64: string | null;
  envelopes: KeyEnvelopeDto[];
  fresh_account?: boolean;
}

/** `PUT /keys/envelopes` for another data key than the stored one (409). */
export const ENVELOPE_EXISTS_CODE = 'ERR_KEY_ENVELOPE_EXISTS';

function fromDto(dto: KeyEnvelopeDto): KeyEnvelope {
  return {
    id: dto.id,
    kind: dto.kind,
    credentialIdB64: dto.credential_id_b64,
    kdf: dto.kdf,
    kdfSalt: base64ToUint8Array(dto.kdf_salt_b64),
    kdfParams: dto.kdf_params,
    wrappedBundle: base64ToUint8Array(dto.wrapped_bundle_b64),
    wrapIv: base64ToUint8Array(dto.wrap_iv_b64),
    invalidatedAt: dto.invalidated_at,
  };
}

function toDto(envelope: KeyEnvelope): Record<string, unknown> {
  return {
    kind: envelope.kind,
    credential_id_b64: envelope.credentialIdB64,
    kdf: envelope.kdf,
    kdf_salt_b64: uint8ArrayToBase64(envelope.kdfSalt),
    kdf_params: envelope.kdfParams,
    wrapped_bundle_b64: uint8ArrayToBase64(envelope.wrappedBundle),
    wrap_iv_b64: uint8ArrayToBase64(envelope.wrapIv),
  };
}

/** Fetch the envelope set; null means none exists yet, not an error. `freshAccount` is the server's word that the account holds nothing yet; a server that does not say counts as no. */
export async function fetchKeyState(): Promise<{ set: EnvelopeSet | null; freshAccount: boolean }> {
  const dto = await timed('envelopes', () => api.get<KeyEnvelopeListDto>('/keys/envelopes', { silentError: true }));
  if (!dto.key_id_b64 || dto.envelopes.length === 0) {
    return { set: null, freshAccount: dto.fresh_account === true };
  }
  return {
    set: { keyId: base64ToUint8Array(dto.key_id_b64), envelopes: dto.envelopes.map(fromDto) },
    freshAccount: false,
  };
}

/** The envelope set alone; null means none exists yet. */
export async function fetchEnvelopes(): Promise<EnvelopeSet | null> {
  return (await fetchKeyState()).set;
}

/** Replace the whole envelope set. Wholesale on purpose: a merge could leave the password wrap on a new DEK and the recovery wrap on the old one, unnoticed until recovery is needed. A set for another data key answers 409 (`ENVELOPE_EXISTS_CODE`) unless `replacesKeyId` names the stored one. Replacing the data key or the recovery copy needs `confirmation`, the second factor proven again (403 otherwise). */
export async function saveEnvelopes(
  set: EnvelopeSet,
  { replacesKeyId, confirmation }: { replacesKeyId?: Uint8Array; confirmation?: FactorConfirmation } = {},
): Promise<void> {
  // Silent, like the fetch: callers report an envelope write failure in the dialog the teacher is looking at. The global HTTP modal on top of that is one error reported twice.
  const body = envelopeSetToDto(set);
  if (confirmation) body.confirmation = confirmation;
  if (replacesKeyId) body.replaces_key_id_b64 = uint8ArrayToBase64(replacesKeyId);
  await api.put('/keys/envelopes', body, { silentError: true });
}

/** Wire shape of a whole envelope set. Exported because a password reset sends it inside the reset request: new password and matching key copy are written in one transaction. */
export function envelopeSetToDto(set: EnvelopeSet): Record<string, unknown> {
  return {
    key_id_b64: uint8ArrayToBase64(set.keyId),
    envelope_version: 1,
    envelopes: set.envelopes.map(toDto),
  };
}
