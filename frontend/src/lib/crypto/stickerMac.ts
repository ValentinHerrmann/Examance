/** The derivation behind `stickerKey.ts` for a given account key, without the session: the connector has the key but no session. */

import { bytesToHex } from './hex';

const encoder = new TextEncoder();
const SALT = encoder.encode('examance-sticker-v1');

/** Per data key; dropped with the key on lock. */
const cache = new WeakMap<CryptoKey, Promise<CryptoKey>>();

function stickerKey(master: CryptoKey): Promise<CryptoKey> {
  let key = cache.get(master);
  if (!key) {
    key = crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: encoder.encode('sticker') },
      master,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign']
    );
    key.catch(() => cache.delete(master));
    cache.set(master, key);
  }
  return key;
}

export async function stickerMac(master: CryptoKey, message: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await stickerKey(master), encoder.encode(message)));
}

export const sheetScopeMessage = (group: string) => `sheet:${group}`;

/** `sheetScopeKey` of `stickerKey.ts` under a given account key. */
export async function sheetScopeKeyOf(master: CryptoKey, group: string): Promise<string> {
  return bytesToHex(await stickerMac(master, sheetScopeMessage(group)));
}
