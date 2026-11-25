/**
 * Salary Register — the automated replacement for KUN's manually maintained
 * "Salary Register" workbook (checklist item 1).
 *
 * Column set matches that workbook's "Salary Export" sheet one-for-one:
 *   Sl No / Emp ID / Employee Name / Month-Year / Department / Designation /
 *   Date of Joining / Gender / Sal Structure / Category /
 *   Fixed Gross / BASIC / HRA / LTA / MEDI ALLOW / EDU ALLOW / ACTUAL GROSS /
 *   Sal Cal Days / LOP Availed / Pay Days /
 *   BASIC / HRA / LTA / MEDI ALLOW / EDU ALLOW / ADD HRA / Total Earning /
 *   CANTEEN DE / LWF / MOBILE DED / OTHER DED / MEDICLAIM / SALARY ADV /
 *   SNACKS DED / PF / ESI / PT / TDS / Other Deduction / Total Deduction /
 *   Net Amount / Bank A/c No / Bank IFSC / Bank Name / Remark
 *
 * ── Where each figure comes from ──────────────────────────────────────
 * Fixed-structure columns: the salary revision in force during the month
 * (EmployeeSalaryRevision → EmployeeSalaryComponent), matched by component
 * code/name synonym. Fixed Gross itself comes from PayrollLine.fixedGross —
 * the authoritative per-run figure — and ACTUAL GROSS = fixedGross +
 * additionalGross (KUN's sample: Fixed Gross 45,734 + ADD HRA 20,030 =
 * Actual Gross 65,764).
 *
 * Earned columns: PayrollLineComponent rows for the run (recurring + adhoc),
 * matched by the same synonym sets. Unmapped components have no fixed
 * column in the KUN layout and are deliberately not shown per-column —
 * Total Earning still carries them:
 *   Total Earning = grossEarnings + otherEarningsTotal
 *
 * Statutory deduction columns come from PayrollLine's own fields
 * (pfEmployee / esiEmployee / professionalTax / tds / lwfAmount /
 * healthInsurance for MEDICLAIM); named non-statutory deductions
 * (CANTEEN / MOBILE / OTHER / SALARY ADV / SNACKS) from component rows.
 * Other Deduction is the remainder, so:
 *   Total Deduction = Total Earning − netSalary   (same equation the
 * payslip PDF uses) and every named column + the remainder = that total.
 *
 * Days: Sal Cal Days = totalWorkingDays, LOP Availed = lopDays,
 * Pay Days = payableDays.
 */

import { prisma } from '@/lib/prisma';
import { revisionForMonth } from '@/lib/payroll/revisionForMonth';
import { displayName } from '@/lib/displayName';
import { empId } from '@/lib/employeeId';

