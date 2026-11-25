/**
 * Payslip Report (Reports > Payroll > Payslip) — the "Time Card / Salary
 * Slip (FORM-25B)" statutory format. Read-only, sourced from an already
 * calculated PayrollLine for the given employee/month; never recomputes
 * payroll itself.
 */

import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { prisma } from '@/lib/prisma';
import { revisionForMonth } from '@/lib/payroll/revisionForMonth';
import { parseLeaveBalanceFacts, payslipFactsFor, payslipLeaveBalances } from '@/lib/payroll/payslip-facts';
import { empId } from '@/lib/employeeId';
import { loadPayslipDisplay, type PayslipDisplay } from '@/lib/payroll/payslipDisplay';

export interface PayslipLine { name: string; amount: number; code?: string; actual?: number | null }

/** Payroll runs whose payslips are final — what employees see in ESS (same set as attendanceFreeze's LOCKED_PAYROLL_STATUSES). */
export const PUBLISHED_RUN_STATUSES = ['APPROVED', 'LOCKED', 'POSTED'];

export interface PayslipData {
  /** The run's status — a payslip from a run that isn't approved yet prints marked DRAFT. */
  runStatus?: string;
  companyId: number;
  companyName: string;
  companyAddress: string | null;
  companyPhone: string | null;
  companyEmail: string | null;
  factoryRegNo: string | null;
  year: number;
  month: number;
  monthLabel: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  pfNumber: string | null;
  esiNumber: string | null;
  uanNumber: string | null;
  fatherName: string | null;
  designation: string | null;
  department: string | null;
  dateOfJoining: string | null;
  bankAccountNo: string | null;
  bankName: string | null;
  nodPayable: number;
  nodWorking: number;
  lopDays: number;
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  totalEarnings: number;
  fixedGross: number;
  totalDeductions: number;
  netPay: number;
  /** EL/CL closing balances for the run's year — the KUN "Leave In Credit" block. */
  leaveBalances: { label: string; days: number }[];
  /** Masters > Payslip Display: decimals, deduction %, year-to-date, tax. */
  display: PayslipDisplay;
}

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface PayslipSummaryRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  netPay: number | null;
  hasPayslip: boolean;
  /** Why there is no payroll line this month (null when there is one). */
  noPayrollReason: string | null;
  /** Payroll line on HOLD this month (pay withheld) and why. */
  onHold: boolean;
  holdReason: string | null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Calendar date in India for a stored DateTime (UTC- or IST-midnight). */
function istDay(d: Date) {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}
function fmtDay(d: Date) {
  const [y, m, day] = istDay(d).split('-');
  return `${day} ${MON[Number(m) - 1]} ${y}`;
}

function displayCode(emp: { employeeCode: string; oldEmployeeCode: string | null }) {
  return empId(emp);
}

