/** Per-device sign-in hints (docs/dev/fast_reopen.md). No account data: the e-mail never goes to storage (`bg_user_email` stays banned). */
import { safeLocalStorage, safeSessionStorage } from '#lib/utils/storage';

/** Set once a PRF passkey opened the vault here; `/unlock` then asks for the passkey by itself. */
const PASSKEY_UNLOCK_KEY = 'bg_passkey_unlock';
/** "Not now" on the passkey nudge, for this device. */
const NUDGE_DISMISSED_KEY = 'bg_passkey_nudge_dismissed';
/** How this tab's session was opened; only `password` and `recovery` show the nudge. */
const OPENED_BY_KEY = 'bg_opened_by';

export type OpenedBy = 'password' | 'recovery' | 'passkey';

export function passkeyUnlocksHere(): boolean {
  return safeLocalStorage.getItem(PASSKEY_UNLOCK_KEY) === '1';
}

/** Set after a passkey opened the vault. */
export function rememberPasskeyUnlock(): void {
  safeLocalStorage.setItem(PASSKEY_UNLOCK_KEY, '1');
}

/** A passkey signed in here but could not open the vault: stop asking for it by itself. */
export function forgetPasskeyUnlock(): void {
  safeLocalStorage.removeItem(PASSKEY_UNLOCK_KEY);
}

/** The account this device's hints belong to is gone. */
export function forgetPasskeyHints(): void {
  forgetPasskeyUnlock();
  safeLocalStorage.removeItem(NUDGE_DISMISSED_KEY);
}

export function noteOpenedBy(how: OpenedBy): void {
  safeSessionStorage.setItem(OPENED_BY_KEY, how);
  if (how === 'passkey') rememberPasskeyUnlock();
}

export function openedBy(): OpenedBy | null {
  const value = safeSessionStorage.getItem(OPENED_BY_KEY);
  return value === 'password' || value === 'recovery' || value === 'passkey' ? value : null;
}

export function passkeyNudgeDismissed(): boolean {
  return safeLocalStorage.getItem(NUDGE_DISMISSED_KEY) === '1';
}

export function dismissPasskeyNudge(): void {
  safeLocalStorage.setItem(NUDGE_DISMISSED_KEY, '1');
}
