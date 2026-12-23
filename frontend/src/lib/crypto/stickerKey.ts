/** Sticker ids, personal keys and criterion-sheet share pseudonyms (issues #207, #427, docs/dev/result_sharing.md): `K_sticker = HKDF-SHA-256(data key, "examance-sticker-v1")`; all are HMACs under it, so the teacher can reprint them any time and nothing is stored. */

import { get } from 'svelte/store';
import { sessionStore } from '#lib/stores/session';
import { MissingSessionKeyError } from '#lib/db/decryptGuard';
import { codeFromBytes } from '#lib/utils/randomCode';
import { bytesToHex } from './hex';
import { sheetScopeMessage, stickerMac } from './stickerMac';

async function mac(message: string): Promise<Uint8Array> {
  const master = get(sessionStore).masterKey;
  if (!master) throw new MissingSessionKeyError('sticker');
  return stickerMac(master, message);
}

/** The 8-character personal key printed next to a sticker; *raw* is the sticker's QR text, exactly as the scan stores it (`pseudonymRaw`). */
export async function personalKey(raw: string): Promise<string> {
  return codeFromBytes(await mac(`key:${raw.trim()}`), 8);
}

/** The pseudonym a criterion-sheet use's result links are stored under (issue #427): the server cannot tell which grade items it covers. */
export async function sheetScopeKey(group: string): Promise<string> {
  return bytesToHex(await mac(sheetScopeMessage(group)));
}

/** A roster student's pseudonym for criterion-sheet result links: the server cannot link it to the roster row. */
export async function rosterShareKey(studentId: string): Promise<string> {
  return bytesToHex(await mac(`roster:${studentId}`));
}

/** A roster student's handle on one team sign-up link (issue #434): opaque to the server and different per link. */
export async function signupHandle(linkId: string, studentId: string): Promise<string> {
  return bytesToHex(await mac(`signup:${linkId}:${studentId}`));
}
