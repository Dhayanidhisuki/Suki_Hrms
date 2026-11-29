/**
 * Limit / balance usage shown next to each request on the approval screens
 * (Leave, Permission; Mis-punch has its own in mispunchUsage.ts). Batched per
 * queue: a handful of queries, whatever the number of requests.
 */

import { prisma } from './prisma';
import { cycleOf, cycleLabel } from './salaryCycle';
import { cycleRuleForCompany } from './salaryCycleDb';
import { getFreeHoursPerMonth } from './permissionPolicy';
import { effectivePermissionHours } from './permissionUsage';
import { leaveShortName } from './leave/leaveNames';

/** Same shape as the approval screens' QuotaUsage (components/approvals/QuotaUsage). */
export interface QuotaUsage {
  unit: string;
  limit: number | null;
  availed: number;
  pending: number;
  left: number | null;
  period?: string;
}

const PENDING = ['pending_manager', 'pending_hr'];
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Permission: the month's free hours against approved (hours actually used
 * once settled) and pending hours, per employee and salary month.
 */
export async function attachPermissionUsage<T extends { employeeId: number; date: Date }>(companyId: number, rows: T[]): Promise<(T & { usage: QuotaUsage })[]> {
  if (rows.length === 0) return [];
  const [rule, free] = await Promise.all([cycleRuleForCompany(companyId), getFreeHoursPerMonth(companyId)]);
  const cycles = rows.map((r) => cycleOf(r.date, rule));
  const from = new Date(Math.min(...cycles.map((c) => c.start.getTime())));
  const to = new Date(Math.max(...cycles.map((c) => c.endExclusive.getTime())));
  const all = await prisma.permissionRequest.findMany({
    where: { employeeId: { in: [...new Set(rows.map((r) => r.employeeId))] }, date: { gte: from, lt: to }, status: { in: [...PENDING, 'approved'] } },
    select: { employeeId: true, date: true, status: true, hours: true, usedHours: true },
  });
  return rows.map((row, i) => {
    const c = cycles[i];
    const mine = all.filter((p) => p.employeeId === row.employeeId && p.date >= c.start && p.date < c.endExclusive);
    const availed = r2(mine.filter((p) => p.status === 'approved').reduce((s, p) => s + effectivePermissionHours(p), 0));
    const pending = r2(mine.filter((p) => p.status !== 'approved').reduce((s, p) => s + Number(p.hours), 0));
    return { ...row, usage: { unit: 'h', limit: free, availed, pending, left: r2(free - availed - pending), period: cycleLabel(c) } };
  });
}

/**
 * Leave: the leave type's balance for the year of the leave. Paid types:
 * limit = closing + availed (granted so far), left = closing − pending (this
 * one included) — a negative left is a request the balance can't cover.
 * Comp-off reads its own balance. Unpaid types have no balance: counts only.
 */
export async function attachLeaveUsage<
  T extends { employeeId: number; leaveMasterId: number; fromDate: Date; leaveMaster?: { code: string } | null },
>(rows: T[]): Promise<(T & { usage: QuotaUsage | null })[]> {
  if (rows.length === 0) return [];
  const employeeIds = [...new Set(rows.map((r) => r.employeeId))];
  const masterIds = [...new Set(rows.map((r) => r.leaveMasterId))];
  const years = [...new Set(rows.map((r) => r.fromDate.getUTCFullYear()))];
  const [masters, balances, compOff, apps] = await Promise.all([
    prisma.leaveMaster.findMany({ where: { id: { in: masterIds } }, select: { id: true, code: true, name: true, isPaid: true } }),
    prisma.leaveBalance.findMany({
      where: { employeeId: { in: employeeIds }, leaveMasterId: { in: masterIds }, year: { in: years } },
      select: { employeeId: true, leaveMasterId: true, year: true, closingBalance: true, availed: true },
    }),
    prisma.compOffBalance.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, balance: true } }),
    prisma.leaveApplication.findMany({
      where: {
        employeeId: { in: employeeIds },
        leaveMasterId: { in: masterIds },
        status: { in: [...PENDING, 'approved'] },
        fromDate: { gte: new Date(Date.UTC(Math.min(...years), 0, 1)), lt: new Date(Date.UTC(Math.max(...years) + 1, 0, 1)) },
      },
      select: { employeeId: true, leaveMasterId: true, fromDate: true, status: true, numberOfDays: true },
    }),
  ]);
  const masterById = new Map(masters.map((m) => [m.id, m]));
  return rows.map((row) => {
    const master = masterById.get(row.leaveMasterId);
    const year = row.fromDate.getUTCFullYear();
    const same = apps.filter((a) => a.employeeId === row.employeeId && a.leaveMasterId === row.leaveMasterId && a.fromDate.getUTCFullYear() === year);
    const pending = r2(same.filter((a) => a.status !== 'approved').reduce((s, a) => s + Number(a.numberOfDays), 0));
    const approvedDays = r2(same.filter((a) => a.status === 'approved').reduce((s, a) => s + Number(a.numberOfDays), 0));
    // The short name (CL, LOP), never a Leave Master code like LT01.
    const period = `${master ? leaveShortName(master) : row.leaveMaster ? leaveShortName(row.leaveMaster) : 'Leave'} ${year}`;
    if (!master) return { ...row, usage: null };
    if (master.code === 'COMPOFF') {
      const balance = Number(compOff.find((c) => c.employeeId === row.employeeId)?.balance ?? 0);
      return { ...row, usage: { unit: 'days', limit: r2(balance + approvedDays), availed: approvedDays, pending, left: r2(balance - pending), period } };
    }
    if (!master.isPaid) return { ...row, usage: { unit: 'days', limit: null, availed: approvedDays, pending, left: null, period } };
    const b = balances.find((x) => x.employeeId === row.employeeId && x.leaveMasterId === row.leaveMasterId && x.year === year);
    const closing = Number(b?.closingBalance ?? 0);
    const availed = Number(b?.availed ?? approvedDays);
    return { ...row, usage: { unit: 'days', limit: r2(closing + availed), availed: r2(availed), pending, left: r2(closing - pending), period } };
  });
}
