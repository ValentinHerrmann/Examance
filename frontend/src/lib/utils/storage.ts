/** Safe wrappers around localStorage/sessionStorage: some browsers report `typeof localStorage === 'object'` but throw SecurityError on access (Firefox private mode, Safari ITP). Import from here, never the globals; they never throw. */

function safeGet(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // Storage quota exceeded or access denied — silently ignore. The app degrades gracefully: it just won't remember the setting.
  }
}

function safeRemove(store: Storage, key: string): void {
  try {
    store.removeItem(key);
  } catch {
    // Silently ignore
  }
}

function probeStore(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    // In SSR / Node the global doesn't exist at all.
    const s = name === 'localStorage' ? localStorage : sessionStorage;
    // Probe with a harmless read to detect "defined but forbidden" contexts.
    s.getItem('__probe__');
    return s;
  } catch {
    return null;
  }
}

// Lazily cached after first SUCCESSFUL probe. A null result is never cached so that the probe is retried on every call — this lets test environments (and late-initialising browser APIs) inject storage after module load time.
let _ls: Storage | undefined;
let _ss: Storage | undefined;

function ls(): Storage | null {
  if (_ls === undefined) {
    const found = probeStore('localStorage');
    if (found) _ls = found;
    return found;
  }
  return _ls;
}

function ss(): Storage | null {
  if (_ss === undefined) {
    const found = probeStore('sessionStorage');
    if (found) _ss = found;
    return found;
  }
  return _ss;
}

export const safeLocalStorage = {
  getItem: (key: string): string | null => ls() ? safeGet(ls()!, key) : null,
  setItem: (key: string, value: string): void => { if (ls()) safeSet(ls()!, key, value); },
  removeItem: (key: string): void => { if (ls()) safeRemove(ls()!, key); },
  /** True when localStorage is accessible in this browser context. */
  isAvailable: (): boolean => ls() !== null,
};

/** Removes every localStorage entry whose key starts with *prefix*. */
export function removeLocalByPrefix(prefix: string): void {
  const store = ls();
  if (!store) return;
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) if (key?.startsWith(prefix)) store.removeItem(key);
  } catch {
    // Silently ignore
  }
}

export const safeSessionStorage = {
  getItem: (key: string): string | null => ss() ? safeGet(ss()!, key) : null,
  setItem: (key: string, value: string): void => { if (ss()) safeSet(ss()!, key, value); },
  removeItem: (key: string): void => { if (ss()) safeRemove(ss()!, key); },
  /** True when sessionStorage is accessible in this browser context. */
  isAvailable: (): boolean => ss() !== null,
};
