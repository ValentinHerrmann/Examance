/** The account's record keys for the student tools, unwrapped from the token's own `agent` key copy (docs/dev/agent_bridge.md, Crypto); memory only, never logged or written. */
import { base64ToUint8Array } from '#lib/crypto/aesGcm';
import { deriveAgentKek, unwrapBundle, type KeyEnvelope } from '#lib/crypto/keyEnvelope';
import { deriveSessionMaterial, type SessionKeyMaterial } from '#lib/crypto/sessionMaterial';
import type { Api } from './api';
import type { BridgeConfig } from './config';

interface AgentEnvelope {
  teacher_id: string;
  kdf: 'hkdf';
  kdf_salt_b64: string;
  kdf_params: Record<string, number>;
  wrapped_bundle_b64: string;
  wrap_iv_b64: string;
  key_id_b64: string;
}

export interface RecordKeys {
  /** Opens sealed records (session key). */
  key: CryptoKey;
  /** Tried after `key`, as the browser does. */
  fallbackKeys: CryptoKey[];
  /** The data key that keys pseudonyms (`pseudonymCore`). */
  master: CryptoKey;
  /** The data-key generation sealed roster and gradebook rows are labelled with. */
  keyId: Uint8Array;
}

export class KeyRing {
  private pending: Promise<RecordKeys> | null = null;

  constructor(
    private readonly api: Api,
    private readonly config: BridgeConfig,
    private readonly email: string,
  ) {}

  /** Unwraps once per process; a failure is retried on the next call. */
  get(): Promise<RecordKeys> {
    this.pending ??= this.open().catch((err: unknown) => {
      this.pending = null;
      throw err;
    });
    return this.pending;
  }

  private async open(): Promise<RecordKeys> {
    if (!this.config.keySecret) throw new Error('This token has no key part, so student data cannot be opened. Create a token with a student permission in Settings → AI agents (MCP) and use the full token it shows.');
    const env = await this.api.get<AgentEnvelope>('/agent/envelope');
    const envelope: KeyEnvelope = {
      kind: 'agent',
      credentialIdB64: null,
      kdf: env.kdf,
      kdfSalt: base64ToUint8Array(env.kdf_salt_b64),
      kdfParams: env.kdf_params,
      wrappedBundle: base64ToUint8Array(env.wrapped_bundle_b64),
      wrapIv: base64ToUint8Array(env.wrap_iv_b64),
    };
    let material: SessionKeyMaterial;
    try {
      const kek = await deriveAgentKek(base64ToUint8Array(this.config.keySecret), envelope.kdfSalt);
      const bundle = await unwrapBundle(kek, envelope, env.teacher_id, base64ToUint8Array(env.key_id_b64));
      material = await deriveSessionMaterial(bundle, this.email);
    } catch {
      throw new Error('The key part of this token does not open the account key. Copy the whole token again from Settings, or create a new one.');
    }
    return {
      key: material.sessionKey,
      fallbackKeys: [material.fallbackSessionKey, material.legacySessionKey].filter((k): k is CryptoKey => k !== null),
      master: material.masterKey,
      keyId: base64ToUint8Array(env.key_id_b64),
    };
  }
}
