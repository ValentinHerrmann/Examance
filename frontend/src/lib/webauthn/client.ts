/** WebAuthn ceremonies in the browser, two jobs: (1) authentication, a passkey being one of three sign-in factors; (2) key recovery, where a PRF-capable authenticator derives a device-bound secret that wraps a copy of the data key. Without PRF the passkey only signs in, and the UI must say so. */

import { base64ToUint8Array, stripBase64Padding, toArrayBuffer, toBase64url } from '#lib/crypto/aesGcm';

/** The PRF input, fixed for the whole app: it must be supplied *before* the ceremony and at sign-in the answering passkey is unknown (`/webauthn/login/options` takes no account identifier on purpose), so no per-credential value is possible. A constant is fine: a PRF salt is a public domain-separation input and the derived secret stays per credential. */
export const APP_PRF_SALT: Uint8Array = new TextEncoder().encode(
  'examance-passkey-prf-v1--------',
);

export function isSupported(): boolean {
  return typeof window !== 'undefined' && 'PublicKeyCredential' in window;
}

interface ServerOptions {
  handle: string;
  challenge_b64: string;
  options_json: string;
}

/** py_webauthn returns JSON with base64url fields but `navigator.credentials` wants ArrayBuffers; this walks the known binary fields. */
export function decodeCreationOptions(json: string): CredentialCreationOptions {
  const parsed = JSON.parse(json);
  const publicKey: PublicKeyCredentialCreationOptions = {
    ...parsed,
    challenge: base64ToUint8Array(parsed.challenge),
    user: { ...parsed.user, id: base64ToUint8Array(parsed.user.id) },
    excludeCredentials: (parsed.excludeCredentials ?? []).map(
      (c: { id: string; type: string; transports?: string[] }) => ({
        ...c,
        id: base64ToUint8Array(c.id),
      }),
    ),
  };
  // Unconditional. Asking at registration is how we learn whether PRF works here at all, and there is deliberately no call shape left that asks for nothing — that shape is what made every sign-in silently keyless.
  (publicKey as PublicKeyCredentialCreationOptions & { extensions?: unknown }).extensions = {
    prf: { eval: { first: toArrayBuffer(APP_PRF_SALT) } },
  };
  return { publicKey };
}

export function decodeRequestOptions(json: string): CredentialRequestOptions {
  const parsed = JSON.parse(json);
  const publicKey: PublicKeyCredentialRequestOptions = {
    ...parsed,
    challenge: base64ToUint8Array(parsed.challenge),
    allowCredentials: (parsed.allowCredentials ?? []).map(
      (c: { id: string; type: string; transports?: string[] }) => ({
        ...c,
        id: base64ToUint8Array(c.id),
      }),
    ),
  };
  (publicKey as PublicKeyCredentialRequestOptions & { extensions?: unknown }).extensions = {
    prf: { eval: { first: toArrayBuffer(APP_PRF_SALT) } },
  };
  return { publicKey };
}

/** Serialize a credential the way py_webauthn's verifiers expect it. */
function encodeAttestation(credential: PublicKeyCredential): string {
  const response = credential.response as AuthenticatorAttestationResponse;
  return JSON.stringify({
    id: credential.id,
    rawId: toBase64url(new Uint8Array(credential.rawId)),
    type: credential.type,
    response: {
      clientDataJSON: toBase64url(new Uint8Array(response.clientDataJSON)),
      attestationObject: toBase64url(new Uint8Array(response.attestationObject)),
    },
  });
}

function encodeAssertion(credential: PublicKeyCredential): string {
  const response = credential.response as AuthenticatorAssertionResponse;
  return JSON.stringify({
    id: credential.id,
    rawId: toBase64url(new Uint8Array(credential.rawId)),
    type: credential.type,
    response: {
      clientDataJSON: toBase64url(new Uint8Array(response.clientDataJSON)),
      authenticatorData: toBase64url(new Uint8Array(response.authenticatorData)),
      signature: toBase64url(new Uint8Array(response.signature)),
      userHandle: response.userHandle
        ? toBase64url(new Uint8Array(response.userHandle))
        : null,
    },
  });
}

interface PrfResults {
  enabled?: boolean;
  results?: { first?: ArrayBuffer };
}

