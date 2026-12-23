import { ApiError } from "#lib/api/client";
import { httpErrorStore } from "#lib/stores/httpErrorStore";
import { Argon2UnavailableError } from "#lib/crypto/keyDerivation";
import { EnvelopeChangedError, EnvelopeFactorMissingError, KeyCopiesMissingError, KeyStateUnknownError, OtherDataKeyError, SaveUnclearError, SessionLockedError } from "#lib/services/keyEnvelopeService";
import { translate } from "#lib/i18n";
import type { AuthStep } from "#lib/api/mfa";

/** Wrong email or password: the login calls stay `silentError` (other failures are reported inline), but rejected credentials also get the global 401 pop-up (issue #59 follow-up). */
export function showInvalidCredentialsPopup(err: unknown) {
  if (err instanceof ApiError && err.status === 401 && err.code === "ERR_INVALID_CREDENTIALS") {
    httpErrorStore.showError(401, err.message, err.code);
  }
}

export function passkeyFailureText(err: unknown, legacy: boolean): string {
  // Without related-origin support (e.g. Firefox) the browser refuses the old address's passkey outright.
  if (legacy && err instanceof DOMException && err.name === "SecurityError") return translate("domainMove.legacyUnsupported");
  return vaultFailureMessage(err) ?? ((err instanceof ApiError ? err.message : "") || translate("security.passkey.failed"));
}

/** Message for a failure *after* the server accepted the factor; null when the factor itself failed. Keeps key problems (e.g. Argon2 failing to load) from being reported as a wrong credential. */
export function vaultFailureMessage(err: unknown): string | null {
  if (err instanceof Argon2UnavailableError) {
    return translate("security.vaultUnlock.kdfUnavailable");
  }
  if (err instanceof EnvelopeChangedError) {
    return translate("security.envelope.changedBody");
  }
  if (err instanceof KeyCopiesMissingError) return translate("security.envelope.copiesMissing");
  if (err instanceof KeyStateUnknownError) return translate("security.envelope.tryLater");
  // The factor was right; sign-in is paused for maintenance (issue #130).
  if (err instanceof ApiError && err.code === "ERR_MAINTENANCE_LOGIN_BLOCKED") {
    return translate("errors.code.ERR_MAINTENANCE_LOGIN_BLOCKED");
  }
  return null;
}

/** Why a key copy was not written, when the reason is the key and not the factor; else null. */
export function keyCopyFailureText(err: unknown): string | null {
  if (err instanceof Argon2UnavailableError) return translate("security.vaultUnlock.kdfUnavailable");
  if (err instanceof SessionLockedError) return translate("security.envelope.lockedMeanwhile");
  if (err instanceof SaveUnclearError) return translate("security.envelope.saveUnclear");
  const otherKey = err instanceof OtherDataKeyError || (err instanceof ApiError && err.code === "ERR_KEY_ENVELOPE_EXISTS");
  return otherKey ? translate("security.envelope.otherDataKey") : null;
}

/** Passkey first, and only what this browser can actually present. */
export function chooserFactors(step: AuthStep | null, canUsePasskeys: boolean): AuthStep["available"] {
  return step
    ? [...step.available].filter((f) => f !== "passkey" || canUsePasskeys).sort((a, b) => Number(b === "passkey") - Number(a === "passkey"))
    : [];
}

/** Why the password as a second factor failed, by the server's error code. */
export function passwordFactorFailureText(code: string): string {
  if (code === "ERR_ACCOUNT_LOCKED") return translate("errors.code.ERR_ACCOUNT_LOCKED");
  if (code === "ERR_STEP_EXPIRED") return translate("security.factors.expired");
  return translate("security.factors.wrongPassword");
}

/** Why the password sign-in (first factor through opening the vault) failed. */
export function unlockFailureText(err: unknown): string {
  if (err instanceof ApiError && err.code === "ERR_ACCOUNT_LOCKED") return translate("errors.code.ERR_ACCOUNT_LOCKED");
  if (err instanceof EnvelopeChangedError) return translate("security.envelope.changedBody");
  if (err instanceof KeyCopiesMissingError) return translate("security.envelope.copiesMissing");
  if (err instanceof KeyStateUnknownError) return translate("security.envelope.tryLater");
  if (err instanceof EnvelopeFactorMissingError) return translate("security.envelope.missingPassword");
  // "Failed to fetch" is the browser's opaque network error: the server could not be reached.
  const raw = (err as { message?: string } | null)?.message || "";
  if (raw === "Failed to fetch") return translate("auth.unlock.errors.couldNotReachServer");
  return raw || translate("auth.unlock.errors.unlockFailed");
}