// List for the Payslip Report table — every active employee for the period,
// with net pay when a payroll line exists so the row's PDF icon can be
// disabled otherwise (nothing to download).
export async function listPayslipSummaries(companyId: number, year: number, month: number): Promise<PayslipSummaryRow[]> {
  // Population = every active employee PLUS anyone who has a payroll line
  // that month. Active-only dropped leavers who were paid in the month (e.g.
  // Sep 2026: two employees paid, since deactivated, had no payslip row).
  const payrollRun = await prisma.payrollRun.findFirst({ where: { companyId, year, month } });
  const lines = payrollRun
    ? await prisma.payrollLine.findMany({
        where: { payrollRunId: payrollRun.id },
        select: { employeeId: true, netSalary: true, status: true, holdReason: true },
      })
    : [];
  const netByEmp = new Map(lines.map((l) => [l.employeeId, Number(l.netSalary)]));
  const holdByEmp = new Map(lines.filter((l) => l.status === 'HOLD').map((l) => [l.employeeId, l.holdReason ?? 'On hold']));

  const employees = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      OR: [{ isActive: true }, { id: { in: [...netByEmp.keys()] } }],
    },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      createdAt: true,
      exitInterview: { select: { exitDate: true } },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: { joinDate: true, department: { select: { name: true } }, designation: { select: { name: true } } },
      },
      salaryRevisions: { ...revisionForMonth(year, month), select: { id: true } },
    },
    orderBy: [{ firstName: 'asc' }],
  });

  // ── Why an employee has no payroll line this month ─────────────────────
  // Checked in the order payroll itself decides: no run, not yet joined,
  // already left, no salary structure, no attendance, attendance not ready,
  // added after the run was calculated.
  const missing = employees.filter((e) => !netByEmp.has(e.id)).map((e) => e.id);
  const summaries = missing.length
    ? await prisma.monthlyAttendanceSummary.findMany({
        where: { employeeId: { in: missing }, year, month },
        select: { employeeId: true, status: true, verifiedAt: true },
      })
    : [];
  const summaryByEmp = new Map(summaries.map((s) => [s.employeeId, s]));
  const monthName = `${MON[month - 1]} ${year}`;
  const cycle = salaryCycle(year, month, await cycleRuleForCompany(companyId));
  const monthFirst = cycle.start.toISOString().slice(0, 10);
  const monthLast = cycle.end.toISOString().slice(0, 10);
  const reasonFor = (e: (typeof employees)[number]): string => {
    if (!payrollRun) return `No payroll run for ${monthName} yet`;
    const join = e.jobInfos[0]?.joinDate;
    if (join && istDay(join) > monthLast) return `Joins on ${fmtDay(join)} — after this month`;
    const exit = e.exitInterview?.exitDate;
    if (exit && istDay(exit) < monthFirst) return `Left on ${fmtDay(exit)} — before this month`;
    if (exit && istDay(exit) <= monthLast) return `Left on ${fmtDay(exit)} — pay the month through Full & Final`;
    if (e.salaryRevisions.length === 0) return `No salary structure for ${monthName}`;
    const sum = summaryByEmp.get(e.id);
    if (!sum) return `No attendance for ${monthName}`;
    if (sum.status === 'OPEN') return `Attendance for ${monthName} is still open — not finalised`;
    if (!sum.verifiedAt) return `Attendance for ${monthName} not verified`;
    if (payrollRun.calculatedAt && e.createdAt > payrollRun.calculatedAt) {
      return `Added on ${fmtDay(e.createdAt)}, after the run was calculated — recalculate to include`;
    }
    return 'Not in this month’s payroll run — recalculate the run to include';
  };

  return employees.map((e) => ({
    employeeId: e.id,
    employeeCode: displayCode(e),
    employeeName: `${e.firstName} ${e.lastName}`.trim(),
    department: e.jobInfos[0]?.department?.name ?? null,
    designation: e.jobInfos[0]?.designation?.name ?? null,
    netPay: netByEmp.get(e.id) ?? null,
    hasPayslip: netByEmp.has(e.id),
    noPayrollReason: netByEmp.has(e.id) ? null : reasonFor(e),
    onHold: holdByEmp.has(e.id),
    holdReason: holdByEmp.get(e.id) ?? null,
  }));
}

