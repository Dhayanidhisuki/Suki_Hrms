/**
 * decideDocuments (src/lib/platform/document/verificationQueue.ts) — the
 * Approvals › Document Verification verdict, single or bulk. The document
 * service, approver check and Prisma are mocked; no database is touched.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  status: new Map<number, string>(),
  denied: new Set<number>(),
  calls: [] as string[],
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    platformDocument: {
      findFirst: vi.fn(async ({ where }: { where: { id: number } }) =>
        h.status.has(where.id) ? { verificationStatus: h.status.get(where.id) } : null),
    },
  },
}));

vi.mock('@/lib/platform/document/verificationFlow', () => ({
  requireChainApprover: vi.fn(async (_req: unknown, _co: number, _user: number | null, id: number) =>
    (h.denied.has(id) ? { status: 403 } : null)),
}));

vi.mock('@/lib/platform/document/service', async () => {
  const { DocumentError } = await import('@/lib/platform/document/rules');
  return {
    viewsForIds: vi.fn(),
    claimForVerification: vi.fn(async (_co: number, id: number) => { h.calls.push(`claim:${id}`); }),
    verifyDocument: vi.fn(async (_co: number, id: number) => {
      if (id === 99) throw new DocumentError(400, 'PASSPORT cannot be verified without an expiry date');
      h.calls.push(`verify:${id}`);
    }),
    rejectDocument: vi.fn(async (_co: number, id: number, _a: unknown, reason: string) => { h.calls.push(`reject:${id}:${reason}`); }),
    requestResubmission: vi.fn(async (_co: number, id: number) => { h.calls.push(`reupload:${id}`); }),
  };
});

import { decideDocuments } from '@/lib/platform/document/verificationQueue';

const request = {} as NextRequest;
const actor = { userId: 7 };

beforeEach(() => {
  h.status = new Map([[1, 'Uploaded'], [2, 'UnderVerification'], [3, 'Uploaded'], [99, 'UnderVerification']]);
  h.denied = new Set();
  h.calls = [];
});

describe('decideDocuments', () => {
  it('claims an Uploaded document before verifying it, and verifies a claimed one directly', async () => {
    const out = await decideDocuments(request, 1, actor, [1, 2], { action: 'verify' });
    expect(out).toEqual([{ id: 1, ok: true }, { id: 2, ok: true }]);
    expect(h.calls).toEqual(['claim:1', 'verify:1', 'verify:2']);
  });

  it('keeps going after one document fails, and reports why', async () => {
    const out = await decideDocuments(request, 1, actor, [99, 3], { action: 'verify' });
    expect(out[0]).toEqual({ id: 99, ok: false, error: 'PASSPORT cannot be verified without an expiry date' });
    expect(out[1]).toEqual({ id: 3, ok: true });
  });

  it('skips a document the caller is not an approver for', async () => {
    h.denied.add(2);
    const out = await decideDocuments(request, 1, actor, [2, 3], { action: 'reject', reasonCode: 'ILLEGIBLE', remark: 'Scan is too blurry to read' });
    expect(out[0]).toEqual({ id: 2, ok: false, error: 'You are not an approver for this document' });
    expect(h.calls).toEqual(['claim:3', 'reject:3:ILLEGIBLE']);
  });

  it('routes a re-upload request and reports a missing document', async () => {
    const out = await decideDocuments(request, 1, actor, [3, 404], { action: 'reupload', remark: 'Please upload both sides' });
    expect(out).toEqual([{ id: 3, ok: true }, { id: 404, ok: false, error: 'Document not found' }]);
    expect(h.calls).toEqual(['claim:3', 'reupload:3']);
  });
});
