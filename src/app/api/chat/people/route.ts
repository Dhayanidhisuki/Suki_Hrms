/**
 * GET /api/chat/people — everyone in the company who can be chatted with:
 * active employees that have a login, plus HR / Admin logins without an
 * employee record. `isMyReport` marks the caller's direct reports so the
 * member picker can offer "my team" first.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { describeUsers, getChatActor } from '@/lib/chat';

export async function GET(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;

  const [employees, users] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId: actor.companyId, deletedAt: null, isActive: true, userId: { not: null } },
      select: { userId: true, reportingManagerId: true },
    }),
    prisma.user.findMany({
      where: { companyId: actor.companyId, deletedAt: null, isActive: true, employee: null },
      select: { id: true },
    }),
  ]);
  const ids = [...employees.map((e) => e.userId!), ...users.map((u) => u.id)].filter((id) => id !== actor.userId);
  const people = await describeUsers(actor.companyId, ids);
  const myReports = new Set(employees.filter((e) => actor.employeeId && e.reportingManagerId === actor.employeeId).map((e) => e.userId!));

  // Logins without an employee record only count when they are HR-side.
  const data = ids
    .map((id) => people.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p && (p.employeeId != null || p.isHr))
    .map((p) => ({ ...p, isMyReport: myReports.has(p.userId) }))
    .sort((a, b) => Number(b.isMyReport) - Number(a.isMyReport) || a.name.localeCompare(b.name));
  return NextResponse.json({ data });
}
