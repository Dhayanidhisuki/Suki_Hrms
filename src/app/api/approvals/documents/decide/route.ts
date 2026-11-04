/**
 * POST /api/approvals/documents/decide — one verdict on one or many documents
 * from Approvals › Document Verification.
 *   { ids: number[], action: 'verify', remark? }
 *   { ids: number[], action: 'reject', reasonCode, remark }   (remark ≥ 10 chars)
 *   { ids: number[], action: 'reupload', remark }             (remark ≥ 10 chars)
 *
 * Each id is decided on its own; the response lists which succeeded and why
 * any did not. The employee is notified (in-app + email) per document by the
 * document service's DOCUMENT_VERIFIED / _REJECTED / _RESUBMISSION_REQUESTED events.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { REJECTION_REASON_CODES } from '@/lib/platform/document/rules';
import { openDocumentRequest, readJsonBody } from '@/lib/platform/document/http';
import { decideDocuments } from '@/lib/platform/document/verificationQueue';

const ids = z.array(z.number().int().positive()).min(1).max(200);
const remark = z.string().trim().min(10, 'A remark of at least 10 characters is required').max(500);
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify'), ids, remark: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('reject'), ids, reasonCode: z.enum(REJECTION_REASON_CODES), remark }),
  z.object({ action: z.literal('reupload'), ids, remark }),
]);

export async function POST(request: NextRequest) {
  const opened = await openDocumentRequest(request, 'platform.document.verify');
  if ('error' in opened) return opened.error;

  const parsed = bodySchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { ids: docIds, ...decision } = parsed.data;
  const results = await decideDocuments(request, opened.ctx.companyId, opened.ctx.actor, [...new Set(docIds)], decision);
  const done = results.filter((r) => r.ok).length;
  return NextResponse.json({ total: results.length, done, failed: results.length - done, results });
}
