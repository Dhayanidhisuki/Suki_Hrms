import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { trainingNeedSchema } from '@/lib/validations/learning';
import {
  learningAuth, auditLearning, notifyLearning, isLearningHrSide, selfAndTeamEmployeeIds, essLearningReadFilter,
} from '@/lib/learning/shared';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  // ESS-only logins see only their own / their team's needs (null = HR, no limit).
  const essScope = await essLearningReadFilter(request, companyId, actor, { approvalModule: 'TRAINING' });

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? '';
  const employeeId = searchParams.get('employeeId') ?? '';
  const source = searchParams.get('source') ?? '';
  const priority = searchParams.get('priority') ?? '';
  const tnaYear = searchParams.get('tnaYear') ?? '';
  const programId = searchParams.get('programId') ?? '';

  const where = {
    companyId,
    deletedAt: null,
    ...(search ? { reason: { contains: search } } : {}),
    ...(status ? { status } : {}),
    ...(employeeId ? { employeeId: parseInt(employeeId) } : {}),
    ...(source ? { source } : {}),
    ...(priority ? { priority } : {}),
    ...(tnaYear ? { tnaYear: parseInt(tnaYear) } : {}),
    ...(programId ? { trainingProgramId: parseInt(programId) } : {}),
    ...(essScope ? { AND: [essScope] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.trainingNeedRequest.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.trainingNeedRequest.count({ where }),
  ]);

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;

  const body = await request.json();
  const parsed = trainingNeedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // An ESS-only login (plain employee / reporting manager) may raise a need
  // only for themselves or their direct reports. Nobody creates a need that is
  // already approved — approval goes through PATCH and the approval chain.
  if (!(await isLearningHrSide(request))) {
    const allowed = await selfAndTeamEmployeeIds(companyId, actor);
    if (!allowed.has(parsed.data.employeeId)) {
      return NextResponse.json({ error: 'You can only raise training needs for yourself or your own team' }, { status: 403 });
    }
  }
  const status = parsed.data.status.toUpperCase() === 'DRAFT' ? 'DRAFT' : 'SUBMITTED';

  const record = await prisma.trainingNeedRequest.create({
    data: { ...parsed.data, status, companyId, currentStageOrder: 0 },
  });

  await auditLearning(companyId, actor, 'TrainingNeedRequest', record.id, 'CREATE', null, record, 'TNA request raised');
  notifyLearning(companyId, 'TNA_SUBMITTED', {
    moduleCode: 'TRDV',
    sourceEntityType: 'TrainingNeedRequest',
    sourceEntityId: record.id,
    subjectEmpId: record.employeeId,
    linkPath: `/learning/training-needs`,
    data: { Request: { Id: record.id, Source: record.source, Priority: record.priority } },
  });

  return NextResponse.json(record, { status: 201 });
}
