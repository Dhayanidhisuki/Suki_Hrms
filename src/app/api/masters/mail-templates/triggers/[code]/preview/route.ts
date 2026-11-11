/**
 * POST /api/masters/mail-templates/triggers/:code/preview
 *   Body: the draft on screen { subject, heading, body, cc?, bcc? }.
 *   → { subject, html } — the mail exactly as it will look, with sample values
 *   and the company's branding (logo inlined for the iframe).
 *
 * Masters → Mail Templates. Permission: masters.definition.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { previewTrigger } from '@/lib/email/mail-triggers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { code } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to preview' }, { status: 400 });

  const out = await previewTrigger(scope.companyId, code, {
    subject: String(body.subject ?? ''), heading: String(body.heading ?? ''), body: String(body.body ?? ''),
    cc: body.cc == null ? '' : String(body.cc), bcc: body.bcc == null ? '' : String(body.bcc),
  });
  if ('error' in out) return NextResponse.json(out, { status: 404 });
  return NextResponse.json({ subject: out.subject, html: out.html, replyTo: out.replyTo ?? null, cc: out.cc ?? null, bcc: out.bcc ?? null });
}
