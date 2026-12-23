/** Factor steps shared by sign-in (`routes/unlock`) and password reset (`routes/reset-password`); each page keeps its own flow. A passkey's PRF secret (`unwrap`) can also open the vault. */
import { ApiError } from "#lib/api/client";
import type { AuthStep, FactorConfirmation } from "#lib/api/mfa";
import { loginOptions, verifyLogin, type CeremonyOptions } from "#lib/api/webauthn";
import { timed } from "#lib/auth/unlockTrace";
import { translate } from "#lib/i18n";
import { assertedCredentialId, authenticate, type AssertionResult, type AuthenticateOptions } from "#lib/webauthn/client";
import {
  EnvelopeFactorMissingError,
  openAcceptingChange,
  openWithPasskey,
  openWithRecoveryCode,
  type OpenedVault,
} from "#lib/services/keyEnvelopeService";

export interface PasskeyUnwrap {
  credentialIdB64: string;
  prfOutput: Uint8Array;
}

export interface PasskeyAssertion {
  options: CeremonyOptions;
  assertion: AssertionResult;
  unwrap: PasskeyUnwrap | null;
}

/** The browser ceremony alone; `unwrap` is null when the authenticator returned no PRF secret. `legacy` uses a passkey of the old address (domain move); `options` reuses prefetched ones (challenge TTL 300 s). */
export async function passkeyAssertion(
  opts: { legacy?: boolean; options?: CeremonyOptions } & Omit<AuthenticateOptions, 'transports'> = {},
): Promise<PasskeyAssertion> {
  const { legacy, options: prefetched, ...ceremony } = opts;
  const options = prefetched ?? (await timed('options', () => loginOptions({ legacy })));
  const assertion = await timed('ceremony', () => authenticate(options, ceremony));
  const unwrap: PasskeyUnwrap | null = assertion.prfOutput
    ? { credentialIdB64: assertedCredentialId(assertion), prfOutput: assertion.prfOutput }
    : null;
  return { options, assertion, unwrap };
}

/** A passkey proven again inside a request that asks for it (`FactorConfirmation`). */
export async function passkeyConfirmation(opts: { legacy?: boolean } = {}): Promise<FactorConfirmation> {
  const { options, assertion } = await passkeyAssertion(opts);
  return { factor: 'passkey', handle: options.handle, challenge_b64: options.challenge_b64, credential_json: assertion.credentialJson };
}

/** The server's verdict on an assertion made as a sign-in factor. */
export async function verifyPasskeyAssertion({ options, assertion, unwrap }: PasskeyAssertion): Promise<{ step: AuthStep; unwrap: PasskeyUnwrap | null }> {
  const step = await timed('verify', () =>
    verifyLogin({
      handle: options.handle,
      challenge_b64: options.challenge_b64,
      credential_json: assertion.credentialJson,
    }),
  );
  return { step, unwrap };
}

/** A passkey presented as a sign-in factor: the ceremony plus the server's verdict. */
export async function signInWithPasskey(
  opts: { legacy?: boolean; options?: CeremonyOptions } = {},
): Promise<{ step: AuthStep; unwrap: PasskeyUnwrap | null }> {
  return verifyPasskeyAssertion(await passkeyAssertion(opts));
}

/** Message for a refused authenticator or backup code. */
export function codeFactorError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : "";
  if (code === "ERR_ACCOUNT_LOCKED") return translate("errors.code.ERR_ACCOUNT_LOCKED");
  // Right code, spent window: every sign-in straight after a reset lands here, as the reset took one.
  if (code === "ERR_MFA_CODE_ALREADY_USED") return translate("security.factors.alreadyUsed");
  // A wrong code is retryable, an expired step is not: "invalid" would have the teacher retype into a dead sign-in.
  if (code === "ERR_STEP_EXPIRED") return translate("security.factors.expired");
  return translate("security.factors.invalid");
}

/** The passkey holds no copy it can open: retrying it cannot help, only the recovery code can. */
export class PasskeyKeyMissingError extends Error {}

/** Opens the vault for a password reset with the passkey's copy, else the recovery code (#472). Only a missing or unopenable passkey copy becomes `PasskeyKeyMissingError`; everything else (network, a changed envelope set) rethrows unchanged so the same passkey can be retried. */
export async function openResetVault(
  teacherId: string,
  unwrap: PasskeyUnwrap | null,
  recoveryCode: string,
  confirmChange: () => Promise<boolean>,
): Promise<OpenedVault> {
  try {
    return await openAcceptingChange(
      () =>
        unwrap
          ? openWithPasskey(teacherId, unwrap.credentialIdB64, unwrap.prfOutput)
          : openWithRecoveryCode(teacherId, recoveryCode),
      confirmChange,
    );
  } catch (err) {
    // OperationError: AES-GCM refused the passkey's copy, which is as final as a missing one (matched by name: DOMException realms differ).
    const gcmRefused = err instanceof Error && err.name === "OperationError";
    const noCopy = err instanceof EnvelopeFactorMissingError || gcmRefused;
    if (unwrap && noCopy) throw new PasskeyKeyMissingError();
    throw err;
  }
}