const MONTH_ABBR = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** code/name → normalized lookup key (uppercase alphanumeric). */
function norm(s: string | null | undefined): string {
  return (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Synonym sets per register column. Company 1 spells HRA as code EARN-2
 * with the name "HRA", and the health allowance as "Health Allowance" —
 * hence matching on code OR name, not code alone.
 */
const EARNING_SYNONYMS = {
  basic: ['BASIC', 'BASICDA', 'BASICSALARY'],
  hra: ['HRA'],
  lta: ['LTA'],
  mediAllow: ['MEDIALLOW', 'MEDIALLOWANCE', 'HEALTH', 'HEALTHALLOW', 'HEALTHALLOWANCE', 'MEDICAL'],
  eduAllow: ['EDUALLOW', 'EDUALLOWANCE', 'EDUCATION', 'EDUCATIONALLOW', 'EDUCATIONALLOWANCE'],
  addHra: ['ADDHRA', 'ADDITIONALHRA'],
} as const;

const DEDUCTION_SYNONYMS = {
  canteenDed: ['CANTEENDED', 'CANTEENDEDUCTION'],
  mobileDed: ['MOBILE', 'MOBILEDED', 'MOBILEDEDUCTION'],
  otherDed: ['OTHERDED', 'OTHERDEDUCTION', 'OTHERDED2'],
  salaryAdv: ['SALARYADV', 'SALARYADVANCE', 'ADVANCE', 'SALADV'],
  snacksDed: ['SNACKSDED', 'SNACKSDEDUCTION'],
} as const;

type EarningColumn = keyof typeof EARNING_SYNONYMS;
type DeductionColumn = keyof typeof DEDUCTION_SYNONYMS;

function matchKey(code: string, name: string | null, synonyms: Record<string, readonly string[]>): string | null {
  const byCode = norm(code);
  const byName = norm(name);
  for (const [column, keys] of Object.entries(synonyms)) {
    if (keys.includes(byCode) || (byName && keys.includes(byName))) return column;
  }
  return null;
}

export interface SalaryRegisterRow {
  employeeId: number;
  slNo: number;
  employeeCode: string;
  employeeName: string;
  monthYearLabel: string;
  department: string | null;
  designation: string | null;
  dateOfJoining: string | null;
  gender: string | null;
  salStructure: string | null;
  category: string | null;

  fixedGross: number;
  fixedBasic: number;
  fixedHra: number;
  fixedLta: number;
  fixedMediAllow: number;
  fixedEduAllow: number;
  actualGross: number;

  salCalDays: number;
  lopAvailed: number;
  payDays: number;

  earnedBasic: number;
  earnedHra: number;
  earnedLta: number;
  earnedMediAllow: number;
  earnedEduAllow: number;
  earnedAddHra: number;
  totalEarning: number;

  canteenDed: number;
  lwf: number;
  mobileDed: number;
  otherDed: number;
  mediclaim: number;
  salaryAdv: number;
  snacksDed: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  otherDeduction: number;
  totalDeduction: number;

  netAmount: number;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  remark: string;
}

export interface SalaryRegisterTotals {
  fixedGross: number;
  actualGross: number;
  totalEarning: number;
  totalDeduction: number;
  netAmount: number;
  headcount: number;
}

export interface SalaryRegisterResult {
  run: { id: number; year: number; month: number; status: string } | null;
  rows: SalaryRegisterRow[];
  totals: SalaryRegisterTotals;
}

const EMPTY_TOTALS = (): SalaryRegisterTotals => ({
  fixedGross: 0, actualGross: 0, totalEarning: 0, totalDeduction: 0, netAmount: 0, headcount: 0,
});

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export async function computeSalaryRegister(
  companyId: number,
  year: number,
  month: number,
  filters: { department?: string; search?: string } = {}
): Promise<SalaryRegisterResult> {
  // Prefer a processed run; fall back to any run for the period (same
  // convention as the OT register).
  const run =
    (await prisma.payrollRun.findFirst({ where: { companyId, year, month, status: { not: 'DRAFT' } }, orderBy: { id: 'desc' } })) ??
    (await prisma.payrollRun.findFirst({ where: { companyId, year, month } }));
  if (!run) return { run: null, rows: [], totals: EMPTY_TOTALS() };

  const lines = await prisma.payrollLine.findMany({
    where: {
      payrollRunId: run.id,
      ...(filters.department || filters.search
        ? {
            employee: {
              ...(filters.department ? { jobInfos: { some: { effectiveTo: null, department: { name: filters.department } } } } : {}),
              ...(filters.search
                ? { OR: [{ firstName: { contains: filters.search } }, { lastName: { contains: filters.search } }, { employeeCode: { contains: filters.search } }, { oldEmployeeCode: { contains: filters.search } }] }
                : {}),
            },
          }
        : {}),
    },
    include: {
      employee: {
        select: {
          id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, middleName: true, lastName: true,
          personalDetails: { select: { gender: true } },
          bankDetail: { select: { accountNumber: true, ifscCode: true, bankName: true } },
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true, department: { select: { name: true } }, designation: { select: { name: true } }, employeeType: { select: { name: true } } } },
          salaryRevisions: { ...revisionForMonth(year, month), select: { financialYear: true, components: { include: { salaryComponent: { select: { code: true, name: true, type: true } } } } } },
        },
      },
    },
    orderBy: [{ employee: { oldEmployeeCode: 'asc' } }, { employee: { employeeCode: 'asc' } }],
  });

  const monthYearLabel = `${MONTH_ABBR[month]} ${year}`;

  const rows = lines.map((line, i) => {
    const emp = line.employee;
    const jobInfo = emp.jobInfos[0];
    const revision = emp.salaryRevisions[0];

    // Fixed structure columns, from the current revision's components.
    const fixed: Record<EarningColumn, number> = { basic: 0, hra: 0, lta: 0, mediAllow: 0, eduAllow: 0, addHra: 0 };
    for (const c of revision?.components ?? []) {
      if (c.salaryComponent.type !== 'earning') continue;
      const column = matchKey(c.salaryComponent.code, c.salaryComponent.name, EARNING_SYNONYMS);
      if (column) fixed[column as EarningColumn] += Number(c.amount);
    }

    // All employees shown, but only payable lines contribute money — a held
    // line appears with its hold reason and zeroed figures, exactly like a
    // row the client struck through in the manual workbook.
    const payable = PAYABLE.includes(line.status);
    const grossEarnings = Number(line.grossEarnings);
    const otherEarningsTotal = Number(line.otherEarningsTotal);
    const netSalary = Number(line.netSalary);
    const totalEarning = payable ? grossEarnings + otherEarningsTotal : 0;
    const totalDeduction = payable ? totalEarning - netSalary : 0;

    return {
      employeeId: emp.id,
      slNo: i + 1,
      employeeCode: empId(emp),
      employeeName: displayName(emp),
      monthYearLabel,
      department: jobInfo?.department?.name ?? null,
      designation: jobInfo?.designation?.name ?? null,
      dateOfJoining: jobInfo?.joinDate ? jobInfo.joinDate.toISOString().slice(0, 10) : null,
      gender: emp.personalDetails?.gender ?? null,
      salStructure: revision?.financialYear ?? null,
      category: jobInfo?.employeeType?.name?.toUpperCase() ?? null,

      fixedGross: payable ? Number(line.fixedGross) : 0,
      fixedBasic: fixed.basic,
      fixedHra: fixed.hra,
      fixedLta: fixed.lta,
      fixedMediAllow: fixed.mediAllow,
      fixedEduAllow: fixed.eduAllow,
      actualGross: payable ? Number(line.fixedGross) + Number(line.additionalGross) : 0,

      salCalDays: line.totalWorkingDays,
      lopAvailed: line.lopDays,
      payDays: Number(line.payableDays),

      earnedBasic: 0, earnedHra: 0, earnedLta: 0, earnedMediAllow: 0, earnedEduAllow: 0, earnedAddHra: 0,
      totalEarning,

      canteenDed: 0, lwf: 0, mobileDed: 0, otherDed: 0, mediclaim: 0, salaryAdv: 0, snacksDed: 0,
      pf: payable ? Number(line.pfEmployee) : 0,
      esi: payable ? Number(line.esiEmployee) : 0,
      pt: payable ? Number(line.professionalTax) : 0,
      tds: payable ? Number(line.tds) : 0,
      otherDeduction: 0,
      totalDeduction,

      netAmount: payable ? netSalary : 0,
      bankAccountNumber: emp.bankDetail?.accountNumber ?? null,
      bankIfsc: emp.bankDetail?.ifscCode ?? null,
      bankName: emp.bankDetail?.bankName ?? null,
      remark: payable ? '' : line.holdReason ?? line.status,
    };
  });

  // Second pass: earned + named-deduction columns need the component rows,
  // fetched in one query for every line.
  const lineIds = lines.map((l) => l.id);
  const components = lineIds.length
    ? await prisma.payrollLineComponent.findMany({
        where: { payrollLineId: { in: lineIds } },
        include: { salaryComponent: { select: { code: true, name: true, type: true } } },
      })
    : [];
  const byLine = new Map<number, typeof components>();
  for (const c of components) {
    const list = byLine.get(c.payrollLineId) ?? [];
    list.push(c);
    byLine.set(c.payrollLineId, list);
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const line = lines[i];
    if (!PAYABLE.includes(line.status)) continue;
    const lineComponents = byLine.get(line.id) ?? [];
    for (const c of lineComponents) {
      const sc = c.salaryComponent;
      const amount = Number(c.amount);
      if (sc.type === 'earning') {
        const column = matchKey(sc.code, sc.name, EARNING_SYNONYMS) as EarningColumn | null;
        if (!column) continue;
        if (column === 'basic') row.earnedBasic += amount;
        else if (column === 'hra') row.earnedHra += amount;
        else if (column === 'lta') row.earnedLta += amount;
        else if (column === 'mediAllow') row.earnedMediAllow += amount;
        else if (column === 'eduAllow') row.earnedEduAllow += amount;
        else if (column === 'addHra') row.earnedAddHra += amount;
      } else {
        const column = matchKey(sc.code, sc.name, DEDUCTION_SYNONYMS) as DeductionColumn | null;
        if (!column) continue;
        if (column === 'canteenDed') row.canteenDed += amount;
        else if (column === 'mobileDed') row.mobileDed += amount;
        else if (column === 'otherDed') row.otherDed += amount;
        else if (column === 'salaryAdv') row.salaryAdv += amount;
        else if (column === 'snacksDed') row.snacksDed += amount;
      }
    }
    // Statutory columns the line itself owns.
    row.lwf = Number(line.lwfAmount);
    row.mediclaim = Number(line.healthInsurance);
    // Other Deduction = the remainder of Total Deduction after every named
    // column — catches LOM, LIC and any unmapped deduction component.
    const namedTotal =
      row.canteenDed + row.lwf + row.mobileDed + row.otherDed + row.mediclaim +
      row.salaryAdv + row.snacksDed + row.pf + row.esi + row.pt + row.tds;
    row.otherDeduction = Math.max(0, row.totalDeduction - namedTotal);
  }

  const totals = rows.reduce<SalaryRegisterTotals>(
    (t, r) => ({
      fixedGross: t.fixedGross + r.fixedGross,
      actualGross: t.actualGross + r.actualGross,
      totalEarning: t.totalEarning + r.totalEarning,
      totalDeduction: t.totalDeduction + r.totalDeduction,
      netAmount: t.netAmount + r.netAmount,
      headcount: t.headcount + (r.totalEarning > 0 || r.netAmount > 0 ? 1 : 0),
    }),
    EMPTY_TOTALS()
  );

  return { run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows, totals };
}
