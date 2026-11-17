/**
 * GET /api/masters/document-templates/branding — the company's document
 * branding as saved, which images are uploaded, and what Mail Branding / the
 * Company record fill in for each empty field (shown as hints).
 * PUT — save it. Every field is optional; an empty one falls back.
 *
 * Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearDocBrandCache, docBrandFallbacks, loadCompanyForDoc, loadMailBrandingPart } from '@/lib/doc-templates/branding';
import { parseDocBrandingInput } from '@/lib/doc-templates/branding-input';
import { scopedRequest } from '@/lib/doc-templates/route-scope';
import { clearMailBrandCache } from '@/lib/email/branding';

export async function GET(request: NextRequest) {
  const s = await scopedRequest(request);
  if ('error' in s) return s.error;
  const [company, mail, row] = await Promise.all([
    loadCompanyForDoc(s.companyId),
    loadMailBrandingPart(s.companyId),
    prisma.documentBranding.findUnique({ where: { companyId: s.companyId } }),
  ]);
  return NextResponse.json({
    data: row
      ? {
          showLogo: row.showLogo, showFooter: row.showFooter, accentColor: row.accentColor, headerName: row.headerName,
          headerAddress: row.headerAddress, headerPhone: row.headerPhone, headerEmail: row.headerEmail, website: row.website,
          cin: row.cin, signatoryName: row.signatoryName, signatoryTitle: row.signatoryTitle, footerNote: row.footerNote,
          refPrefix: row.refPrefix, letterheadTopPt: row.letterheadTopPt, letterheadBottomPt: row.letterheadBottomPt, updatedAt: row.updatedAt,
        }
      : null,
    assets: {
      logo: row?.logoFilePath ? 'document' : mail?.logoFilePath ? 'mail' : company?.logoFilePath ? 'company' : null,
      signature: Boolean(row?.signatureFilePath),
      seal: Boolean(row?.sealFilePath),
      letterhead: Boolean(row?.letterheadFilePath),
    },
    fallbacks: docBrandFallbacks(company, mail),
  });
}

export async function PUT(request: NextRequest) {
  const s = await scopedRequest(request);
  if ('error' in s) return s.error;
  const parsed = parseDocBrandingInput(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  await prisma.documentBranding.upsert({
    where: { companyId: s.companyId },
    create: { companyId: s.companyId, ...parsed.data, updatedByUserId: s.userId },
    update: { ...parsed.data, updatedByUserId: s.userId },
  });
  clearDocBrandCache(s.companyId);
  clearMailBrandCache(s.companyId); // mail falls back to these details
  return NextResponse.json({ ok: true });
}
