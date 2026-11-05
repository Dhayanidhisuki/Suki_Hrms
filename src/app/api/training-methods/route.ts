import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { trainingMethodSchema } from '@/lib/validations/learning';
import { auditLearning } from '@/lib/learning/shared';
import { resolveCode } from '@/lib/recruitment/auto-code';

export async function GET(request: NextRequest) {
  if (!request.headers.get('x-role-id')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const companyCheck = getCompanyId(request);
  if ('error' in companyCheck) return companyCheck.error;
  const { companyId } = companyCheck;

  const data = await prisma.trainingMethod.findMany({
    where: { companyId, deletedAt: null },
    orderBy: { name: 'asc' },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  if (!request.headers.get('x-role-id')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const companyCheck = getCompanyId(request);
  if ('error' in companyCheck) return companyCheck.error;
  const { companyId } = companyCheck;

  const body = await request.json();
  const parsed = trainingMethodSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // A typed code is kept unless this company already has it; a blank one gets
  // the next MTD### (deleted rows counted, so a code is never reused).
  const resolved = await resolveCode('trainingMethod', 'code', 'MTD', parsed.data.code, { companyId });
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });

  const record = await prisma.trainingMethod.create({ data: { ...parsed.data, code: resolved.code, companyId } });
  await auditLearning(companyId, {
    userId: Number(request.headers.get('x-user-id')) || null,
    employeeId: null,
    source: 'user',
    ipAddress: request.headers.get('x-forwarded-for') ?? null,
  }, 'TrainingMethod', record.id, 'CREATE', null, record);
  return NextResponse.json(record, { status: 201 });
}