function readPrf(credential: PublicKeyCredential): {
  enabled: boolean;
  output: Uint8Array | null;
} {
  const ext = credential.getClientExtensionResults() as { prf?: PrfResults };
  const prf = ext.prf;
  if (!prf) {
    return { enabled: false, output: null };
  }
  const first = prf.results?.first;
  return {
    // `enabled` is what registration reports; a returned result is what an assertion gives. Either one means the extension works here.
    enabled: prf.enabled === true || first !== undefined,
    output: first ? new Uint8Array(first) : null,
  };
}

export interface RegistrationResult {
  credentialJson: string;
  supportsPrf: boolean;
  /** The PRF secret, where the provider evaluates it at creation (GPM, iCloud Keychain); saves a second prompt. */
  prfOutput: Uint8Array | null;
  /** How to reach the new passkey; pinning a later prompt without them can send Chrome to the "other device" dialog. */
  transports: AuthenticatorTransport[];
}

/** Run a registration ceremony. Throws if the user cancels or it is unsupported. */
export async function register(options: ServerOptions): Promise<RegistrationResult> {
  const credential = (await navigator.credentials.create(
    decodeCreationOptions(options.options_json),
  )) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('The passkey registration was cancelled.');
  }
  const prf = readPrf(credential);
  const response = credential.response as AuthenticatorAttestationResponse;
  let transports: AuthenticatorTransport[] = [];
  try {
    transports = (response.getTransports?.() ?? []) as AuthenticatorTransport[];
  } catch {
    // Older engines lack getTransports(); the prompt then simply is not narrowed.
  }
  return {
    credentialJson: encodeAttestation(credential),
    supportsPrf: prf.enabled,
    prfOutput: prf.output,
    transports,
  };
}

export interface AssertionResult {
  credentialJson: string;
  /** Present only where the authenticator implements PRF. */
  prfOutput: Uint8Array | null;
}

export interface AuthenticateOptions {
  /** Pins the prompt to these passkeys: wrapping needs *that* credential's PRF secret, and an account-wide prompt could yield a secret from the wrong passkey, sealing a wrap that never opens. */
  credentialIdsB64?: string[];
  transports?: AuthenticatorTransport[];
  /** `conditional`: the passkey autofill under the e-mail field; waits until the user picks one or `signal` aborts. */
  mediation?: CredentialMediationRequirement;
  signal?: AbortSignal;
}

/** Run an authentication ceremony, always asking for the PRF secret. */
export async function authenticate(
  options: ServerOptions,
  opts: AuthenticateOptions = {},
): Promise<AssertionResult> {
  const request = decodeRequestOptions(options.options_json);
  if (opts.credentialIdsB64?.length && request.publicKey) {
    request.publicKey.allowCredentials = opts.credentialIdsB64.map((id) => {
      const descriptor: PublicKeyCredentialDescriptor = {
        type: 'public-key',
        id: toArrayBuffer(base64ToUint8Array(stripBase64Padding(id))),
      };
      if (opts.transports?.length) {
        descriptor.transports = opts.transports;
      }
      return descriptor;
    });
  }
  if (opts.mediation) request.mediation = opts.mediation;
  if (opts.signal) request.signal = opts.signal;
  const credential = (await navigator.credentials.get(request)) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('The passkey sign-in was cancelled.');
  }
  return {
    credentialJson: encodeAssertion(credential),
    prfOutput: readPrf(credential).output,
  };
}

/** The base64url id of the passkey that answered. */
export function assertedCredentialId(assertion: AssertionResult): string {
  return (JSON.parse(assertion.credentialJson) as { rawId: string }).rawId;
}

/** The user dismissed the browser's passkey dialog, it was refused without a gesture, or our own abort ended it. */
export function isCeremonyCancelled(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === 'NotAllowedError' || err.name === 'AbortError';
  }
  return err instanceof Error && /cancelled/i.test(err.message);
}

/** Whether the browser offers passkeys in the e-mail field's autofill (conditional mediation). */
export async function supportsPasskeyAutofill(): Promise<boolean> {
  if (!isSupported()) return false;
  const check = (PublicKeyCredential as { isConditionalMediationAvailable?: () => Promise<boolean> })
    .isConditionalMediationAvailable;
  try {
    return typeof check === 'function' && (await check.call(PublicKeyCredential));
  } catch {
    return false;
  }
}

/** Whether this device has a built-in authenticator (phone, Windows Hello, Touch ID), where a passkey is the fastest way in. */
export async function hasPlatformAuthenticator(): Promise<boolean> {
  if (!isSupported()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}