export async function getPayslipData(companyId: number, year: number, month: number, employeeId: number): Promise<PayslipData | null> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true, address: true, factoryRegNo: true, phone: true, email: true } });
  if (!company) return null;

  // An approved / locked run first; an earlier-stage run still prints for HR,
  // but marked DRAFT on the payslip (runStatus below).
  const payrollRun =
    (await prisma.payrollRun.findFirst({ where: { companyId, year, month, status: { in: PUBLISHED_RUN_STATUSES } }, orderBy: { id: 'desc' } })) ??
    (await prisma.payrollRun.findFirst({ where: { companyId, year, month }, orderBy: { id: 'desc' } }));
  if (!payrollRun) return null;
  // The month the payslip is for: the salary structure and job in force then, not today's.
  const cycle = salaryCycle(year, month, await cycleRuleForCompany(companyId));
  const monthStart = cycle.start;
  const monthEnd = new Date(cycle.endExclusive.getTime() - 1);

  const line = await prisma.payrollLine.findUnique({
    where: { payrollRunId_employeeId: { payrollRunId: payrollRun.id, employeeId } },
    include: { components: { include: { salaryComponent: { select: { id: true, code: true, name: true, type: true, grossTier: true, includeInGross: true } } } } },
  });
  if (!line) return null;

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      fatherName: true,
      kyc: { select: { pfNumber: true, uanNumber: true, esiNumber: true } },
      bankDetail: { select: { accountNumber: true, bankName: true } },
      dependents: { where: { relationship: 'father' }, take: 1, select: { name: true } },
      // "Actual" (full-month) column: the salary in force in the payslip's
      // month, not today's — a later raise must not rewrite an old payslip.
      salaryRevisions: {
        ...revisionForMonth(year, month),
        select: { components: { select: { salaryComponentId: true, amount: true } } },
      },
      // The job (designation / department) the employee held in that month.
      jobInfos: {
        where: { effectiveFrom: { lte: monthEnd }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: monthStart } }] },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: {
          joinDate: true,
          designation: { select: { name: true } },
          department: { select: { name: true } },
        },
      },
    },
  });
  if (!employee) return null;

  const jobInfo = employee.jobInfos[0];
  const displayCode = empId(employee);

  // Same construction as the already-trusted PayrollDetailDialog
  // (src/components/payroll/PayrollDetailDialog.tsx — the "Salary Details"
  // panel shown from Employee Details) so this PDF always agrees with what
  // that panel already shows. Component rows (Basic/HRA/Conv.Allow/Night
  // Allowance/…) are only part of the story — Overtime, LOM, Health
  // Insurance etc. live as their own PayrollLine fields, never as
  // PayrollLineComponent rows. The earlier bug here was dropping those
  // fields entirely, so the payslip's own printed Total never matched its
  // own printed Net Pay.
  // Column mirrors: payroll also writes PERFORMANCE_INS / OT_PAY /
  // OT_INCENTIVE component rows duplicating the hardcoded column rows pushed
  // below. Drop the one row whose amount equals the column — same rule as
  // PayslipView's withoutColumnMirrors. A same-code row with a different
  // amount is a separate salary-structure earning (e.g. PERFORMANCE_INS paid
  // via Additional Gross) and must still print.
  const MIRROR_COLUMN: Record<string, 'performanceIncentive' | 'otAmount' | 'otIncentiveAmount'> = {
    PERFORMANCE_INS: 'performanceIncentive',
    OT_PAY: 'otAmount',
    OT_INCENTIVE: 'otIncentiveAmount',
  };
  const mirroredSeen = new Set<string>();
  // Fixed-structure amounts keyed by component id — the KUN payslip's
  // "Actual (Rs)" column beside the paid "Earnings (Rs)" column.
  const fixedByComponent = new Map<number, number>();
  for (const c of employee.salaryRevisions[0]?.components ?? []) fixedByComponent.set(c.salaryComponentId, Number(c.amount));
  const earnings: PayslipLine[] = line.components
    .filter((c) => c.salaryComponent.type === 'earning')
    .filter((c) => {
      const col = MIRROR_COLUMN[c.salaryComponent.code];
      if (!col || mirroredSeen.has(c.salaryComponent.code)) return true;
      if (Number(c.amount) === Number(line[col])) {
        mirroredSeen.add(c.salaryComponent.code);
        return false;
      }
      return true;
    })
    .map((c) => ({ name: c.salaryComponent.name, amount: Number(c.amount), code: c.salaryComponent.code, actual: fixedByComponent.get(c.salaryComponent.id) ?? null }));
  const componentEarningsTotal = earnings.reduce((s, e) => s + e.amount, 0);
  if (Number(line.performanceIncentive) > 0) earnings.push({ name: 'Performance Incentive (PMS)', amount: Number(line.performanceIncentive) });
  if (Number(line.otAmount) > 0) earnings.push({ name: 'Overtime', amount: Number(line.otAmount) });
  if (Number(line.otIncentiveAmount) > 0) earnings.push({ name: 'OT Incentive Bonus', amount: Number(line.otIncentiveAmount) });

  // "Other Auto Earnings" residual — whatever of otherEarningsTotal isn't
  // already a displayed row gets one labeled line so the itemised earnings
  // reconcile to Total Earnings by construction. Same rule as PayslipView's
  // computeOtherAutoEarnings on screen.
  const itemisedFromOtherTotal = Math.max(0, componentEarningsTotal - Number(line.grossEarnings));
  const otherAutoEarnings =
    Number(line.otherEarningsTotal)
    - Number(line.performanceIncentive)
    - Number(line.otAmount)
    - Number(line.otIncentiveAmount)
    - itemisedFromOtherTotal;
  if (otherAutoEarnings > 0.01) earnings.push({ name: 'Other Auto Earnings', amount: Math.round(otherAutoEarnings * 100) / 100 });

  const hasCode = (code: string) => line.components.some((c) => c.salaryComponent.code.toUpperCase() === code);
  const deductions: PayslipLine[] = line.components
    .filter((c) => c.salaryComponent.type === 'deduction')
    .map((c) => ({ name: c.salaryComponent.name, amount: Number(c.amount), code: c.salaryComponent.code }));
  if (Number(line.pfEmployee) > 0 && !hasCode('PF') && !hasCode('PROVIDENT_FUND')) {
    deductions.push({ name: 'Provident Fund (PF)', amount: Number(line.pfEmployee) });
  }
  if (Number(line.esiEmployee) > 0 && !hasCode('ESI')) {
    deductions.push({ name: 'Employee State Insurance (ESI)', amount: Number(line.esiEmployee) });
  }
  if (Number(line.professionalTax) > 0 && !hasCode('PT') && !hasCode('PROFESSIONAL_TAX')) {
    deductions.push({ name: 'Professional Tax', amount: Number(line.professionalTax) });
  }
  if (Number(line.tds) > 0 && !hasCode('TDS')) {
    deductions.push({ name: 'Tax Deducted at Source (TDS)', amount: Number(line.tds) });
  }
  // Same rule as PF/ESI/PT/TDS above: a field already itemised as its own
  // component row (e.g. the LWF row payroll adds in June) is not listed twice.
  if (Number(line.lomAmount) > 0 && !hasCode('LOM')) deductions.push({ name: 'LOM (Loss of Minutes)', amount: Number(line.lomAmount) });
  if (Number(line.lwfAmount) > 0 && !hasCode('LWF')) deductions.push({ name: 'Labour Welfare Fund (LWF)', amount: Number(line.lwfAmount) });
  if (Number(line.healthInsurance) > 0 && !hasCode('HEALTH_INS') && !hasCode('HEALTH_INSURANCE')) deductions.push({ name: 'Health Insurance', amount: Number(line.healthInsurance) });
  if (Number(line.licAmount) > 0 && !hasCode('LIC')) deductions.push({ name: 'LIC', amount: Number(line.licAmount) });

  // Whatever of otherDeductionsTotal isn't already accounted for by what's
  // displayed above (minus the statutory fields, which aren't part of
  // otherDeductionsTotal) gets one labeled catch-all row — computed from
  // what's actually displayed, not a fixed field list, so it can never
  // double-count a component that happens to also be one of the statutory
  // fields.
  const deductionsDisplayed = deductions.reduce((s, d) => s + d.amount, 0);
  const pfEsiPtTds = Number(line.pfEmployee) + Number(line.esiEmployee) + Number(line.professionalTax) + Number(line.tds);
  const otherAutoDeductions = Number(line.otherDeductionsTotal) - (deductionsDisplayed - pfEsiPtTds);
  if (otherAutoDeductions > 0.01) deductions.push({ name: 'Other Auto Deductions', amount: otherAutoDeductions });

  // Authoritative totals (not a sum of the displayed rows) so Earnings −
  // Deductions always reconciles to Net Pay exactly, same as
  // payrollCalculation.ts itself guarantees for netSalary.
  const totalEarnings = Number(line.grossEarnings) + Number(line.otherEarningsTotal);
  const totalDeductions = pfEsiPtTds + Number(line.otherDeductionsTotal);

  // Payslip rows always print ascending by code (falling back to name for
  // the handful of fields — Overtime, LOM, TDS… — that aren't sourced from
  // a SalaryComponent and so have none) — a fixed print order, unlike the
  // Salary Components admin table where the code sort is just a view toggle.
  const display = await loadPayslipDisplay({ companyId, employeeId, year, month, runId: payrollRun.id, line });

  // Masters > Salary Rounding > Show Round-Off Line: what rounding the net added
  // or took, so the printed earnings less deductions come to the printed net.
  const roundOff = Math.round((Number(line.netSalary) - (totalEarnings - totalDeductions)) * 100) / 100;
  const printRoundOff = display.showRoundOff && Math.abs(roundOff) >= 0.01;

  const byCodeAsc = (a: PayslipLine, b: PayslipLine) => (a.code ?? a.name).localeCompare(b.code ?? b.name);
  earnings.sort(byCodeAsc);
  deductions.sort(byCodeAsc);
  if (printRoundOff) (roundOff > 0 ? earnings : deductions).push({ name: 'Round Off', amount: Math.abs(roundOff) });

  // Leave in credit — EL/CL closing balances for the run's year, matching
  // the KUN payslip's closing block. A missing balance row just omits it.
  // Bank account and balances come from the payroll line when they were
  // captured at approval / lock (payslip-facts.ts); older runs read them live.
  const captured = line.factsCapturedAt ? parseLeaveBalanceFacts(line.leaveBalanceJson) : null;
  const facts = payslipFactsFor(line, {
    bankAccountNo: employee.bankDetail?.accountNumber ?? null,
    bankName: employee.bankDetail?.bankName ?? null,
    leaveBalances: captured ?? (await payslipLeaveBalances([employeeId], year)).get(employeeId) ?? [],
  });

  return {
    companyId,
    companyName: company.name,
    companyAddress: company.address,
    companyPhone: company.phone,
    companyEmail: company.email,
    factoryRegNo: company.factoryRegNo,
    year,
    month,
    monthLabel: `${MONTH_NAMES[month]}/${year}`,
    employeeId,
    employeeCode: displayCode,
    employeeName: `${employee.firstName} ${employee.lastName}`.trim(),
    pfNumber: employee.kyc?.pfNumber ?? null,
    esiNumber: employee.kyc?.esiNumber ?? null,
    uanNumber: employee.kyc?.uanNumber ?? null,
    fatherName: employee.fatherName ?? employee.dependents[0]?.name ?? null,
    designation: jobInfo?.designation?.name ?? null,
    department: jobInfo?.department?.name ?? null,
    dateOfJoining: jobInfo?.joinDate ? jobInfo.joinDate.toISOString().slice(0, 10) : null,
    bankAccountNo: facts.bankAccountNo,
    bankName: facts.bankName,
    nodPayable: Number(line.payableDays),
    nodWorking: line.totalWorkingDays,
    lopDays: line.lopDays,
    earnings,
    deductions,
    totalEarnings: Math.round((totalEarnings + (printRoundOff && roundOff > 0 ? roundOff : 0)) * 100) / 100,
    fixedGross: Number(line.fixedGross),
    totalDeductions: Math.round((totalDeductions + (printRoundOff && roundOff < 0 ? -roundOff : 0)) * 100) / 100,
    netPay: Number(line.netSalary),
    leaveBalances: display.showLeaveBalance ? facts.leaveBalances : [],
    display,
    runStatus: payrollRun.status,
  };
}
