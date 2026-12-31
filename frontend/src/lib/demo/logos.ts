/** The account's and the exams' own logos in the demo (`backend/app/routers/logos.py`): the uploaded bytes live in memory. */
import { base64ToUint8Array } from '#lib/crypto/aesGcm';
import { fail, notFound, ok, type DemoRoute, type Row } from './responses';

interface Logo {
  mode: string;
  bytes: Uint8Array | null;
  mime: string | null;
  updatedAt: string;
}

const MAX_BYTES = 2 * 1024 * 1024;

/** PNG, JPEG or PDF by its first bytes, like `decode_logo`. */
function mimeOf(bytes: Uint8Array): string | null {
  const head = String.fromCodePoint(...bytes.subarray(0, 4));
  if (head === '\x89PNG') return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return head === '%PDF' ? 'application/pdf' : null;
}

export function createLogos(): DemoRoute {
  const logos = new Map<string, Logo>();
  const ACCOUNT = 'account';

  /** The file that prints: an exam that follows the account shows the account's. */
  function printed(owner: string): Logo | undefined {
    const own = logos.get(owner);
    if (own) return own.bytes ? own : undefined;
    return owner === ACCOUNT ? undefined : printed(ACCOUNT);
  }

  function info(owner: string) {
    const own = logos.get(owner);
    const logo = printed(owner);
    const source = own && owner !== ACCOUNT ? 'exam' : 'account';
    return ok({
      mode: own?.mode ?? (owner === ACCOUNT ? 'default' : 'account'),
      source: logo ? source : 'none',
      mime_type: logo?.mime ?? null,
      byte_size: logo?.bytes?.length ?? 0,
      updated_at: own?.updatedAt ?? null,
    });
  }

  function store(owner: string, body: Row) {
    const custom = body.mode === 'custom';
    const bytes = body.content_b64 ? base64ToUint8Array(body.content_b64) : (logos.get(owner)?.bytes ?? null);
    const mime = bytes ? mimeOf(bytes) : null;
    if (custom && (!bytes || !mime || bytes.length > MAX_BYTES)) return fail(422, 'A logo must be a PNG, JPEG or PDF of up to 2 MB.', 'ERR_INVALID_LOGO');
    logos.set(owner, { mode: body.mode, bytes: custom ? bytes : null, mime, updatedAt: new Date().toISOString() });
    return info(owner);
  }

  function file(owner: string) {
    const logo = printed(owner);
    return logo?.bytes ? { status: 200, bytes: logo.bytes, headers: { 'content-type': logo.mime ?? '' } } : notFound('No logo.');
  }

  return ({ verb, parts, body }) => {
    const exam = parts[0] === 'exams' && parts[2] === 'logo';
    if (!exam && !(parts[0] === 'user' && parts[1] === 'logo')) return undefined;
    const owner = exam ? `exam:${parts[1]}` : ACCOUNT;
    if (parts[exam ? 3 : 2] === 'file') return file(owner);
    if (verb === 'GET') return info(owner);
    if (verb === 'DELETE' || body.mode === 'default' || body.mode === 'account') {
      logos.delete(owner);
      return info(owner);
    }
    return store(owner, body);
  };
}
