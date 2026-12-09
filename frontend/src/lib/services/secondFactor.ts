/** Factor steps shared by sign-in (`routes/unlock`) and password reset (`routes/reset-password`); each page keeps its own flow. A passkey's PRF secret (`unwrap`) can also open the vault. */
import { ApiError } from "#lib/api/client";
import type { AuthStep } from "#lib/api/mfa";
import { loginOptions, verifyLogin, type CeremonyOptions } from "#lib/api/webauthn";
import { timed } from "#lib/auth/unlockTrace";
import { translate } from "#lib/i18n";
import { assertedCredentialId, authenticate, type AssertionResult, type AuthenticateOptions } from "#lib/webauthn/client";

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
