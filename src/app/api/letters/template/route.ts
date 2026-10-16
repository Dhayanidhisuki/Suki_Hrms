/**
 * POST /api/letters/template — the {{placeholder}} fields of the company's
 * template for a letter type, prefilled from HRMS for the chosen person.
 *   Body: the same letter input as POST /api/letters.
 *   → { template: null } when no placeholder template is uploaded (built-in layout),
 *     else { template: { fileName, hasCompanyLogo, fields: [{ key, label, source, editable, value }] } }
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildLetterFields, letterInputSchema } from '@/lib/letters/letter-input';
import { SPECS, letterBody } from '@/lib/letters/generate-letter';
import { activePlaceholderTemplate, loadCompanyLogo, prefillValues } from '@/lib/letters/letter-template-fill';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = letterInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const template = await activePlaceholderTemplate(scope.companyId, parsed.data.letterType);
  if (!template) return NextResponse.json({ template: null });

  const built = await buildLetterFields(scope.companyId, parsed.data);
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: built.status });
  const prefill = await prefillValues(scope.companyId, template.fields, built.fields, {
    body: letterBody(SPECS[parsed.data.letterType].title, built.fields, parsed.data.letterType).join('\n'),
  });
  return NextResponse.json({
    template: {
      fileName: template.row.fileName,
      hasCompanyLogo: !!(await loadCompanyLogo(scope.companyId)),
      fields: template.fields.map((f) => ({ ...f, value: prefill[f.key] ?? '' })),
    },
  });
}
