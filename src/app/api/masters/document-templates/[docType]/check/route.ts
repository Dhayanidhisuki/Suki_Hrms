/**
 * POST /api/masters/document-templates/:docType/check — "Check for a person":
 * which wording each section gives this employee or candidate, and which
 * placeholders have no value for them.
 *   Body: { content, employeeId? | candidateId? }
 *   → { person, sections: [{ id, heading, variant }], missing: [name] }
 *
 * Permission: masters.definition.view and employee.edit (a real person's data).
 */

import { NextRequest, NextResponse } from 'next/server';
import { autoSourceFor } from '@/lib/document-placeholder-sources';
import { isLetterDocType, parseContent, placeholderSource, placeholdersIn, resolveSections } from '@/lib/doc-templates/content';
import { buildLetterFields } from '@/lib/letters/letter-input';
import { letterSourceValues } from '@/lib/letters/letter-template-fill';
import { requirePersonAccess, scopedReadDocType } from '@/lib/doc-templates/route-scope';
import type { LetterType } from '@/lib/letters/generate-letter';

type Ctx = { params: Promise<{ docType: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scopedReadDocType(request, params);
  if ('error' in s) return s.error;
  const personErr = await requirePersonAccess(request);
  if (personErr) return personErr;
  if (!isLetterDocType(s.docType)) return NextResponse.json({ error: 'Only letters have per-person wording' }, { status: 400 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const content = parseContent(body?.content);
  if (!content || content.kind !== 'LETTER') return NextResponse.json({ error: 'The template content is not valid' }, { status: 400 });
  const employeeId = Number(body?.employeeId) || undefined;
  const candidateId = Number(body?.candidateId) || undefined;
  if (!employeeId && !candidateId) return NextResponse.json({ error: 'Choose an employee or a candidate' }, { status: 400 });

  const built = await buildLetterFields(s.companyId, { letterType: s.docType as LetterType, employeeId, candidateId });
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: built.status });
  const values = await letterSourceValues(s.companyId, built.fields);
  const resolved = resolveSections(content, built.fields.match ?? {});
  const names = new Set<string>(placeholdersIn(content.greeting));
  for (const r of resolved) placeholdersIn(r.body).forEach((n) => names.add(n));
  const missing = [...names].filter((n) => !(values[placeholderSource(n) ?? autoSourceFor(n, s.docType)] ?? '').trim());

  return NextResponse.json({
    person: { name: built.fields.personName, code: built.fields.employeeCode ?? '', designation: built.fields.designation ?? '', department: built.fields.department ?? '' },
    sections: resolved.map((r) => ({ id: r.section.id, heading: r.section.heading, variant: r.variant?.label ?? null })),
    missing,
  });
}
