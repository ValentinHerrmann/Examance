/** The launcher's pure checks (docs/dev/agent_bridge.md, "Distribution and updates"): manifest parsing, the Ed25519 signature and the cached-copy choice; `node:crypto` only, no I/O. */
import { createHash, createPublicKey, verify } from 'node:crypto';

/** Bumped only when the launcher↔manifest contract changes; a manifest asking for more makes teachers download the launcher once more. */
export const LAUNCHER_PROTOCOL = 1;

export interface ConnectorManifest {
  version: string;
  file: string;
  sha256: string;
  min_launcher: number;
  /** base64url raw Ed25519 public key of the signer (a hint; trust comes only from the baked-in keys). */
  key: string;
  /** base64url Ed25519 signature over `signedBytes(manifest)`. */
  signature: string;
}

export class LauncherError extends Error {}

const VERSION_RE = /^[0-9A-Za-z.+-]{1,64}$/;
const FILE_RE = /^[\w.-]{1,64}\.mjs$/;
const HEX_RE = /^[0-9a-f]{64}$/;
const B64URL_RE = /^[\w-]+$/;

/** The exact bytes the build signs; every field the launcher acts on is in them. */
export function signedBytes(m: Pick<ConnectorManifest, 'version' | 'file' | 'sha256' | 'min_launcher'>): Buffer {
  return Buffer.from(`examance-connector\n${m.version}\n${m.file}\n${m.sha256}\n${m.min_launcher}`, 'utf8');
}

/** A manifest with sane fields, or a LauncherError; never trusts a path or version it would put on disk unchecked. */
export function parseManifest(raw: unknown): ConnectorManifest {
  const m = raw as Partial<ConnectorManifest> | null;
  if (
    !m ||
    typeof m.version !== 'string' ||
    !VERSION_RE.test(m.version) ||
    typeof m.file !== 'string' ||
    !FILE_RE.test(m.file) ||
    typeof m.sha256 !== 'string' ||
    !HEX_RE.test(m.sha256) ||
    typeof m.min_launcher !== 'number' ||
    !Number.isInteger(m.min_launcher) ||
    typeof m.signature !== 'string' ||
    !B64URL_RE.test(m.signature)
  ) {
    throw new LauncherError('The connector manifest of this Examance installation is malformed.');
  }
  return { version: m.version, file: m.file, sha256: m.sha256, min_launcher: m.min_launcher, key: typeof m.key === 'string' ? m.key : '', signature: m.signature };
}

/** True when one of *keys* (base64url raw Ed25519) signed *m*. */
export function signatureValid(m: ConnectorManifest, keys: readonly string[]): boolean {
  const sig = Buffer.from(m.signature, 'base64url');
  const data = signedBytes(m);
  return keys.some((x) => {
    try {
      return verify(null, data, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }), sig);
    } catch {
      return false;
    }
  });
}

/** Throws unless *m* is signed by a baked-in key and this launcher is new enough for it. */
export function checkManifest(m: ConnectorManifest, keys: readonly string[], protocol = LAUNCHER_PROTOCOL): void {
  if (!signatureValid(m, keys)) throw new LauncherError('The connector offered by this Examance installation is not signed with the key this launcher trusts. Download the connector again in Settings → AI agents (MCP); if that does not help, tell your administrator.');
  if (m.min_launcher > protocol) throw new LauncherError('This launcher is too old for the current connector. Download it again in Settings → AI agents (MCP) and replace the old file.');
}

/** The short build id shown to people: the first 12 hex characters of the connector's signed SHA-256 (preview rebuilds keep their version). */
export function buildId(sha256: string): string {
  return sha256.slice(0, 12);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Orders version folder names newest first (numeric where the parts are numbers). */
export function newestFirst(versions: readonly string[]): string[] {
  const parts = (v: string) => v.split(/[.+-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  return [...versions].sort((a, b) => {
    const pa = parts(a);
    const pb = parts(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] ?? -1;
      const y = pb[i] ?? -1;
      if (x === y) continue;
      if (typeof x === 'number' && typeof y === 'number') return y - x;
      return String(y).localeCompare(String(x), 'en');
    }
    return 0;
  });
}
