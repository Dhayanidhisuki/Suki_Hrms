/**
 * GET /api/masters/month-close — this company's Month Close desks and rules,
 *     plus the roles and people that can be put at a desk.
 * PUT /api/masters/month-close — save them. Desks are kept in the order sent;
 *     a desk left out is removed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';
import { DESK_KINDS } from '@/lib/monthClose/rules';
import { loadDesks, loadSettings } from '@/lib/monthClose/server';

const deskSchema = z.object({
  id: z.number().int().positive().nullable().optional(),
  name: z.string().trim().min(1, 'Desk name is required').max(60),
  kind: z.enum(DESK_KINDS),
  buttonLabel: z.string().trim().min(1, 'Button text is required').max(40),
  roleId: z.number().int().positive().nullable(),
  userId: z.number().int().positive().nullable(),
  dueDay: z.number().int().min(1).max(31).nullable(),
  isActive: z.boolean(),
});

const bodySchema = z
  .object({
    handOver: z.enum(['COMPANY', 'UNIT']),
    returnNeedsReason: z.boolean(),
    allowSamePerson: z.boolean(),
    desks: z.array(deskSchema).max(12, 'At most 12 desks'),
  })
  .superRefine((v, ctx) => {
    const names = v.desks.map((d) => d.name.toLowerCase());
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: 'Two desks have the same name', path: ['desks'] });
    if (v.desks.length && !v.desks.some((d) => d.isActive)) ctx.addIssue({ code: 'custom', message: 'At least one desk must be active', path: ['desks'] });
  });

async function people(companyId: number) {
  const [roles, users] = await Promise.all([
    prisma.role.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({
      where: { companyId, deletedAt: null, isActive: true, roleId: { not: null } },
      select: { id: true, email: true, roleId: true, employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
      orderBy: { email: 'asc' },
    }),
  ]);
  return {
    roles,
    people: users.map((u) => ({
      userId: u.id,
      roleId: u.roleId,
      label: u.employee ? `${`${u.employee.firstName} ${u.employee.lastName}`.trim()} (${empId(u.employee)})` : u.email,
    })),
  };
}

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const [desks, settings, options] = await Promise.all([loadDesks(scope.companyId), loadSettings(scope.companyId), people(scope.companyId)]);
  return NextResponse.json({ ...settings, desks, ...options });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const d = parsed.data;

  // Roles and people must be this company's own.
  const roleIds = [...new Set(d.desks.map((x) => x.roleId).filter((x): x is number => x !== null))];
  const userIds = [...new Set(d.desks.map((x) => x.userId).filter((x): x is number => x !== null))];
  const [roleCount, userCount, existing, settings] = await Promise.all([
    prisma.role.count({ where: { id: { in: roleIds }, companyId, deletedAt: null } }),
    prisma.user.count({ where: { id: { in: userIds }, companyId, deletedAt: null } }),
    prisma.monthCloseDesk.findMany({ where: { companyId }, select: { id: true } }),
    loadSettings(companyId),
  ]);
  if (roleCount !== roleIds.length || userCount !== userIds.length) {
    return NextResponse.json({ error: 'A desk names a role or person that is not in this company' }, { status: 400 });
  }
  const own = new Set(existing.map((e) => e.id));
  if (d.desks.some((x) => x.id && !own.has(x.id))) {
    return NextResponse.json({ error: 'A desk was changed by someone else — reload the page' }, { status: 409 });
  }
  if (d.handOver !== settings.handOver) {
    const open = await prisma.monthClosePart.findFirst({ where: { companyId, closed: false }, select: { year: true, month: true } });
    if (open) {
      return NextResponse.json(
        { error: `"Hand over" cannot be changed while ${String(open.month).padStart(2, '0')}/${open.year} is moving between desks. Close that month first.` },
        { status: 409 }
      );
    }
  }

  const keep = d.desks.map((x) => x.id).filter((x): x is number => !!x);
  await prisma.$transaction(async (tx) => {
    const rules = { handOver: d.handOver, returnNeedsReason: d.returnNeedsReason, allowSamePerson: d.allowSamePerson };
    await tx.monthCloseConfig.upsert({ where: { companyId }, create: { companyId, ...rules }, update: rules });
    await tx.monthCloseDesk.deleteMany({ where: { companyId, id: { notIn: keep } } });
    for (const [i, x] of d.desks.entries()) {
      const data = {
        stageOrder: i + 1, name: x.name, kind: x.kind, buttonLabel: x.buttonLabel,
        roleId: x.roleId, userId: x.userId, dueDay: x.dueDay, isActive: x.isActive,
      };
      if (x.id) await tx.monthCloseDesk.update({ where: { id: x.id }, data });
      else await tx.monthCloseDesk.create({ data: { companyId, ...data } });
    }
  });

  const [desks, saved] = await Promise.all([loadDesks(companyId), loadSettings(companyId)]);
  return NextResponse.json({ ...saved, desks });
}
