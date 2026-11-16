/**
 * Sub-department vacancy (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 1):
 *
 *   vacant = sanctioned − active employees − open places in job openings
 *   open places (per opening) = opening count − applicants already converted
 *
 * Only openings that name a sub-department count — every opening created
 * before this feature has none and stays out (decision 3, 2026-11-13).
 * A blank sanctioned headcount means "not planned": no vacancy, no opening.
 */

import { prisma } from '@/lib/prisma';
import { currentHeadcounts } from '@/lib/master-headcount';

/** Job opening statuses that still hold places. */
export const LIVE_OPENING_STATUSES = ['Draft', 'Open', 'Pending', 'OnHold'];

export interface VacancyRow {
  subDepartmentId: number;
  sanctioned: number | null;
  active: number;
  inHiring: number;
  vacant: number;
  /** Employees above the sanctioned headcount (headcount reduced below strength). */
  excess: number;
}

export function computeVacancy(input: { subDepartmentId: number; sanctioned: number | null; active: number; openings: { vacancies: number; converted: number }[] }): VacancyRow {
  const inHiring = input.openings.reduce((s, o) => s + Math.max(0, o.vacancies - o.converted), 0);
  if (input.sanctioned == null) {
    return { subDepartmentId: input.subDepartmentId, sanctioned: null, active: input.active, inHiring, vacant: 0, excess: 0 };
  }
  const room = input.sanctioned - input.active - inHiring;
  return {
    subDepartmentId: input.subDepartmentId,
    sanctioned: input.sanctioned,
    active: input.active,
    inHiring,
    vacant: Math.max(0, room),
    excess: Math.max(0, input.active - input.sanctioned),
  };
}

/**
 * Vacancy for the given sub-departments (all live ones when omitted). The
 * master is global but employees and openings belong to a company: pass
 * `companyId` to count only that company's (same rule as the master's
 * "current headcount" — src/lib/master-headcount.ts).
 */
export async function getVacancies(subDepartmentIds?: number[], companyId?: number): Promise<Map<number, VacancyRow>> {
  const subDepts = await prisma.subDepartment.findMany({
    where: { deletedAt: null, ...(subDepartmentIds ? { id: { in: subDepartmentIds } } : {}) },
    select: { id: true, sanctionedHeadcount: true },
  });
  const ids = subDepts.map((s) => s.id);
  if (ids.length === 0) return new Map();

  const [activeBy, openings] = await Promise.all([
    currentHeadcounts('subDepartmentId', companyId),
    prisma.jobPosting.findMany({
      where: {
        subDepartmentId: { in: ids },
        deletedAt: null,
        status: { in: LIVE_OPENING_STATUSES },
        ...(companyId != null ? { companyId } : {}),
      },
      select: { subDepartmentId: true, vacancies: true, _count: { select: { candidates: { where: { convertedEmployeeId: { not: null } } } } } },
    }),
  ]);

  const out = new Map<number, VacancyRow>();
  for (const s of subDepts) {
    out.set(
      s.id,
      computeVacancy({
        subDepartmentId: s.id,
        sanctioned: s.sanctionedHeadcount,
        active: activeBy.get(s.id) ?? 0,
        openings: openings.filter((o) => o.subDepartmentId === s.id).map((o) => ({ vacancies: o.vacancies, converted: o._count.candidates })),
      })
    );
  }
  return out;
}

export async function getVacancy(subDepartmentId: number, companyId?: number): Promise<VacancyRow | null> {
  return (await getVacancies([subDepartmentId], companyId)).get(subDepartmentId) ?? null;
}
