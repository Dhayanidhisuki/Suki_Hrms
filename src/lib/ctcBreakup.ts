/**
 * Figures for the CTC Break-Up document (Employee > Salary Details): the same
 * breakdown the tab shows, keyed by placeholder source, plus the
 * 'salary.breakup' table rows. Used by GET /api/employees/[id]/salary/breakup.
 */

import { prisma } from '@/lib/prisma';
import { employeeLetterSources } from '@/lib/letters/employee-letter-sources';
import { buildDeductionContext } from '@/lib/salaryDeductionContext';
import { empId } from '@/lib/employeeId';
import { loadCompanyProfile } from '@/lib/company-profile';
import type { CtcBreakupFields, CtcBreakupRow } from '@/lib/payroll/ctc-breakup-pdf';
import { annualOf, fmtINR, round2, salaryBreakdown, type CalcRow } from '@/components/employees/salary/salaryMath';

const DAY = (d: Date) => d.toISOString().slice(0, 10);
const showDate = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const dayBefore = (d: Date) => new Date(d.getTime() - 86400000);

export async function ctcBreakupData(employeeId: number, revisionId: number | null) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: {
      companyId: true,
      firstName: true,
      lastName: true,
      employeeCode: true,
      oldEmployeeCode: true,
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: { joinDate: true, designation: { select: { name: true } }, department: { select: { name: true } } },
      },
    },
  });
  if (!employee) return { error: 'Employee not found' as const };

  const rev = revisionId
    ? await prisma.employeeSalaryRevision.findFirst({ where: { id: revisionId, employeeId }, include: { components: { include: { salaryComponent: true } } } })
    : await prisma.employeeSalaryRevision.findFirst({ where: { employeeId, effectiveTo: null }, include: { components: { include: { salaryComponent: true } } } });
  if (!rev) return { error: 'No salary revision for this employee' as const };

  // The CTC row that goes with this revision: same start day, or the current one for the current revision.
  const ctcRows = await prisma.employeeCtc.findMany({
    where: { employeeId },
    orderBy: { effectiveFrom: 'asc' },
    include: { components: { include: { salaryComponent: { select: { name: true } } } } },
  });
  const ctc = ctcRows.find((c) => DAY(c.effectiveFrom) === DAY(rev.effectiveFrom)) ?? (rev.effectiveTo === null ? ctcRows.find((c) => c.effectiveTo === null) ?? null : null);

  // Same breakdown as the tab.
  const ctx = await buildDeductionContext(employeeId);
  const rows: CalcRow[] = rev.components.map((c) => ({
    salaryComponentId: String(c.salaryComponentId),
    amount: String(c.amount),
    source: c.salaryComponent.grossTier === 'FIXED' ? 'fixed' : 'manual',
    type: c.salaryComponent.type,
    name: c.salaryComponent.name,
  }));
  const fixedGross = round2(
    rev.components.filter((c) => c.salaryComponent.grossTier === 'FIXED' && c.salaryComponent.type === 'earning').reduce((s, c) => s + Number(c.amount), 0)
  );
  const basic = rev.components.find((c) => c.salaryComponent.code === 'BASIC');
  const ctcOnly = (ctc?.components ?? []).map((c) => ({ key: String(c.id), name: c.salaryComponent.name, amount: Number(c.amount) }));
  const b = salaryBreakdown(String(fixedGross), rows, ctcOnly, basic ? String(basic.salaryComponentId) : null, ctx);
  const { d } = b;

  const m = (n: number) => fmtINR(n);
  const y = (n: number) => fmtINR(annualOf(n));
  const rows2: CtcBreakupRow[] = [];
  const push = (block: CtcBreakupRow['block'], kind: CtcBreakupRow['kind'], label: string, monthly: number | null, yearly?: number) =>
    rows2.push({
      block,
      kind,
      label,
      monthly: kind === 'section' ? '' : monthly === null ? '-' : m(monthly),
      yearly: kind === 'section' ? '' : yearly !== undefined ? fmtINR(yearly) : monthly === null ? '-' : y(monthly),
    });

  push('EARNINGS', 'section', 'EARNINGS', null);
  for (const c of rev.components.filter((c) => c.salaryComponent.type === 'earning')) push('EARNINGS', 'line', c.salaryComponent.name, Number(c.amount));
  push('EARNINGS', 'subtotal', 'Gross Salary', b.actualGross);
  push('DEDUCTIONS', 'section', 'DEDUCTIONS', null);
  if (d.pfEmployee > 0) push('DEDUCTIONS', 'line', 'PF (Employee)', d.pfEmployee);
  if (d.esiEmployee > 0) push('DEDUCTIONS', 'line', 'ESI (Employee)', d.esiEmployee);
  if (d.ptEligible) push('DEDUCTIONS', 'line', 'Professional Tax', d.ptEmployee);
  for (const o of d.otherDeductions.filter((o) => o.amount > 0)) push('DEDUCTIONS', 'line', o.name, o.amount);
  for (const o of d.componentDeductions) push('DEDUCTIONS', 'line', o.name, o.amount);
  push('DEDUCTIONS', 'subtotal', 'Total Deductions', d.total);
  push('DEDUCTIONS', 'subtotal', 'Net Pay', b.net);
  push('EMPLOYER CONTRIBUTION', 'section', 'EMPLOYER CONTRIBUTION', null);
  if (d.pfEmployer > 0) push('EMPLOYER CONTRIBUTION', 'line', 'PF (Employer)', d.pfEmployer);
  if (d.esiEmployer > 0) push('EMPLOYER CONTRIBUTION', 'line', 'ESI (Employer)', d.esiEmployer);
  for (const c of b.ctcOnly) push('EMPLOYER CONTRIBUTION', 'line', c.name, c.amount);
  if (b.bonusYearly > 0) push('EMPLOYER CONTRIBUTION', 'line', 'Bonus', null, b.bonusYearly);
  push('TOTAL', 'total', 'Total CTC', b.monthlyCtc, b.annualCtc);

  const job = employee.jobInfos[0];
  const name = `${employee.firstName} ${employee.lastName ?? ''}`.trim();
  const code = empId(employee);
  const effectiveFrom = showDate(rev.effectiveFrom);
  const effectiveTo = rev.effectiveTo ? showDate(dayBefore(rev.effectiveTo)) : '';

  // Employee-master values (address, PAN, Basic/HRA pairs …) for the current revision only;
  // a historical revision gets just the figures computed above.
  const master = rev.effectiveTo === null ? await employeeLetterSources(employeeId, { joinDate: job?.joinDate ?? undefined }) : {};

  const data: Record<string, string> = {
    ...master,
    'person.name': name,
    'person.code': code,
    'person.designation': job?.designation?.name ?? '',
    'person.department': job?.department?.name ?? '',
    'person.joinDate': showDate(job?.joinDate ?? null),
    'salary.financialYear': rev.financialYear ?? '',
    'salary.grossMonthly': m(b.actualGross),
    'salary.grossYearly': y(b.actualGross),
    'salary.deductionsMonthly': m(d.total),
    'salary.deductionsYearly': y(d.total),
    'salary.netMonthly': m(b.net),
    'salary.netYearly': y(b.net),
    'salary.employerPfMonthly': m(d.pfEmployer),
    'salary.employerPfYearly': y(d.pfEmployer),
    'salary.employerEsiMonthly': m(d.esiEmployer),
    'salary.employerEsiYearly': y(d.esiEmployer),
    'salary.bonusYearly': b.bonusYearly > 0 ? fmtINR(b.bonusYearly) : '-',
    'salary.monthlyCtc': m(b.monthlyCtc),
    'salary.annualCtc': fmtINR(b.annualCtc),
    // The same figures under general names a placeholder may have auto-matched.
    'letter.date': showDate(new Date()),
    'letter.effectiveDate': effectiveTo ? `${effectiveFrom} to ${effectiveTo}` : effectiveFrom,
    'letter.ctc': fmtINR(b.annualCtc),
    'payslip.fixedTotal': m(b.fixedGross),
    'payslip.grossTotal': m(b.actualGross),
    'payslip.dedTotal': m(d.total),
    'payslip.net': m(b.net),
  };


  const profile = await loadCompanyProfile(employee.companyId);
  const fields: CtcBreakupFields = {
    companyId: employee.companyId,
    companyName: profile?.name ?? '',
    companyAddress: profile?.address ?? '',
    companyPhone: profile?.phone,
    companyEmail: profile?.email,
    date: showDate(new Date()),
    employee: {
      name,
      code,
      designation: job?.designation?.name ?? undefined,
      department: job?.department?.name ?? undefined,
      joinDate: showDate(job?.joinDate ?? null) || undefined,
    },
    effectiveFrom,
    effectiveTo: effectiveTo || undefined,
    financialYear: rev.financialYear ?? undefined,
    rows: rows2,
    sources: data,
    fileTitle: `CTC Break-Up — ${code || name}`,
    anchor: rev.effectiveFrom,
  };

  return {
    fields,
    figures: { annualCtc: b.annualCtc, monthlyCtc: b.monthlyCtc, gross: b.actualGross, net: b.net },
    employee: { id: employeeId, companyId: employee.companyId, name, code },
    revision: { id: rev.id, effectiveFrom: rev.effectiveFrom, effectiveTo: rev.effectiveTo, financialYear: rev.financialYear },
    fileName: `ctc-breakup-${(code || String(employeeId)).replace(/[^\w.-]+/g, '_')}-${DAY(rev.effectiveFrom)}.pdf`,
  };
}
