/**
 * POST /api/masters/document-templates/:docType/preview — the editor's
 * content (saved or not) as a PDF, on the company's letterhead.
 *   Body: { content, employeeId? | candidateId?, match? }
 *   - with a person: their real data, and the wording their designation gets;
 *   - without: a sample person; `match` (designationId, gradeId, …) picks
 *     which variant to show.
 *   → application/pdf; headers X-Missing-Placeholders and X-Variants (URI-encoded JSON).
 * A form (payslip, F&F, passes …): sample data with the draft settings.
 * Nothing is saved and no reference number is allocated.
 *
 * Permission: masters.definition.view; with a real person also employee.edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formSettingsOf, parseContent, isLetterDocType, type MatchContext } from '@/lib/doc-templates/content';
import { renderLetterFromTemplate, SAMPLE_LETTER } from '@/lib/doc-templates/templates';
import { renderFormPreview } from '@/lib/doc-templates/form-preview';
import { buildLetterFields } from '@/lib/letters/letter-input';
import { requirePersonAccess, scopedReadDocType } from '@/lib/doc-templates/route-scope';
import type { LetterType } from '@/lib/letters/generate-letter';

type Ctx = { params: Promise<{ docType: string }> };

const int = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scopedReadDocType(request, params);
  if ('error' in s) return s.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const content = parseContent(body?.content);

  // A form: sample data with the draft settings and the company's branding.
  if (!isLetterDocType(s.docType)) {
    if (!content || content.kind !== 'FORM') return NextResponse.json({ error: 'The form settings are not valid' }, { status: 400 });
    const pdf = await renderFormPreview(s.companyId, s.docType, formSettingsOf(content));
    if (!pdf) return NextResponse.json({ error: 'This form has no preview' }, { status: 400 });
    return new NextResponse(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  }
  if (!content || content.kind !== 'LETTER') return NextResponse.json({ error: 'The template content is not valid' }, { status: 400 });

  const employeeId = int(body?.employeeId);
  const candidateId = int(body?.candidateId);
  let letter = SAMPLE_LETTER;
  if (employeeId || candidateId) {
    // A real person's data (address, PAN, salary …) — the letter screen's permission.
    const personErr = await requirePersonAccess(request);
    if (personErr) return personErr;
    const built = await buildLetterFields(s.companyId, { letterType: s.docType as LetterType, employeeId, candidateId });
    if (!built.ok) return NextResponse.json({ error: built.error }, { status: built.status });
    letter = built.fields;
  } else {
    const company = await prisma.company.findUnique({ where: { id: s.companyId }, select: { name: true } });
    const m = (body?.match ?? {}) as Record<string, unknown>;
    const match: MatchContext = {
      designationId: int(m.designationId) ?? null, gradeId: int(m.gradeId) ?? null, departmentId: int(m.departmentId) ?? null,
      employeeTypeId: int(m.employeeTypeId) ?? null, unitId: int(m.unitId) ?? null,
      employmentType: typeof m.employmentType === 'string' ? m.employmentType : null,
    };
    letter = { ...SAMPLE_LETTER, companyName: company?.name ?? '', match };
  }

  const r = await renderLetterFromTemplate({
    companyId: s.companyId,
    docType: s.docType,
    content,
    letter: { ...letter, companyId: s.companyId },
    mode: 'preview',
  });
  return new NextResponse(Buffer.from(r.pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Cache-Control': 'no-store',
      'X-Missing-Placeholders': encodeURIComponent(JSON.stringify(r.missing)),
      'X-Variants': encodeURIComponent(JSON.stringify(r.variants)),
    },
  });
}
