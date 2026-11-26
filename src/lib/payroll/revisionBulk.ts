/**
 * Checks Salary Revision bulk-upload rows against live data (2026-11-26).
 * Used by POST /api/payroll/revisions/bulk/check (the review grid) and again by
 * POST /api/payroll/revisions/bulk right before anything is created, so a row
 * edited in the browser can never skip a check. Saves nothing.
 */

import { prisma } from '@/lib/prisma';
import { arrearMonths, arrearTotals } from '@/lib/arrearCalculation';
import { flowStatuses } from '@/lib/approvalFlowAccess';
import { REVISION_PENDING_STATUSES } from '@/lib/salaryRevisionChain';
import { revisionFigures, splitRevisedComponents, earningsTotal, type SplitRow } from './revisionSplit';
import {
  FUTURE_MONTHS_WARNING,
  HIGH_INCREMENT_PERCENT,
  REVISION_TYPES,
  type ArrearEstimate,
  type BulkRowInput,
  type BulkRowResult,
} from './revisionBulkTypes';

/**
 * A revision in one of these blocks another one for the same employee.
 * SUBMITTED is the status from before the approval chain (older rows still hold it).
 */
export const OPEN_REVISION_STATUSES = ['DRAFT', 'SUBMITTED', ...REVISION_PENDING_STATUSES, 'HOLD'];
const RUN_DONE = ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'];
const LEFT_STATUSES = ['terminated', 'resigned', 'exited', 'separated', 'inactive'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const ddmmyyyy = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
const statusText = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const codeKey = (s: string) => s.trim().toUpperCase();
const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Run `fn` over `items`, `limit` at a time. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export async function checkRevisionRows(
  companyId: number,
  rows: BulkRowInput[],
  opts: { arrear?: boolean } = {},
): Promise<{ results: BulkRowResult[]; flowOnHold: boolean }> {
  const codes = [...new Set(rows.map((r) => r.empId.trim()).filter(Boolean))];

  const employees = codes.length
    ? await prisma.employee.findMany({
        where: { companyId, deletedAt: null, OR: [{ oldEmployeeCode: { in: codes } }, { employeeCode: { in: codes } }] },
        select: {
          id: true,
          employeeCode: true,
          oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          isActive: true,
          status: true,
          lifecycleState: true,
          jobInfos: {
            where: { effectiveTo: null },
            select: { department: { select: { name: true } }, designation: { select: { name: true } } },
            take: 1,
          },
        },
      })
    : [];
  // Emp ID is the old employee code; the system code also matches when nobody uses it as an Emp ID.
  const byCode = new Map<string, (typeof employees)[number]>();
  for (const e of employees) if (e.oldEmployeeCode) byCode.set(codeKey(e.oldEmployeeCode), e);
  for (const e of employees) if (!byCode.has(codeKey(e.employeeCode))) byCode.set(codeKey(e.employeeCode), e);
  const ids = employees.map((e) => e.id);

  const [salaries, open, splitRules, runs, flows] = await Promise.all([
    ids.length
      ? prisma.employeeSalaryRevision.findMany({
          where: { employeeId: { in: ids }, effectiveTo: null },
          include: {
            components: {
              include: { salaryComponent: { select: { name: true, type: true, grossTier: true, includeInGross: true } } },
            },
          },
        })
      : [],
    ids.length
      ? prisma.salaryRevisionRequest.findMany({
          where: { companyId, employeeId: { in: ids }, status: { in: OPEN_REVISION_STATUSES } },
          select: { employeeId: true, status: true, effectiveFrom: true },
        })
      : [],
    prisma.grossSplitRule.findMany({
      where: { companyId, isActive: true, percentOfGross: { gt: 0 } },
      select: { salaryComponentId: true, percentOfGross: true, salaryComponent: { select: { name: true } } },
    }),
    prisma.payrollRun.findMany({ where: { companyId, status: { in: RUN_DONE } }, select: { year: true, month: true } }),
    flowStatuses(companyId),
  ]);
  const salaryBy = new Map(salaries.map((s) => [s.employeeId, s]));
  const openBy = new Map(open.map((o) => [o.employeeId, o]));
  const splitPercents = Object.fromEntries(splitRules.map((r) => [r.salaryComponentId, Number(r.percentOfGross)]));
  const splitNames = Object.fromEntries(splitRules.map((r) => [r.salaryComponentId, r.salaryComponent.name]));
  const latestRun = runs.reduce((m, r) => Math.max(m, r.year * 12 + r.month - 1), -1);

  const seen = new Map<string, number>();
  for (const r of rows) seen.set(codeKey(r.empId), (seen.get(codeKey(r.empId)) ?? 0) + 1);

  const today = new Date();
  const futureLimit = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + FUTURE_MONTHS_WARNING, today.getUTCDate());

  const needArrear: { index: number; employeeId: number; effectiveFrom: Date; revisedGross: number }[] = [];

  const results: BulkRowResult[] = rows.map((row, index) => {
    const errors: string[] = [...(row.readErrors ?? [])];
    const warnings: string[] = [];
    const notes: string[] = [];
    const emp = row.empId.trim() ? byCode.get(codeKey(row.empId)) : undefined;
    const base: BulkRowResult = {
      key: row.key,
      employeeId: emp?.id ?? null,
      employeeCode: emp ? (emp.oldEmployeeCode ?? emp.employeeCode) : row.empId,
      employeeName: emp ? `${emp.firstName} ${emp.lastName ?? ''}`.trim() : (row.name ?? ''),
      department: emp?.jobInfos[0]?.department?.name ?? '',
      designation: emp?.jobInfos[0]?.designation?.name ?? '',
      currentGross: null,
      revisedGross: null,
      incrementAmount: null,
      incrementPercent: null,
      components: [],
      arrear: null,
      errors,
      warnings,
      notes,
    };

    if (!row.empId.trim()) {
      errors.push('Emp ID is blank');
      return base;
    }
    if (!emp) {
      errors.push(`Emp ID ${row.empId} is not an employee of this company`);
      return base;
    }
    if ((seen.get(codeKey(row.empId)) ?? 0) > 1) errors.push(`Emp ID ${row.empId} is in the file more than once`);
    if (!emp.isActive || LEFT_STATUSES.includes(emp.status.toLowerCase()) || emp.lifecycleState === 'SEPARATED') {
      errors.push('Employee has left or is inactive');
    }
    const pending = openBy.get(emp.id);
    if (pending) {
      errors.push(`Already has a revision ${statusText(pending.status)} (effective ${ddmmyyyy(pending.effectiveFrom)}). Finish or cancel that one first.`);
    }
    if (row.name && nameKey(row.name) && !nameKey(base.employeeName).includes(nameKey(row.name)) && !nameKey(row.name).includes(nameKey(base.employeeName))) {
      warnings.push(`Name in the file (${row.name}) does not match ${row.empId} (${base.employeeName})`);
    }

    const salary = salaryBy.get(emp.id);
    if (!salary) {
      errors.push('No current salary structure to revise');
      return base;
    }
    const currentGross = Number(salary.grossSalary);
    base.currentGross = currentGross;
    if (row.fileCurrentGross != null && Math.abs(row.fileCurrentGross - currentGross) > 0.5) {
      warnings.push(`Current gross changed since the template was downloaded (${inr(row.fileCurrentGross)} → ${inr(currentGross)})`);
    }

    if (!row.revisionType) {
      if (!row.readErrors?.some((e) => e.startsWith('Revision Type'))) errors.push('Pick a revision type');
    } else if (!REVISION_TYPES.some((t) => t.code === row.revisionType)) errors.push(`Revision type ${row.revisionType} is not valid`);

    let effective: Date | null = null;
    if (!row.effectiveFrom) {
      if (!row.readErrors?.some((e) => e.startsWith('Effective From'))) errors.push('Effective From is blank');
    } else {
      effective = new Date(`${row.effectiveFrom}T00:00:00.000Z`);
      if (Number.isNaN(effective.getTime())) {
        errors.push('Effective From is not a date');
        effective = null;
      } else if (effective <= salary.effectiveFrom) {
        errors.push(`Effective From must be after the current salary's start (${ddmmyyyy(salary.effectiveFrom)})`);
      } else if (effective.getTime() > futureLimit) {
        warnings.push(`Effective From is more than ${FUTURE_MONTHS_WARNING} months ahead`);
      }
    }

    if (row.method === null || row.value === null || Number.isNaN(row.value)) {
      if (!row.readErrors?.length) errors.push('Fill one of Increment %, Increment Amount or Revised Gross');
      return base;
    }
    const fig = revisionFigures(row.method, row.value, currentGross);
    base.revisedGross = fig.revisedGross;
    base.incrementAmount = fig.incrementAmount;
    base.incrementPercent = fig.incrementPercent;
    if (fig.revisedGross <= 0) {
      errors.push('Revised gross must be more than zero');
      return base;
    }
    if (fig.revisedGross < currentGross) warnings.push(`Salary goes down by ${inr(currentGross - fig.revisedGross)}`);
    else if (fig.revisedGross === currentGross) warnings.push('No change in salary');
    else if (fig.incrementPercent > HIGH_INCREMENT_PERCENT) warnings.push(`Increment is above ${HIGH_INCREMENT_PERCENT}% (${fig.incrementPercent}%)`);

    const current = salary.components.map((c) => ({
      salaryComponentId: c.salaryComponentId,
      amount: Number(c.amount),
      name: c.salaryComponent.name,
      type: c.salaryComponent.type,
      inGross: c.salaryComponent.type === 'earning' && c.salaryComponent.includeInGross !== false && c.salaryComponent.grossTier !== 'NON_PAYROLL',
    }));
    const auto = splitRevisedComponents(current, currentGross, fig.revisedGross, splitPercents, splitNames);
    let components: SplitRow[] = auto;
    if (row.components?.length) {
      const byId = new Map(auto.map((a) => [a.salaryComponentId, a]));
      const unknown = row.components.filter((c) => !byId.has(c.salaryComponentId));
      if (unknown.length) errors.push('Edited components do not belong to this employee');
      components = auto.map((a) => {
        const edited = row.components!.find((c) => c.salaryComponentId === a.salaryComponentId);
        return edited ? { ...a, revisedAmount: edited.revisedAmount } : a;
      });
      if (components.some((c) => c.revisedAmount < 0 || !Number.isFinite(c.revisedAmount))) errors.push('A component amount is below zero');
      const total = earningsTotal(components);
      if (components.some((c) => c.isEarning) && Math.abs(total - fig.revisedGross) > 1) {
        errors.push(`Components add up to ${inr(total)}, revised gross is ${inr(fig.revisedGross)}`);
      }
    }
    base.components = components;

    if (effective && latestRun >= effective.getUTCFullYear() * 12 + effective.getUTCMonth() && !errors.length) {
      needArrear.push({ index, employeeId: emp.id, effectiveFrom: effective, revisedGross: fig.revisedGross });
    }
    return base;
  });

  if (opts.arrear !== false && needArrear.length) {
    // 3 at a time: each estimate runs up to 3 queries at once, and the pool is ~13.
    const estimates = await mapLimit(needArrear, 3, async (n) => {
      const months = await arrearMonths({ companyId, employeeId: n.employeeId, effectiveFrom: n.effectiveFrom, revisedGross: n.revisedGross });
      if (!months.length) return null;
      const first = months[0];
      const last = months[months.length - 1];
      const est: ArrearEstimate = {
        total: Math.round(arrearTotals(months).netArrearTotal),
        months: months.length,
        from: monthLabel(first.year, first.month),
        to: monthLabel(last.year, last.month),
      };
      return est;
    });
    needArrear.forEach((n, i) => {
      const est = estimates[i];
      if (!est) return;
      results[n.index].arrear = est;
      const span = est.from === est.to ? est.from : `${est.from} – ${est.to}`;
      results[n.index].notes.push(`Payroll for ${span} already run — arrear of about ${inr(est.total)} on approval`);
    });
  }

  return { results, flowOnHold: flows.get('SALARY_REVISION') === 'HOLD' };
}
