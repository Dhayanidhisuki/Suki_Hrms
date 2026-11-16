import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { issueHrLetter, type LetterType } from '@/lib/letters/generate-letter';
import { buildLetterFields, letterInputSchema, templateEditSchema } from '@/lib/letters/letter-input';
import { logoFromDataUrl } from '@/lib/letters/letter-template-fill';
import { resolveActor } from '@/lib/platform/workflow/http';
import { safeErrorMessage } from '@/lib/safeError';

const issueSchema = letterInputSchema.merge(templateEditSchema);

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const letterType = request.nextUrl.searchParams.get('letterType');
  const data = await prisma.generatedHrLetter.findMany({
    where: {
      companyId: scope.companyId,
      ...(letterType ? { letterType } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = issueSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const built = await buildLetterFields(scope.companyId, parsed.data);
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: built.status });

  const actor = await resolveActor(request);
  try {
    const issued = await issueHrLetter({
      companyId: scope.companyId,
      letterType: parsed.data.letterType as LetterType,
      employeeId: parsed.data.employeeId ?? null,
      applicantId: parsed.data.applicantId ?? null,
      actor,
      purpose: parsed.data.purpose,
      fields: built.fields,
      templateEdits: { values: parsed.data.values, logo: logoFromDataUrl(parsed.data.logoDataUrl), wording: parsed.data.wording },
    });
    return NextResponse.json(
      { id: issued.id, referenceNo: issued.referenceNo, platformDocumentId: issued.platformDocumentId },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Issue failed') }, { status: 400 });
  }
}
