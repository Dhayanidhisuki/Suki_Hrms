/**
 * Prisma `salaryRevisions` filter for the salary revision in force during a
 * payroll month — not simply the employee's current one (effectiveTo: null).
 *
 * A report for a past month must show that month's salary structure: e.g. an
 * October register must not show a promotion that takes effect 1 November.
 * Picks the latest revision that started on or before the month's last day
 * and had not ended before the month's first day.
 *
 *   salaryRevisions: { ...revisionForMonth(year, month), select: { ... } }
 */
export function revisionForMonth(year: number, month: number) {
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
  return {
    where: {
      effectiveFrom: { lte: monthEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: monthStart } }],
    },
    orderBy: { effectiveFrom: 'desc' as const },
    take: 1,
  };
}
