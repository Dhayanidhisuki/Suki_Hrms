/**
 * CC / BCC for a mail trigger, as set in Masters → Mail Templates: typed
 * addresses plus employees picked from the company. An employee's official
 * email (their job record) is read when the mail is sent; with none, their
 * login email is used; with neither, they are skipped.
 */

import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';

export const parseIds = (v: string | null | undefined): number[] =>
  [...new Set((v ?? '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0))];

export const joinIds = (ids: number[] | undefined | null): string | null => {
  const clean = [...new Set((ids ?? []).filter((n) => Number.isInteger(n) && n > 0))];
  return clean.length ? clean.join(',') : null;
};

export interface CopyEmployee { id: number; name: string; code: string; email: string | null }

/** The company's employees by id, with the address a mail would use. */
export async function copyEmployees(companyId: number, ids: number[]): Promise<CopyEmployee[]> {
  if (!ids.length) return [];
  const rows = await prisma.employee.findMany({
    where: { id: { in: ids }, companyId, deletedAt: null },
    select: {
      id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true,
      user: { select: { email: true } },
      jobInfos: { orderBy: { id: 'desc' }, take: 1, select: { officialEmail: true } },
    },
  });
  const byId = new Map(rows.map((e) => [e.id, e]));
  return ids
    .map((id) => byId.get(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
      code: empId(e),
      email: e.jobInfos[0]?.officialEmail?.trim() || e.user?.email?.trim() || null,
    }));
}

/** Typed addresses + the employees' addresses, de-duplicated, as one "a, b" list (or undefined). */
export async function resolveCopy(companyId: number | null, typed: string | null | undefined, employeeIds: string | null | undefined): Promise<string | undefined> {
  const out = new Map<string, string>();
  for (const a of (typed ?? '').split(',').map((s) => s.trim()).filter(Boolean)) out.set(a.toLowerCase(), a);
  if (companyId != null) {
    for (const e of await copyEmployees(companyId, parseIds(employeeIds))) {
      if (e.email) out.set(e.email.toLowerCase(), e.email);
    }
  }
  return out.size ? [...out.values()].join(', ') : undefined;
}
