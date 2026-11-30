// The connector launcher's checks (bridge/launcherCore.ts) and the mid-session update notice (bridge/updates.ts), issue #361.
import { generateKeyPairSync, createPublicKey, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAUNCHER_PROTOCOL, LauncherError, buildId, checkManifest, newestFirst, parseManifest, sha256Hex, signedBytes, type ConnectorManifest } from '../bridge/launcherCore';
import { UpdateWatch, fetchOffered, runningBuild } from '../bridge/updates';
import type { BridgeConfig } from '../bridge/config';

function keyPair() {
  const { privateKey } = generateKeyPairSync('ed25519');
  return { privateKey, x: createPublicKey(privateKey).export({ format: 'jwk' }).x as string };
}

function signed(privateKey: ReturnType<typeof keyPair>['privateKey'], fields: Partial<ConnectorManifest> = {}): ConnectorManifest {
  const base = { version: '1.2.3', file: 'connector.mjs', sha256: sha256Hex(new TextEncoder().encode('code')), min_launcher: 1, ...fields };
  return { ...base, key: '', signature: sign(null, signedBytes(base), privateKey).toString('base64url') };
}

describe('connector manifest', () => {
  const trusted = keyPair();

  it('accepts a manifest signed by a trusted key', () => {
    const m = parseManifest(JSON.parse(JSON.stringify(signed(trusted.privateKey))));
    expect(() => checkManifest(m, [trusted.x])).not.toThrow();
  });

  it('accepts a key kept from before a rotation', () => {
    expect(() => checkManifest(signed(trusted.privateKey), [keyPair().x, trusted.x])).not.toThrow();
  });

  it('refuses a manifest signed by another key', () => {
    expect(() => checkManifest(signed(keyPair().privateKey), [trusted.x])).toThrow(LauncherError);
  });

  it('refuses any field changed after signing', () => {
    const m = signed(trusted.privateKey);
    for (const changed of [{ version: '1.2.4' }, { file: 'other.mjs' }, { sha256: '0'.repeat(64) }, { min_launcher: 0 }]) {
      expect(() => checkManifest({ ...m, ...changed }, [trusted.x])).toThrow(LauncherError);
    }
  });

  it('refuses with no trusted key at all', () => {
    expect(() => checkManifest(signed(trusted.privateKey), [])).toThrow(LauncherError);
  });

  it('asks for a new launcher when the connector needs a newer protocol', () => {
    expect(() => checkManifest(signed(trusted.privateKey, { min_launcher: LAUNCHER_PROTOCOL + 1 }), [trusted.x])).toThrow(/too old/);
  });

  it('rejects paths and versions that could escape the cache folder', () => {
    const ok = signed(trusted.privateKey);
    for (const bad of [{ file: '../x.mjs' }, { file: 'a/b.mjs' }, { file: 'x.js' }, { version: '../1' }, { version: '1/2' }, { sha256: 'xyz' }, { min_launcher: 1.5 }]) {
      expect(() => parseManifest({ ...ok, ...bad })).toThrow(LauncherError);
    }
    expect(() => parseManifest(null)).toThrow(LauncherError);
  });
});

describe('buildId', () => {
  it('is the first 12 hex characters of the signed checksum', () => {
    expect(buildId('0123456789abcdef'.repeat(4))).toBe('0123456789ab');
  });
});

describe('newestFirst', () => {
  it('orders version folders numerically', () => {
    expect(newestFirst(['1.9.0', '1.10.0', '0.8.2', '1.10.0-pr365'])).toEqual(['1.10.0-pr365', '1.10.0', '1.9.0', '0.8.2']);
  });
});

describe('UpdateWatch', () => {
  const config = { version: '1.2.3', frontendUrl: 'https://examance.test' } as BridgeConfig;
  afterEach(() => vi.unstubAllGlobals());

  it('checks at most every ten minutes and then asks for a restart', async () => {
    let now = 0;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ version: '1.3.0', sha256: 'b'.repeat(64) })));
    vi.stubGlobal('fetch', fetchMock);
    const watch = new UpdateWatch(config, () => now, 'a'.repeat(12));
    expect(watch.notice()).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
    now = 10 * 60_000;
    expect(watch.notice()).toBe('');
    await vi.waitFor(() => expect(watch.notice()).toMatch(/connector 1\.3\.0.*restart/));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stays quiet while the instance serves the running version or is offline', async () => {
    let now = 0;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ version: '1.2.3', sha256: 'a'.repeat(64) })));
    vi.stubGlobal('fetch', fetchMock);
    const watch = new UpdateWatch(config, () => now, 'a'.repeat(12));
    now = 10 * 60_000;
    await vi.waitFor(() => {
      watch.notice();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(watch.notice()).toBe('');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    now = 20 * 60_000;
    // Retried inside the wait: a poke while the first check is still settling is skipped by design.
    await vi.waitFor(() => {
      watch.notice();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(watch.notice()).toBe('');
  });

  it('asks for a restart when a preview rebuild keeps the version but changes the build', async () => {
    let now = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '1.2.3', sha256: 'c'.repeat(64) }))));
    const watch = new UpdateWatch(config, () => now, 'a'.repeat(12));
    now = 10 * 60_000;
    await vi.waitFor(() => expect(watch.notice()).toMatch(/build cccccccccccc.*restart/));
  });

  it('ignores a manifest without a valid checksum', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '9.9.9' }))));
    expect(await fetchOffered(config)).toBeNull();
  });
});

describe('runningBuild under an older launcher', () => {
  afterEach(() => {
    globalThis.__EXAMANCE_LAUNCHER__ = undefined;
    vi.unstubAllGlobals();
  });

  it('hashes its own file instead of trusting a handoff without a build (endless "update available")', async () => {
    globalThis.__EXAMANCE_LAUNCHER__ = { protocol: 1, version: '1.2.3' };
    const build = runningBuild();
    expect(build).toMatch(/^[0-9a-f]{12}$/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: '1.2.3', sha256: `${build}${'0'.repeat(52)}` }))));
    const offered = await fetchOffered({ version: '1.2.3', frontendUrl: 'https://examance.test' } as BridgeConfig);
    expect(offered && new UpdateWatch({ version: '1.2.3' } as BridgeConfig, () => 0).differs(offered)).toBe(false);
  });
});
