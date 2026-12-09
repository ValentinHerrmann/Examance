/** Passkey autofill under the e-mail field (WebAuthn conditional mediation). One AbortController owns the pending `get()`: a modal prompt must abort it first, or the browser refuses the second request. */
import { loginOptions } from '#lib/api/webauthn';
import { passkeyAssertion, type PasskeyAssertion } from '#lib/services/secondFactor';
import { isCeremonyCancelled, supportsPasskeyAutofill } from '#lib/webauthn/client';

/** A little under the server's 300 s challenge TTL: options are refetched before an answer could be refused as stale. */
const OPTIONS_TTL_MS = 290_000;

let owner: AbortController | null = null;

/** Ends a pending autofill request; call before any modal passkey prompt and when the form goes away. */
export function stopPasskeyAutofill(): void {
  owner?.abort();
  owner = null;
}

/** Offers passkeys in the autofill until one is picked (handed to `onAssertion`) or `stopPasskeyAutofill` runs. Errors end it quietly: the passkey button still works. */
export async function startPasskeyAutofill(onAssertion: (result: PasskeyAssertion) => void): Promise<void> {
  stopPasskeyAutofill();
  if (!(await supportsPasskeyAutofill())) return;
  const mine = new AbortController();
  owner = mine;
  while (!mine.signal.aborted) {
    const round = new AbortController();
    const endRound = () => round.abort();
    mine.signal.addEventListener('abort', endRound, { once: true });
    const timer = setTimeout(endRound, OPTIONS_TTL_MS);
    try {
      const options = await loginOptions();
      if (mine.signal.aborted) return;
      const result = await passkeyAssertion({ options, mediation: 'conditional', signal: round.signal });
      if (owner === mine) owner = null;
      onAssertion(result);
      return;
    } catch (err) {
      // Only the TTL round-over restarts; anything else (refused options, a real error) ends the autofill.
      if (mine.signal.aborted || !round.signal.aborted || !isCeremonyCancelled(err)) {
        if (owner === mine) owner = null;
        return;
      }
    } finally {
      clearTimeout(timer);
      mine.signal.removeEventListener('abort', endRound);
    }
  }
}
