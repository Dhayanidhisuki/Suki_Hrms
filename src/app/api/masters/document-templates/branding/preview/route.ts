/**
 * POST /api/masters/document-templates/branding/preview — a sample letter on
 * the branding being edited (saved images + the form's unsaved values).
 *   Body: the branding form → application/pdf. Nothing is saved.
 *
 * Permission: masters.definition.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { applyRefPrefix, composeDocBrand, loadCompanyForDoc, loadMailBrandingPart } from '@/lib/doc-templates/branding';
import { parseDocBrandingInput } from '@/lib/doc-templates/branding-input';
import { defaultContent, type LetterContent } from '@/lib/doc-templates/content';
import { publishedLetterTemplate, renderLetterFromTemplate, SAMPLE_LETTER } from '@/lib/doc-templates/templates';
import { scopedReadRequest } from '@/lib/doc-templates/route-scope';

export async function POST(request: NextRequest) {
  const s = await scopedReadRequest(request);
  if ('error' in s) return s.error;
  const parsed = parseDocBrandingInput(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const [company, mail, row] = await Promise.all([
    loadCompanyForDoc(s.companyId),
    loadMailBrandingPart(s.companyId),
    prisma.documentBranding.findUnique({ where: { companyId: s.companyId } }),
  ]);
  const brand = await composeDocBrand(s.companyId, company, mail, { ...(row ?? {}), ...parsed.data });
  // The company's own confirmation letter if published, else the ready-made one.
  const content = (await publishedLetterTemplate(s.companyId, 'CONFIRMATION'))?.content ?? (defaultContent('CONFIRMATION') as LetterContent);
  const r = await renderLetterFromTemplate({
    companyId: s.companyId,
    docType: 'CONFIRMATION',
    content,
    letter: { ...SAMPLE_LETTER, companyName: company?.name ?? '', companyId: s.companyId },
    mode: 'issue',
    referenceNo: `${applyRefPrefix('KAPLHR/Conf', brand.refPrefix)}/2026/0001`,
    brand,
  });
  return new NextResponse(Buffer.from(r.pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
}
