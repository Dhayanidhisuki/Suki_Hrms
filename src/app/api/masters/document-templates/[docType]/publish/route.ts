/**
 * POST /api/masters/document-templates/:docType/publish — the draft becomes
 * the version every new document prints; the previous version is archived.
 * Documents already issued keep the version they were made with.
 *
 * Permission: masters.definition.edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { publishDraft } from '@/lib/doc-templates/admin';
import { scopedDocType } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ docType: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const res = await publishDraft(s.companyId, s.docType, s.userId);
  if ('error' in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res);
}
