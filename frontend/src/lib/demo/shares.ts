/** The student's result links in the demo (issue #608): `services/result_shares.py` in memory, so a link opens in the tab that made it. */
import type { ApiSchemas } from '#lib/api/schemas';
import { base64ToUint8Array as base64Bytes, toArrayBuffer } from '#lib/crypto/aesGcm';
import { fail, noContent, notFound, ok, type DemoRequest, type DemoRoute, type Row } from './responses';

type Create = ApiSchemas['ResultShareCreate'];
type Out = ApiSchemas['ResultShareOut'];
type Review = Omit<ApiSchemas['ReviewListItem'], 'share_id' | 'student_key'>;

interface Share {
  owner: string;
  lookupHash: string;
  iv: string;
  ciphertext: string;
  salt: string | null;
  out: Out;
  review: Review | null;
}

const DAY_MS = 86_400_000;
const now = () => new Date().toISOString();

async function sha256Hex(b64: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(base64Bytes(b64)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const NO_REVIEW: Review = {
  objection_iv_b64: null, objection_ct_b64: null, submitted_at: null, opened_at: null,
  reply_iv_b64: null, reply_ct_b64: null, replied_at: null, reply_complete: null,
};

const reviewClosed = () => fail(409, 'Objections are closed for this result.', 'ERR_REVIEW_CLOSED');

export interface DemoShares {
  route: DemoRoute;
  /** Students of an exam whose objection waits for an answer (the exam sidebar's badge). */
  openObjections(examId: string): number;
}

export function createShares(): DemoShares {
  const shares = new Map<string, Share>();
  const live = (s: Share) => Date.parse(s.out.expires_at) > Date.now();
  const of = (owner: string) => [...shares.values()].filter((s) => s.owner === owner);

  function listed(s: Share): Out {
    const r = s.review;
    return {
      ...s.out,
      review_submitted_at: r?.submitted_at ?? null,
      review_opened_at: r?.opened_at ?? null,
      review_replied_at: r?.replied_at ?? null,
      review_reply_complete: r?.reply_complete ?? null,
    };
  }

  /** The thread a kept link is re-sealed with must be the one stored, or an objection sent meanwhile becomes unreadable. */
  function reviewChanged(kept: Share, seen: Create['review']): boolean {
    if (!kept.review) return false;
    return kept.review.submitted_at !== (seen?.submitted_at ?? null) || kept.review.replied_at !== (seen?.replied_at ?? null);
  }

  function resealed(review: Review | null, seal: Create['review']): Review | null {
    if (!review || !seal) return review;
    const next = { ...review };
    if (seal.objection_ct_b64) Object.assign(next, { objection_iv_b64: seal.objection_iv_b64, objection_ct_b64: seal.objection_ct_b64 });
    if (seal.reply_ct_b64) Object.assign(next, { reply_iv_b64: seal.reply_iv_b64, reply_ct_b64: seal.reply_ct_b64 });
    return next;
  }

  /** Sent again under its own id the link stays; any other link of the student stops working. */
  function create(owner: string, body: Create): ReturnType<typeof ok> {
    const kept = shares.get(body.id);
    if (kept && (kept.owner !== owner || kept.out.student_key !== body.student_key)) return fail(409, 'Share id in use.', 'ERR_SHARE_EXISTS');
    if (kept && kept.lookupHash !== body.lookup_hash) return fail(409, 'The link of this share cannot change; revoke it for a new one.', 'ERR_SHARE_LINK_MISMATCH');
    if (kept && reviewChanged(kept, body.review)) return fail(409, 'The objection changed during the send; send again.', 'ERR_SHARE_REVIEW_CHANGED');
    for (const s of of(owner)) if (s.out.student_key === body.student_key && s !== kept) shares.delete(s.out.id);
    const share: Share = {
      owner,
      lookupHash: body.lookup_hash,
      iv: body.iv_b64,
      ciphertext: body.ciphertext_b64,
      salt: body.kdf_salt_b64 ?? null,
      review: resealed(kept?.review ?? null, body.review),
      out: {
        id: body.id,
        student_key: body.student_key,
        factor: body.factor,
        size: base64Bytes(body.ciphertext_b64).length,
        created_at: kept?.out.created_at ?? now(),
        expires_at: kept && body.keep_expiry ? kept.out.expires_at : new Date(Date.now() + body.expiry_days * DAY_MS).toISOString(),
        updatable: Boolean(body.wrapped_key_b64),
        wrapped_key_b64: body.wrapped_key_b64 ?? null,
        content_updated_at: kept ? now() : null,
        review_until: body.review_until ?? null,
        language: body.language ?? kept?.out.language ?? null,
      },
    };
    shares.set(body.id, share);
    return { status: 201, body: listed(share) };
  }

  function revoke(owner: string, id: string | undefined, studentKey: string | null) {
    for (const s of of(owner)) {
      if ((id && s.out.id !== id) || (studentKey && s.out.student_key !== studentKey)) continue;
      shares.delete(s.out.id);
    }
    return noContent();
  }

  function reviewRoute(share: Share, action: string, body: Row) {
    if (action === 'open') {
      if (share.review?.submitted_at) share.review.opened_at ??= now();
      return noContent();
    }
    if (action !== 'reply') return undefined;
    share.review = {
      ...(share.review ?? NO_REVIEW),
      reply_iv_b64: body.iv_b64, reply_ct_b64: body.ciphertext_b64, replied_at: now(), reply_complete: body.complete ?? true,
      opened_at: share.review?.opened_at ?? now(),
    };
    return noContent();
  }

  /** `/exams/{id}/shares…` and `/courses/{id}/sheet-shares/{scope}…`; `rest` starts after the owner. */
  function ownerRoute(owner: string, rest: string[], { verb, query, body }: DemoRequest) {
    const [id, action, step] = rest;
    if (!id && verb === 'GET') return ok(of(owner).map(listed));
    if (!id && verb === 'POST') return create(owner, body as Create);
    if (verb === 'DELETE' && !action) return revoke(owner, id, query.get('student_key'));
    const share = shares.get(id ?? '');
    if (!share || share.owner !== owner) return notFound('Share not found.');
    if (action === 'content' && verb === 'PUT') {
      Object.assign(share, { iv: body.iv_b64, ciphertext: body.ciphertext_b64 });
      Object.assign(share.out, { size: base64Bytes(body.ciphertext_b64).length, content_updated_at: now() });
      return noContent();
    }
    return action === 'review' ? reviewRoute(share, step ?? '', body) : undefined;
  }

  /** The student's side, without a session: only the link's own secret opens it. */
  async function studentRoute({ verb, parts, body }: DemoRequest) {
    const [, id, action, step] = parts;
    if (verb !== 'POST') return undefined;
    const share = shares.get(id ?? '');
    if (!share || !live(share) || (await sha256Hex(String(body.lookup_b64 ?? ''))) !== share.lookupHash) return notFound('Share not found.');
    const { factor, expires_at, content_updated_at, review_until } = share.out;
    if (action === 'open') {
      return ok({ factor, kdf_salt_b64: share.salt, iv_b64: share.iv, ciphertext_b64: share.ciphertext, expires_at, content_updated_at, review_until, review: share.review });
    }
    if (action !== 'review') return undefined;
    if (!review_until) return notFound('Share not found.');
    if (Date.parse(review_until) <= Date.now() || share.review?.opened_at) return reviewClosed();
    share.review = step === 'withdraw' ? null : { ...NO_REVIEW, objection_iv_b64: body.iv_b64, objection_ct_b64: body.ciphertext_b64, submitted_at: now() };
    return noContent();
  }

  function reviews(owner: string) {
    const rows = of(owner).filter((s) => live(s) && s.review);
    rows.sort((a, b) => String(a.review?.submitted_at).localeCompare(String(b.review?.submitted_at)));
    return ok(rows.map((s) => ({ ...s.review, share_id: s.out.id, student_key: s.out.student_key })));
  }

  function examRoute(req: DemoRequest) {
    const [, examId, area, ...rest] = req.parts;
    if (area === 'shares') return ownerRoute(`exam:${examId}`, rest, req);
    return area === 'reviews' && req.verb === 'GET' ? reviews(`exam:${examId}`) : undefined;
  }

  function sheetSharesOfStudent({ verb, parts }: DemoRequest) {
    if (parts[1] !== 'students' || verb !== 'DELETE') return undefined;
    for (const s of [...shares.values()]) if (s.owner.startsWith('course:') && s.out.student_key === parts[2]) shares.delete(s.out.id);
    return noContent();
  }

  function courseRoute(req: DemoRequest) {
    const { verb, parts } = req;
    if (parts[2] !== 'sheet-shares') return undefined;
    if (parts[4] === 'deliveries') return verb === 'GET' || parts[5] === 'check' ? ok([]) : noContent();
    if (parts[4] === 'signup') return verb === 'GET' ? ok(null) : undefined;
    return ownerRoute(`course:${parts[1]}:${parts[3]}`, parts.slice(4), req);
  }

  const areas: Record<string, DemoRoute> = { shares: studentRoute, exams: examRoute, 'sheet-shares': sheetSharesOfStudent, courses: courseRoute };
  const route: DemoRoute = (req) => areas[req.parts[0]]?.(req);

  const openObjections = (examId: string) =>
    of(`exam:${examId}`).filter((s) => live(s) && s.review?.submitted_at && (!s.review.replied_at || s.review.reply_complete === false)).length;

  return { route, openObjections };
}
