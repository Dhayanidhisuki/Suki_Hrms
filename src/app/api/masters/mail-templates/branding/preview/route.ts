/**
 * POST /api/masters/mail-templates/branding/preview
 *   Body: the branding form as it is on screen (saved or not).
 *   Returns { html, subject } — a sample mail in that branding, with the
 *   logo inlined as a data: URL so the page can show it in an iframe.
 *
 * Masters → Mail Templates. Permission: masters.definition.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { composeMailBrand, loadCompanyForMail, previewBrand } from '@/lib/email/branding';
import { parseBrandingInput, SAMPLE_MAIL } from '@/lib/email/branding-input';
import { renderEmailHtml } from '@/lib/email/layout';

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = parseBrandingInput(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const [company, row] = await Promise.all([
    loadCompanyForMail(scope.companyId),
    prisma.mailBranding.findUnique({ where: { companyId: scope.companyId }, select: { logoFilePath: true } }),
  ]);
  const brand = await composeMailBrand(scope.companyId, company, { ...parsed.data, logoFilePath: row?.logoFilePath ?? null });
  const html = renderEmailHtml({
    brand: previewBrand(brand),
    heading: SAMPLE_MAIL.heading,
    body: SAMPLE_MAIL.body(brand.signatureName, brand.companyName),
  });
  return NextResponse.json({ html, subject: SAMPLE_MAIL.subject, replyTo: brand.replyTo });
}
