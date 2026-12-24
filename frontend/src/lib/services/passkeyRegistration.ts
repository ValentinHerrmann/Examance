/** Adding a passkey, from an open session: register it, then wrap the data key under its PRF secret. One flow for the settings card and the domain-move prompt (issue #198). */
import { get } from 'svelte/store';
import { loginOptions, registrationOptions, verifyRegistration, type CeremonyOptions, type PasskeySummary } from '#lib/api/webauthn';
import { addPasskeyWrap, assertCurrentDataKey, assertSessionStillHolds, vaultFromSession, type ConfirmFactor } from '#lib/services/keyEnvelopeService';
import { sessionStore } from '#lib/stores/session';
import { authenticate, register } from '#lib/webauthn/client';

/** The server keeps a registration challenge for 300 s; the rest is left for the prompt. */
const KEEP_OPTIONS_MS = 240_000;

interface ConfirmedOptions {
  options: CeremonyOptions;
  /** The session that confirmed them; a lock ends it. */
  session: Uint8Array | null;
  until: number;
}

/** Confirmed options whose prompt came to nothing, for the next click in the same session. */
let kept: ConfirmedOptions | null = null;

async function confirmedOptions(confirm: ConfirmFactor): Promise<ConfirmedOptions> {
  const session = get(sessionStore).sessionNonce;
  const again = kept;
  kept = null;
  if (again && again.session === session && Date.now() < again.until) return again;
  return confirm(async (confirmation) => {
    const until = Date.now() + KEEP_OPTIONS_MS;
    return { options: await registrationOptions(confirmation), session, until };
  });
}

/** Creates the passkey. When the browser refuses or the teacher closes the prompt, the next click needs no second confirmation. */
async function createConfirmed(confirm: ConfirmFactor) {
  // Another factor is confirmed before the browser creates anything.
  const confirmed = await confirmedOptions(confirm);
  try {
    // Both ceremonies use the app-wide PRF input, which keeps the secret reproducible at sign-in.
    return { options: confirmed.options, result: await register(confirmed.options) };
  } catch (err) {
    if (confirmed.session) kept = confirmed;
    throw err;
  }
}

/** `opensData`: wrapped; `noPrf`: the provider has no PRF; `pending`: registered, but the wrap failed (enable it later); `noVault`: no open session to wrap from (enable it later). */
export type PasskeyWrapOutcome = 'opensData' | 'noPrf' | 'pending' | 'noVault';

export interface AddedPasskey {
  summary: PasskeySummary;
  wrap: PasskeyWrapOutcome;
}

/** Throws when registration itself fails (cancelled, refused by the server, `OtherDataKeyError`, `SessionLockedError`, `ConfirmationCancelledError`); a failed wrap only reports `pending`. */
export async function addPasskey(teacherId: string, nickname: string | null, confirm: ConfirmFactor): Promise<AddedPasskey> {
  const vault = vaultFromSession();
  // Before anything is registered: a passkey added by a tab with another data key could not open the data.
  if (vault) await assertCurrentDataKey(vault);
  const { options, result } = await createConfirmed(confirm);
  // The session may have been locked while the prompt was open.
  if (vault) assertSessionStillHolds(vault);
  const summary = await verifyRegistration({
    handle: options.handle,
    challenge_b64: options.challenge_b64,
    credential_json: result.credentialJson,
    supports_prf: result.supportsPrf,
    nickname,
  });

  if (!vault) return { summary, wrap: 'noVault' };
  try {
    // Providers that evaluate PRF at creation need no second prompt (issue #71); the others get one, pinned to the new credential so no other passkey seals it.
    const prfOutput =
      result.prfOutput ??
      (
        await authenticate(await loginOptions(), {
          credentialIdsB64: [summary.credential_id_b64],
          transports: result.transports,
        })
      ).prfOutput;
    if (!prfOutput) return { summary, wrap: 'noPrf' };
    assertSessionStillHolds(vault);
    await addPasskeyWrap(teacherId, vault, summary.credential_id_b64, prfOutput);
    return { summary, wrap: 'opensData' };
  } catch {
    return { summary, wrap: 'pending' };
  }
}
