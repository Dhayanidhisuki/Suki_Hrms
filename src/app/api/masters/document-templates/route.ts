/**
 * GET /api/masters/document-templates — every document type with what prints
 * it today (editable template, uploaded PDF or built-in layout), its published
 * version, whether a draft is open, and the mails that attach it.
 *
 * Masters → Communication → Document Templates. Permission: masters.definition.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { listTemplates } from '@/lib/doc-templates/admin';
import { scopedRequest } from '@/lib/doc-templates/route-scope';

export async function GET(request: NextRequest) {
  const s = await scopedRequest(request);
  if ('error' in s) return s.error;
  return NextResponse.json(await listTemplates(s.companyId));
}
