/** What a deleted account leaves in localStorage besides its workspace: input suggestions, sign-in hints and the fingerprints of its wrapped keys. */
import { clearRecentValues } from '#lib/utils/recentValues';
import { removeLocalByPrefix } from '#lib/utils/storage';
import { FINGERPRINT_PREFIX } from '#lib/services/keyEnvelopeService';
import { forgetPasskeyHints } from './passkeyDevice';

/** *teacherId* unknown: every fingerprint goes; one that is missing is only written again at the next sign-in. */
export function forgetAccountTraces(teacherId?: string | null): void {
  clearRecentValues();
  forgetPasskeyHints();
  removeLocalByPrefix(FINGERPRINT_PREFIX + (teacherId ?? ''));
}
