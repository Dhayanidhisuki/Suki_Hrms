import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';
import { empId } from '@/lib/employeeId';

/**
 * GET/POST /api/visitor/gnr-routing — BRD §5: who gets notified when a GNR
 * of a movement type records inward (store / purchase / service dept).
 */
const schema = z.object({
  movementType: z.enum(['MATERIAL_INWARD', 'MATERIAL_OUTWARD', 'RETURNABLE', 'NON_RETURNABLE', 'SERVICE_REPAIR']),
  notifyEmpId: z.coerce.number().int().positive(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const data = await prisma.gNRNotificationRule.findMany({
    where: { companyId: scope.companyId, deletedAt: null },
    orderBy: [{ movementType: 'asc' }],
  });
  const empIds = [...new Set(data.map((r) => r.notifyEmpId))];
  const emps = await prisma.employee.findMany({
    where: { id: { in: empIds } },
    select: { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true },
  });
  const empName = new Map(emps.map((e) => [e.id, `${e.firstName} ${e.lastName} (${empId(e)})`]));
  return NextResponse.json({ data: data.map((r) => ({ ...r, notifyName: empName.get(r.notifyEmpId) ?? `#${r.notifyEmpId}` })) });
}

export async function POST(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const emp = await prisma.employee.findFirst({
    where: { id: parsed.data.notifyEmpId, companyId: scope.companyId, deletedAt: null },
    select: { id: true },
  });
  if (!emp) return NextResponse.json({ error: 'Notify employee not found in this company' }, { status: 400 });

  const record = await prisma.gNRNotificationRule.create({
    data: {
      companyId: scope.companyId,
      movementType: parsed.data.movementType,
      notifyEmpId: parsed.data.notifyEmpId,
      isActive: parsed.data.isActive ?? true,
    },
  });
  return NextResponse.json(record, { status: 201 });
}
