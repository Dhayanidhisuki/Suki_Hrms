import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { nextAutoCode } from '@/lib/recruitment/auto-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { subDepartmentSchema } from '@/lib/validations/master';
import { currentHeadcounts } from '@/lib/master-headcount';
import { getCompanyId } from '@/lib/companyScope';
import { getVacancies } from '@/lib/recruitment/vacancy';
import { afterSubDepartmentHeadcountSaved } from '@/lib/recruitment/headcount';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');
  // The master is global, but headcount must only count this company's
  // employees. No company header → undefined → previous (unscoped) count.
  const companyScope = getCompanyId(request);
  const headcountCompanyId = 'error' in companyScope ? undefined : companyScope.companyId;
  const departmentId = searchParams.get('departmentId');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(departmentId ? { departmentId: parseInt(departmentId) } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total, headcounts] = await Promise.all([
    prisma.subDepartment.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { department: { select: { id: true, name: true } } },
    }),
    prisma.subDepartment.count({ where }),
    currentHeadcounts('subDepartmentId', headcountCompanyId),
  ]);

  // Places in hiring and the vacancy (sanctioned − active − open places), this company only.
  const vacancies = await getVacancies(data.map((d) => d.id), headcountCompanyId);

  return NextResponse.json({
    data: data.map((d) => {
      const v = vacancies.get(d.id);
      return { ...d, currentHeadcount: headcounts.get(d.id) ?? 0, inHiring: v?.inHiring ?? 0, vacant: v?.vacant ?? 0 };
    }),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept (the duplicate check below still applies); a blank one
  // gets the next in its department's sequence (SUB001, SUB002…).
  if (body && !String(body.code ?? '').trim() && Number(body.departmentId)) {
    body.code = await nextAutoCode('subDepartment', 'code', 'SUB', { departmentId: Number(body.departmentId) });
  }
  const parsed = subDepartmentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const department = await prisma.department.findFirst({ where: { id: parsed.data.departmentId, deletedAt: null }, select: { id: true } });
  if (!department) return NextResponse.json({ error: 'Department not found' }, { status: 400 });

  const existing = await prisma.subDepartment.findFirst({
    where: { departmentId: parsed.data.departmentId, code: parsed.data.code },
  });
  if (existing) return NextResponse.json({ error: 'Sub-Code already exists for this department' }, { status: 409 });

  const record = await prisma.subDepartment.create({ data: parsed.data, include: { department: { select: { id: true, name: true } } } });
  if (record.sanctionedHeadcount != null) {
    const scope = getCompanyId(request);
    await afterSubDepartmentHeadcountSaved({
      subDepartmentId: record.id,
      departmentId: record.departmentId,
      oldValue: null,
      newValue: record.sanctionedHeadcount,
      companyId: 'error' in scope ? null : scope.companyId,
      userId: Number(request.headers.get('x-user-id')) || null,
    });
  }
  return NextResponse.json(record, { status: 201 });
}
