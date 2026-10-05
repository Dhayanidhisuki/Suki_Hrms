import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

// A rule routes a pass to a specific approver employee. Match scope: a
// specific host, a visitor category, or the host's department (any may be
// left empty — "any"). Approver is required.
const schema = z.object({
  visitorTypeValue: z.string().max(100).optional().or(z.literal('')),
  departmentId: z.coerce.number().int().positive().optional().or(z.literal('')),
  hostEmployeeId: z.coerce.number().int().positive().optional().or(z.literal('')),
  approverEmpId: z.coerce.number().int().positive(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const data = await prisma.visitorApprovalRule.findMany({
    where: { companyId: scope.companyId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  // Resolve display names in one pass.
  const empIds = [...new Set(
    data.flatMap((r) => [r.hostEmployeeId, r.approverEmpId].filter((n): n is number => n != null))
  )];
  const deptIds = [...new Set(data.map((r) => r.departmentId).filter((n): n is number => n != null))];
  const [emps, depts] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, firstName: true, lastName: true } }),
    prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true } }),
  ]);
  const empName = (id: number | null) => {
    if (!id) return null;
    const e = emps.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName}` : `#${id}`;
  };
  const deptName = (id: number | null) => (id ? depts.find((d) => d.id === id)?.name ?? `#${id}` : null);

  return NextResponse.json({
    data: data.map((r) => ({
      ...r,
      hostName: empName(r.hostEmployeeId),
      approverName: empName(r.approverEmpId),
      departmentName: deptName(r.departmentId),
    })),
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;

  const approver = await prisma.employee.findFirst({
    where: { id: d.approverEmpId, companyId: scope.companyId, deletedAt: null }, select: { id: true },
  });
  if (!approver) return NextResponse.json({ error: 'Approver employee not found in this company' }, { status: 400 });

  const record = await prisma.visitorApprovalRule.create({
    data: {
      companyId: scope.companyId,
      visitorTypeValue: d.visitorTypeValue || null,
      departmentId: d.departmentId || null,
      hostEmployeeId: d.hostEmployeeId || null,
      approverEmpId: d.approverEmpId,
      isActive: d.isActive ?? true,
    },
  });
  return NextResponse.json(record, { status: 201 });
}
