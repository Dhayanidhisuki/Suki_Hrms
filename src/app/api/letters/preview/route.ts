/**
 * POST /api/letters/preview — the letter PDF from the company's
 * {{placeholder}} template with the values being edited, for the live
 * preview. Nothing is saved and no reference number is allocated.
 *   Body: letter input + { values, logoDataUrl? }  → application/pdf
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildLetterFields, letterInputSchema, templateEditSchema } from '@/lib/letters/letter-input';
import { SPECS, letterBody } from '@/lib/letters/generate-letter';
import {
  activePlaceholderTemplate,
  loadCompanyLogo,
  logoFromDataUrl,
  prefillValues,
  renderPlaceholderLetter,
} from '@/lib/letters/letter-template-fill';
import { publishedLetterTemplate, renderLetterFromTemplate, wordingFor } from '@/lib/doc-templates/templates';

const previewSchema = letterInputSchema.merge(templateEditSchema);

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = previewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const built = await buildLetterFields(scope.companyId, parsed.data);
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: built.status });

  // A published Document Template: this letter with its (possibly edited) wording.
  const editable = await publishedLetterTemplate(scope.companyId, parsed.data.letterType);
  if (editable) {
    const { pdf } = await renderLetterFromTemplate({
      companyId: scope.companyId,
      docType: parsed.data.letterType,
      content: wordingFor(editable.content, built.fields.match ?? {}, parsed.data.wording),
      letter: { ...built.fields, companyId: scope.companyId },
      mode: 'preview',
    });
    return new NextResponse(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  }

  const template = await activePlaceholderTemplate(scope.companyId, parsed.data.letterType);
  if (!template) return NextResponse.json({ error: 'No placeholder template is uploaded for this letter' }, { status: 404 });

  const { pdf } = await renderPlaceholderLetter({
    templateFilePath: template.row.filePath,
    fields: template.fields,
    prefill: await prefillValues(scope.companyId, template.fields, built.fields, {
      body: letterBody(SPECS[parsed.data.letterType].title, built.fields, parsed.data.letterType).join('\n'),
    }),
    edited: parsed.data.values ?? {},
    logo: logoFromDataUrl(parsed.data.logoDataUrl) ?? (await loadCompanyLogo(scope.companyId)),
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' },
  });
}
