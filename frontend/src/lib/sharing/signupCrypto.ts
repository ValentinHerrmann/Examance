/** Team sign-up links (issue #434, docs/dev/team_signup.md): `/teams#<linkId>.<token>`; header and teams sealed under `HKDF(token, linkId, "examance-signup-key:v1")`, bound to link and part by AAD. Link, lookup and wrap reuse `shareCrypto.ts`. */

import { decrypt, encrypt, toArrayBuffer, toBase64url } from '#lib/crypto/aesGcm';
import { sha256Hex } from '#lib/crypto/hex';
import { hkdf, normalizeCode, type ShareLink } from './shareCrypto';

/** The public page students open (a public path: `navigationStore.isPublicPath`). */
export const SIGNUP_PATH = '/teams';

export const signupUrl = (origin: string, link: ShareLink): string => `${origin}${SIGNUP_PATH}#${link.shareId}.${toBase64url(link.token)}`;

const encoder = new TextEncoder();

/** The raw content key of a link; the teacher keeps it wrapped (`wrapShareKey`) next to the token. */
export const signupContentKey = (link: ShareLink): Promise<Uint8Array> => hkdf(link.token, link.shareId, 'examance-signup-key:v1');

const aesKey = (raw: Uint8Array) => crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
const aad = (linkId: string, part: string) => encoder.encode(`signup:v1:${linkId}:${part}`);

export interface Sealed {
  iv: Uint8Array;
  ciphertext: Uint8Array;
}

/** *part* is `header` or a submission id. */
export async function sealSignup(linkId: string, contentKey: Uint8Array, part: string, payload: unknown): Promise<Sealed> {
  return encrypt(await aesKey(contentKey), encoder.encode(JSON.stringify(payload)), undefined, aad(linkId, part));
}

/** The parsed JSON, untrusted: callers pass it through a sanitiser. */
export async function openSignup(linkId: string, contentKey: Uint8Array, part: string, sealed: Sealed): Promise<unknown> {
  const plain = await decrypt(await aesKey(contentKey), sealed.ciphertext, sealed.iv, [], aad(linkId, part));
  return JSON.parse(new TextDecoder().decode(plain));
}

/** What the server stores for a one-time code; mirrors `team_signups.code_hash`. */
export const signupCodeHash = (linkId: string, code: string): Promise<string> => sha256Hex(`${linkId}:${normalizeCode(code)}`);
