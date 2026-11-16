/**
 * GET /api/masters/document-templates/mail-rules?trigger=CODE — the documents
 * one mail trigger attaches (set in Document Templates → a document → Used in
 * mails), for the Mail Templates page.
 *   → { documents: [{ docType, label, onFailure }] }
 *
 * Permission: masters.definition.view (the same as Mail Templates).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DOC_TYPE_INFO, isEditableDocType } from '@/lib/doc-templates/content';
import { scopedRequest } from '@/lib/doc-templates/route-scope';

export async function GET(request: NextRequest) {
  const s = await scopedRequest(request);
  if ('error' in s) return s.error;
  const trigger = (request.nextUrl.searchParams.get('trigger') ?? '').trim();
  if (!/^[A-Z][A-Z0-9_]{1,59}$/.test(trigger)) return NextResponse.json({ documents: [] });
  const rule = await prisma.mailAttachmentRule
    .findUnique({ where: { companyId_triggerCode: { companyId: s.companyId, triggerCode: trigger } } })
    .catch(() => null);
  const docTypes = rule?.isEnabled ? rule.docTypes.split(',').filter(isEditableDocType) : [];
  return NextResponse.json({
    documents: docTypes.map((d) => ({ docType: d, label: DOC_TYPE_INFO[d].label, onFailure: rule!.onFailure === 'SEND' ? 'SEND' : 'BLOCK' })),
  });
}
