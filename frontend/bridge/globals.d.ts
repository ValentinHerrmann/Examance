/** Stamped by scripts/build-bridge.mjs. */
declare const __BRIDGE_VERSION__: string;
/** The committed `static/core/latex-engine/SHA256SUMS`, embedded so engine downloads are checked against this build, not against a file from the same server. */
declare const __ENGINE_SUMS__: string;
/** SHA-256 hex of the PDFium WASM the connector downloads from `/agent/pdfium.wasm.gz` for its ink check. */
declare const __PDFIUM_SHA256__: string;
/** The base64url raw Ed25519 public keys the launcher trusts (the signing key's, plus `BRIDGE_SIGNING_PREVIOUS_PUBLIC_KEYS` during a rotation). */
declare const __BRIDGE_PUBLIC_KEYS__: readonly string[];
/** Set by the launcher before it imports the connector; undefined when the connector runs stand-alone. */
// Launchers are downloaded once and never updated: every field added after protocol and version stays optional, and the connector copes without it.
// eslint-disable-next-line no-var -- only a `var` declaration adds a property to globalThis
declare var __EXAMANCE_LAUNCHER__: { protocol: number; version: string; source?: string } | undefined;
