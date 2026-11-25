/**
 * Emp ID numbering — Masters > Employee ID.
 *
 *   Emp ID (Employee.oldEmployeeCode) = <prefix><zero-padded number>
 *
 * Per company and off until HR turns it on: some companies issue their IDs on
 * the biometric device, in several series, and keep typing them. When it is on,
 * Add Employee and Recruitment give a new employee the next free
 * number unless HR types one. A number is free when no employee of the company
 * holds it, active or not, so the next number may be moved back to reuse one.
 *
 * Stored on EmployeeCodePolicy beside the Reference ID series (codePolicy.ts),
 * whose row lock also covers this one.
 */

import { prisma } from '@/lib/prisma';
import { getOrCreateCodePolicy, lockPolicyRow, type Db } from './codePolicy';

export interface EmpIdPolicy {
  auto: boolean;
  prefix: string;
  width: number;
  next: number;
  /** false = never saved; the values are read off the Emp IDs in use. */
  saved: boolean;
}

/** The width is a minimum and never truncates (E1000 at width 3). */
export function formatEmpId(prefix: string, width: number, n: number): string {
  return `${prefix}${String(n).padStart(width, '0')}`;
}

/** The largest series among the Emp IDs in use, and one past its highest number. */
export function deriveEmpIdSeries(codes: Array<string | null>): { prefix: string; width: number; next: number } {
  const series = new Map<string, { prefix: string; width: number; count: number; max: number }>();
  for (const code of codes) {
    const m = /^(.*?)(\d+)$/.exec((code ?? '').trim());
    if (!m || m[1].length > 10) continue;
    const key = m[1].toUpperCase();
    const s = series.get(key) ?? { prefix: key, width: m[2].length, count: 0, max: 0 };
    s.count += 1;
    s.width = Math.min(s.width, m[2].length);
    s.max = Math.max(s.max, Number(m[2]));
    series.set(key, s);
  }
  const best = [...series.values()].sort((a, b) => b.count - a.count || b.max - a.max)[0];
  return best ? { prefix: best.prefix, width: best.width, next: best.max + 1 } : { prefix: 'E', width: 3, next: 1 };
}

/** The first number from `next` that nobody holds. */
export function firstFree(p: { prefix: string; width: number; next: number }, used: Set<string>): number {
  for (let n = p.next; n < p.next + 100_000; n++) if (!used.has(formatEmpId(p.prefix, p.width, n).toUpperCase())) return n;
  throw new Error('No free Emp ID in this series — check Masters > Employee ID');
}

async function usedEmpIds(companyId: number, db: Db): Promise<{ codes: string[]; used: Set<string> }> {
  const rows = await db.employee.findMany({ where: { companyId, deletedAt: null, oldEmployeeCode: { not: null } }, select: { oldEmployeeCode: true } });
  const codes = rows.map((r) => r.oldEmployeeCode?.trim() ?? '').filter(Boolean);
  return { codes, used: new Set(codes.map((c) => c.toUpperCase())) };
}

export async function getEmpIdPolicy(companyId: number, db: Db = prisma): Promise<EmpIdPolicy & { nextEmpId: string }> {
  await getOrCreateCodePolicy(companyId, db);
  const row = await db.employeeCodePolicy.findUniqueOrThrow({ where: { companyId } });
  const { codes, used } = await usedEmpIds(companyId, db);
  const series = row.empIdPrefix === null ? deriveEmpIdSeries(codes) : { prefix: row.empIdPrefix, width: row.empIdWidth, next: row.empIdNext };
  const n = firstFree(series, used);
  return { auto: row.empIdAuto && row.empIdPrefix !== null, ...series, saved: row.empIdPrefix !== null, nextEmpId: formatEmpId(series.prefix, series.width, n) };
}

/** What a series that is not saved yet would give next. */
export async function previewEmpId(companyId: number, series: { prefix: string; width: number; next: number }): Promise<string> {
  const s = { ...series, prefix: series.prefix.toUpperCase() };
  return formatEmpId(s.prefix, s.width, firstFree(s, (await usedEmpIds(companyId, prisma)).used));
}

/**
 * The next Emp ID, or null when the company types its own. Call inside the
 * transaction that creates the employee, so the number is used only on commit.
 */
export async function allocateEmpId(companyId: number, db: Db): Promise<string | null> {
  await getOrCreateCodePolicy(companyId, db);
  await lockPolicyRow(companyId, db);
  const row = await db.employeeCodePolicy.findUnique({ where: { companyId } });
  if (!row?.empIdAuto || row.empIdPrefix === null) return null;
  const series = { prefix: row.empIdPrefix, width: row.empIdWidth, next: row.empIdNext };
  const n = firstFree(series, (await usedEmpIds(companyId, db)).used);
  await db.employeeCodePolicy.update({ where: { companyId }, data: { empIdNext: n + 1 } });
  return formatEmpId(series.prefix, series.width, n);
}

/** Why an Emp ID cannot be given to this employee, or null when it is free. */
export async function empIdTakenMessage(companyId: number, code: string, exceptEmployeeId?: number): Promise<string | null> {
  const holder = await prisma.employee.findFirst({
    where: { companyId, deletedAt: null, oldEmployeeCode: code.trim(), ...(exceptEmployeeId ? { NOT: { id: exceptEmployeeId } } : {}) },
    select: { firstName: true, lastName: true, isActive: true },
  });
  if (!holder) return null;
  return `Emp ID ${code.trim()} is already used by ${`${holder.firstName} ${holder.lastName}`.trim()}${holder.isActive ? '' : ' (inactive)'}`;
}

export async function saveEmpIdPolicy(companyId: number, p: { auto: boolean; prefix: string; width: number; next: number }, db: Db = prisma): Promise<void> {
  await getOrCreateCodePolicy(companyId, db);
  await db.employeeCodePolicy.update({
    where: { companyId },
    data: { empIdAuto: p.auto, empIdPrefix: p.prefix.toUpperCase(), empIdWidth: p.width, empIdNext: p.next },
  });
}
