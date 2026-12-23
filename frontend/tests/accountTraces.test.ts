// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/api/client', () => ({ api: { post: vi.fn(async () => undefined), get: vi.fn() } }));

import { forgetAccountTraces } from '../src/lib/auth/accountTraces';
import { backupReady } from '../src/lib/components/export/BackupFields.svelte';
import { lockSession, registerHygieneListeners } from '../src/lib/db/hygiene';
import { replaceWorkspace } from '../src/lib/db/workspace';
import { sessionStore } from '../src/lib/stores/session';
import { workspaceStatusStore } from '../src/lib/stores/workspaceState';
import { maskEmail } from '../src/lib/utils/maskEmail';
import { getRecentValues, recordValue } from '../src/lib/utils/recentValues';
import { get } from 'svelte/store';
import { hkdfMasterKey } from './helpers/keys';

const keys = () => Object.keys(localStorage).filter((k) => /^bg_(recent|envelope_fp|passkey)/.test(k)).sort((a, b) => a.localeCompare(b));

describe('what stays in the browser after a sign-out or an account deletion', () => {
  beforeEach(() => {
    localStorage.clear();
    recordValue('grade', '10a');
    localStorage.setItem('bg_theme', 'dark');
  });

  it('a sign-out forgets the suggestions, the idle lock keeps them', async () => {
    await lockSession({ signOut: false });
    expect(getRecentValues('grade')).toEqual(['10a']);
    await lockSession();
    expect(keys()).toEqual([]);
    expect(localStorage.getItem('bg_theme')).toBe('dark');
  });

  it('they do not pass to the next workspace', async () => {
    await replaceWorkspace(null);
    expect(keys()).toEqual([]);
  });

  it('a deleted account takes its own traces along, not those of another account', () => {
    for (const key of ['bg_envelope_fp:t1', 'bg_envelope_fp:t2', 'bg_passkey_unlock', 'bg_passkey_nudge_dismissed']) localStorage.setItem(key, '1');
    forgetAccountTraces('t1');
    expect(keys()).toEqual(['bg_envelope_fp:t2']);
    expect(localStorage.getItem('bg_theme')).toBe('dark');
  });
});

it('a tab locked from another tab forgets its workspace state', async () => {
  registerHygieneListeners();
  const key = await crypto.subtle.importKey('raw', new Uint8Array(32), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  workspaceStatusStore.set({ state: 'ok' });
  sessionStore.resetFromBroadcast();
  expect(get(workspaceStatusStore).state).toBe('unchecked');
});

it('shortens an e-mail to what its owner recognises', () => {
  expect(maskEmail('max.muster@schule.de')).toBe('m***@schule.de');
  expect(maskEmail('kaputt')).toBe('***');
});

it('a backup password needs 12 characters', () => {
  expect(backupReady('kurz', 'kurz')).toBe(false);
  expect(backupReady('elf-zeichen', 'elf-zeichen')).toBe(false);
  expect(backupReady('zwölf-Zeiche', 'zwölf-Zeiche')).toBe(true);
  expect(backupReady('zwölf-Zeichen', 'zwölf-zeichen')).toBe(false);
});
