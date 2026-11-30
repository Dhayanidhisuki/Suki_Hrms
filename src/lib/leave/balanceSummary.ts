/**
 * Leave balance per employee, as one line ("CL: 3 · SL: 2.5"; screens show one
 * type per line) and a total —
 * the Leave balance column on Daily / Monthly Attendance and in their bulk
 * upload sheets. Same figures as Leave Entry: closing balance of each active
 * paid leave type for the year, comp-off from its own balance.
 */

import { prisma } from '@/lib/prisma';
import { leaveShortName } from '@/lib/leave/leaveNames';

export interface LeaveBalanceLine {
  total: number;
  /** "CL: 3 · SL: 2.5"; "0" when the employee has no balance yet. */
  text: string;
}

const days = (n: number) => String(Math.round(n * 100) / 100);

/** Empty map when no leave types are set up (the column then shows a dash). */
export async function loadLeaveBalances(employeeIds: number[], year: number): Promise<Map<number, LeaveBalanceLine>> {
  const out = new Map<number, LeaveBalanceLine>();
  if (!employeeIds.length) return out;
  const types = await prisma.leaveMaster.findMany({
    where: { isActive: true, deletedAt: null, isPaid: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  if (!types.length) return out;
  const hasCompOff = types.some((t) => t.code === 'COMPOFF');
  const [balances, compOff] = await Promise.all([
    prisma.leaveBalance.findMany({
      where: { year, employeeId: { in: employeeIds }, leaveMasterId: { in: types.map((t) => t.id) } },
      select: { employeeId: true, leaveMasterId: true, closingBalance: true },
    }),
    hasCompOff
      ? prisma.compOffBalance.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, balance: true } })
      : Promise.resolve([]),
  ]);
  const byKey = new Map(balances.map((b) => [`${b.employeeId}|${b.leaveMasterId}`, Number(b.closingBalance)]));
  const compOffOf = new Map(compOff.map((c) => [c.employeeId, Number(c.balance)]));
  for (const id of employeeIds) {
    const parts: string[] = [];
    let total = 0;
    for (const t of types) {
      const v = t.code === 'COMPOFF' ? compOffOf.get(id) : byKey.get(`${id}|${t.id}`);
      if (v === undefined) continue;
      total += v;
      parts.push(`${leaveShortName(t)}: ${days(v)}`);
    }
    out.set(id, { total: Math.round(total * 100) / 100, text: parts.join(' · ') || '0' });
  }
  return out;
}
