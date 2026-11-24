/** Month Close — database side (rules.ts holds the rules). Server only. */

import { NextResponse, type NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { payStage } from '@/lib/payroll/payStage';
import type { SalaryCycle } from '@/lib/salaryCycle';
import { deskCheck, type Desk, type GuardedAction, type PartStats, type Person } from './rules';

/** unitKey of a part: the whole company, or an employee group with no unit. */
export const WHOLE_COMPANY = 0;
export const NO_UNIT = -1;

/** The Month Close tables may not exist yet where the code is deployed before the migration. */
function tableMissing(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022');
}

export async function loadDesks(companyId: number): Promise<Desk[]> {
  try {
    return await prisma.monthCloseDesk.findMany({ where: { companyId }, orderBy: [{ stageOrder: 'asc' }, { id: 'asc' }] });
  } catch (err) {
    if (tableMissing(err)) return [];
    throw err;
  }
}

export interface MonthCloseSettings {
  handOver: 'COMPANY' | 'UNIT';
  returnNeedsReason: boolean;
  allowSamePerson: boolean;
}

export const DEFAULT_SETTINGS: MonthCloseSettings = { handOver: 'COMPANY', returnNeedsReason: true, allowSamePerson: true };

export async function loadSettings(companyId: number): Promise<MonthCloseSettings> {
  try {
    const row = await prisma.monthCloseConfig.findUnique({ where: { companyId } });
    if (!row) return DEFAULT_SETTINGS;
    return { handOver: row.handOver === 'UNIT' ? 'UNIT' : 'COMPANY', returnNeedsReason: row.returnNeedsReason, allowSamePerson: row.allowSamePerson };
  } catch (err) {
    if (tableMissing(err)) return DEFAULT_SETTINGS;
    throw err;
  }
}

export function personOf(request: NextRequest): Person {
  return { userId: Number(request.headers.get('x-user-id')) || 0, roleId: Number(request.headers.get('x-role-id')) || null };
}

/**
 * For the routes that do a desk's work: a 403 naming the desk when the company
 * has one for this action and the caller does not work there, else null.
 * No desks set up = null, so every company works as before until it does.
 */
export async function checkDesk(request: NextRequest, companyId: number, action: GuardedAction): Promise<NextResponse | null> {
  const check = deskCheck(await loadDesks(companyId), action, personOf(request));
  if (!check || check.allowed) return null;
  return NextResponse.json(
    { error: `Only the ${check.names.join(' / ')} desk can do this (Masters > Payroll Settings > Month Close).` },
    { status: 403 }
  );
}

export interface PartEmployees {
  unitKey: number;
  name: string;
  employeeIds: number[];
}

/** The parts of a month: the whole company, or one per unit. */
export async function loadParts(companyId: number, handOver: 'COMPANY' | 'UNIT'): Promise<PartEmployees[]> {
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, isActive: true },
    select: { id: true, jobInfos: { where: { effectiveTo: null }, take: 1, orderBy: { effectiveFrom: 'desc' }, select: { unit: { select: { id: true, name: true } } } } },
  });
  if (handOver === 'COMPANY') return [{ unitKey: WHOLE_COMPANY, name: 'All employees', employeeIds: employees.map((e) => e.id) }];
  const byUnit = new Map<number, PartEmployees>();
  for (const e of employees) {
    const unit = e.jobInfos[0]?.unit;
    const key = unit?.id ?? NO_UNIT;
    const part = byUnit.get(key) ?? { unitKey: key, name: unit?.name ?? 'No unit', employeeIds: [] };
    part.employeeIds.push(e.id);
    byUnit.set(key, part);
  }
  return [...byUnit.values()].sort((a, b) => (a.unitKey === NO_UNIT ? 1 : b.unitKey === NO_UNIT ? -1 : a.name.localeCompare(b.name)));
}

/** Counts behind the gates, for every part in one pass. */
export async function loadStats(companyId: number, cycle: SalaryCycle, parts: PartEmployees[]): Promise<Map<number, PartStats>> {
  const [summaries, missing, run] = await Promise.all([
    prisma.monthlyAttendanceSummary.findMany({
      where: { year: cycle.year, month: cycle.month, employee: { companyId } },
      select: { employeeId: true, status: true, verifiedAt: true },
    }),
    prisma.dailyAttendance.groupBy({
      by: ['employeeId'],
      where: { employee: { companyId }, date: { gte: cycle.start, lt: cycle.endExclusive }, status: 'MissingPunch' },
      _count: { _all: true },
    }),
    prisma.payrollRun.findFirst({
      where: { companyId, year: cycle.year, month: cycle.month },
      select: { status: true, lines: { select: { employeeId: true, status: true, payStatus: true, circulatedAt: true } } },
    }),
  ]);
  const summaryOf = new Map(summaries.map((s) => [s.employeeId, s]));
  const missingOf = new Map(missing.map((m) => [m.employeeId, m._count._all]));
  const lineOf = new Map((run?.lines ?? []).map((l) => [l.employeeId, l]));

  const out = new Map<number, PartStats>();
  for (const part of parts) {
    const s: PartStats = {
      employees: part.employeeIds.length, notFinalised: 0, notVerified: 0, notFrozen: 0, notPushed: 0, missingPunches: 0,
      runStatus: run?.status ?? null, pending: 0, inProgress: 0, onHold: 0, credited: 0, notCirculated: 0,
    };
    for (const id of part.employeeIds) {
      const sum = summaryOf.get(id);
      const status = sum?.status ?? 'OPEN';
      if (status === 'OPEN') s.notFinalised += 1;
      if (!sum?.verifiedAt) s.notVerified += 1;
      if (status !== 'FROZEN' && status !== 'READY_FOR_PAYROLL') s.notFrozen += 1;
      if (status !== 'READY_FOR_PAYROLL') s.notPushed += 1;
      s.missingPunches += missingOf.get(id) ?? 0;
      const line = lineOf.get(id);
      if (!line) continue;
      const stage = payStage(line);
      if (stage === 'PENDING') s.pending += 1;
      else if (stage === 'IN_PROGRESS') s.inProgress += 1;
      else if (stage === 'CREDITED') {
        s.credited += 1;
        if (!line.circulatedAt) s.notCirculated += 1;
      } else s.onHold += 1;
    }
    out.set(part.unitKey, s);
  }
  return out;
}
