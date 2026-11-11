/**
 * GET /api/masters/mail-templates/branding
 *   The company's mail branding as saved, plus what the Company record would
 *   fill in for each empty field (shown as placeholders on the form).
 * PUT /api/masters/mail-templates/branding
 *   Save it. Every field is optional; an empty one falls back to the Company
 *   record, and a footer line with no value is left out of the mail.
 *
 * Masters → Mail Templates. Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { clearMailBrandCache, companyFallbacks, loadCompanyForMail } from '@/lib/email/branding';
import { parseBrandingInput } from '@/lib/email/branding-input';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const [company, row] = await Promise.all([
    loadCompanyForMail(scope.companyId),
    prisma.mailBranding.findUnique({ where: { companyId: scope.companyId } }),
  ]);
  return NextResponse.json({
    data: row
      ? {
          showLogo: row.showLogo, accentColor: row.accentColor, headingColor: row.headingColor,
          signatureName: row.signatureName, replyTo: row.replyTo, footerName: row.footerName,
          footerAddress: row.footerAddress, footerPhone: row.footerPhone, footerEmail: row.footerEmail,
          footerWebsite: row.footerWebsite, footerCin: row.footerCin, footerNote: row.footerNote,
          showFooter: row.showFooter, updatedAt: row.updatedAt,
        }
      : null,
    logo: { mail: Boolean(row?.logoFilePath), company: Boolean(company?.logoFilePath) },
    companyName: company?.name ?? '',
    fallbacks: companyFallbacks(company),
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = parseBrandingInput(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  await prisma.mailBranding.upsert({
    where: { companyId: scope.companyId },
    create: { companyId: scope.companyId, ...parsed.data, updatedByUserId: userId },
    update: { ...parsed.data, updatedByUserId: userId },
  });
  clearMailBrandCache(scope.companyId);
  return NextResponse.json({ ok: true });
}
