/**
 * What the payslip shows besides the pay itself — Masters > Payslip Display and
 * the Round Off line of Masters > Salary Rounding. A company that saved neither
 * gets the plain payslip: two decimals, leave in credit, nothing else.
 */

import { prisma } from '@/lib/prisma';

export interface PayslipYtd {
  /** "Apr 2026 - Oct 2026" */
  label: string;
  gross: number;
  net: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
}

export interface PayslipTax {
  regime: string | null;
  /** Investments declared (approved); null without a declaration. */
  declared: number | null;
  hra: number;
  otherIncome: number;
  tdsThisMonth: number;
  tdsYear: number;
}

export interface PayslipDisplay {
  decimalPlaces: number;
  showDeductionPercent: boolean;
  showLeaveBalance: boolean;
  showRoundOff: boolean;
  /** Base of the deduction percentages. */
  gross: number;
  ytd: PayslipYtd | null;
  tax: PayslipTax | null;
}

interface LineFigures {
  grossEarnings: unknown;
  otherEarningsTotal: unknown;
  netSalary: unknown;
  pfEmployee: unknown;
  esiEmployee: unknown;
  professionalTax: unknown;
  tds: unknown;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const sum2 = (rows: LineFigures[], pick: (l: LineFigures) => number) => Math.round(rows.reduce((s, l) => s + pick(l), 0) * 100) / 100;

/** The financial year of a month and where that month sits in it. */
export function financialYear(year: number, month: number, startMonth: number): { startYear: number; label: string } {
  const startYear = month >= startMonth ? year : year - 1;
  return { startYear, label: `${MONTHS[startMonth - 1]} ${startYear} - ${MONTHS[month - 1]} ${year}` };
}

export async function loadPayslipDisplay(p: {
  companyId: number;
  employeeId: number;
  year: number;
  month: number;
  runId: number;
  line: LineFigures;
}): Promise<PayslipDisplay> {
  const [config, rounding] = await Promise.all([
    prisma.payrollDisplayConfig.findUnique({ where: { companyId: p.companyId } }),
    prisma.roundingConfig.findUnique({ where: { companyId: p.companyId }, select: { showRoundOff: true } }),
  ]);

  let ytd: PayslipYtd | null = null;
  let tax: PayslipTax | null = null;
  if (config?.showYTD || config?.showTaxBreakdown) {
    const regime = await prisma.tdsRegimeConfig.findUnique({ where: { companyId: p.companyId }, select: { financialYearStart: true } });
    const startMonth = regime?.financialYearStart ?? 4;
    const fy = financialYear(p.year, p.month, startMonth);
    // Earlier months of the year that were approved, and this payslip itself.
    const earlier = await prisma.payrollLine.findMany({
      where: {
        employeeId: p.employeeId,
        payrollRunId: { not: p.runId },
        status: { not: 'HOLD' },
        payrollRun: {
          companyId: p.companyId,
          status: { in: ['APPROVED', 'LOCKED', 'POSTED'] },
          AND: [
            { OR: [{ year: { gt: fy.startYear } }, { year: fy.startYear, month: { gte: startMonth } }] },
            { OR: [{ year: { lt: p.year } }, { year: p.year, month: { lt: p.month } }] },
          ],
        },
      },
      select: { grossEarnings: true, otherEarningsTotal: true, netSalary: true, pfEmployee: true, esiEmployee: true, professionalTax: true, tds: true },
    });
    const rows: LineFigures[] = [...earlier, p.line];
    if (config.showYTD) {
      ytd = {
        label: fy.label,
        gross: sum2(rows, (l) => Number(l.grossEarnings) + Number(l.otherEarningsTotal)),
        net: sum2(rows, (l) => Number(l.netSalary)),
        pf: sum2(rows, (l) => Number(l.pfEmployee)),
        esi: sum2(rows, (l) => Number(l.esiEmployee)),
        pt: sum2(rows, (l) => Number(l.professionalTax)),
        tds: sum2(rows, (l) => Number(l.tds)),
      };
    }
    if (config.showTaxBreakdown) {
      const d = await prisma.tdsInvestmentDeclaration.findFirst({
        where: { employeeId: p.employeeId, companyId: p.companyId, financialYear: fy.startYear, status: 'approved' },
        orderBy: { id: 'desc' },
      });
      tax = {
        regime: d?.regime ?? null,
        declared: d ? [d.section80C, d.section80D, d.section80CCD, d.section80G, d.section80E, d.section80TTA, d.otherDeductions].reduce((s, v) => s + Number(v), 0) : null,
        hra: Number(d?.hraExemption ?? 0),
        otherIncome: Number(d?.otherIncome ?? 0),
        tdsThisMonth: Number(p.line.tds),
        tdsYear: sum2(rows, (l) => Number(l.tds)),
      };
    }
  }

  return {
    decimalPlaces: config?.decimalPlaces ?? 2,
    showDeductionPercent: config?.showDeductionPercent ?? false,
    showLeaveBalance: config?.showLeaveBalance ?? true,
    showRoundOff: rounding?.showRoundOff ?? false,
    gross: Number(p.line.grossEarnings),
    ytd,
    tax,
  };
}
