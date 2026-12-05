/**
 * payslip-pdf route (2026-12-05): YTD, leave balances and the tax declaration
 * are read once for the whole run and handed to each payslip by employee —
 * each payslip must still get only its own employee's figures. Database is a
 * stand-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  payrollRun: { findFirst: vi.fn() },
  payrollDisplayConfig: { findUnique: vi.fn() },
  payrollLine: { findMany: vi.fn() },
  leaveBalance: { findMany: vi.fn() },
  tdsInvestmentDeclaration: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => null }));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));

import { GET } from '@/app/api/payroll/runs/[id]/payslip-pdf/route';

const line = (employeeId: number, net: number) => ({
  id: employeeId * 10,
  employeeId,
  employee: { id: employeeId, oldEmployeeCode: `E${employeeId}`, firstName: `F${employeeId}`, lastName: 'L', jobInfos: [] },
  components: [],
  payableDays: 30, lopDays: 0,
  grossEarnings: net, otAmount: 0, otherEarningsTotal: 0, pfEmployee: 0, esiEmployee: 0, professionalTax: 0,
  tds: 100 * employeeId, otherDeductionsTotal: 0, lomAmount: 0, lwfAmount: 0, healthInsurance: 0, netSalary: net,
});
const decl = (id: number, employeeId: number, s80C: number) => ({
  id, employeeId, regime: 'old', section80C: s80C, section80D: 0, section80CCD: 0, section80G: 0,
  section80E: 0, section80TTA: 0, hraExemption: 0, otherDeductions: 0, otherIncome: 0,
});

beforeEach(() => {
  for (const t of Object.values(db)) for (const fn of Object.values(t)) (fn as ReturnType<typeof vi.fn>).mockReset();
  db.payrollRun.findFirst.mockResolvedValue({ id: 5, year: 2026, month: 11 });
  db.payrollDisplayConfig.findUnique.mockResolvedValue({ decimalPlaces: 0, showYTD: true, showLeaveBalance: true, showTaxBreakdown: true });
});

const call = () =>
  GET(new NextRequest('http://x/api/payroll/runs/5/payslip-pdf'), { params: Promise.resolve({ id: '5' }) });

describe('payslip-pdf batched extras', () => {
  it('gives each payslip only its own employee’s YTD, leave and tax figures', async () => {
    db.payrollLine.findMany
      .mockResolvedValueOnce([line(1, 1000), line(2, 2000)]) // the run's lines
      .mockResolvedValueOnce([ // YTD lines for both employees
        { employeeId: 1, grossEarnings: 1000, netSalary: 1000, pfEmployee: 0, esiEmployee: 0, professionalTax: 0, tds: 0 },
        { employeeId: 1, grossEarnings: 900, netSalary: 900, pfEmployee: 0, esiEmployee: 0, professionalTax: 0, tds: 0 },
        { employeeId: 2, grossEarnings: 2000, netSalary: 2000, pfEmployee: 0, esiEmployee: 0, professionalTax: 0, tds: 0 },
      ]);
    db.leaveBalance.findMany.mockResolvedValue([
      { employeeId: 2, leaveMaster: { code: 'CL', name: 'Casual' }, openingBalance: 1, accrued: 2, availed: 0, closingBalance: 3 },
    ]);
    db.tdsInvestmentDeclaration.findMany.mockResolvedValue([decl(7, 1, 50000), decl(9, 1, 1)]);

    const res = await call();
    const body = await res.json();
    const [p1, p2] = body.payslips;

    expect(p1.ytd.netSalary).toBe('1900');
    expect(p2.ytd.netSalary).toBe('2000');
    expect(p1.leaveBalance).toEqual([]);
    expect(p2.leaveBalance).toEqual([{ leaveType: 'Casual', opening: 1, accrued: 2, availed: 0, closing: 3 }]);
    expect(p1.taxBreakdown.section80C).toBe('50000'); // first declaration wins
    expect(p1.taxBreakdown.tdsThisMonth).toBe('100');
    expect(p2.taxBreakdown).toBeNull();
    // Three batched reads, not three per payslip.
    expect(db.payrollLine.findMany).toHaveBeenCalledTimes(2);
    expect(db.leaveBalance.findMany).toHaveBeenCalledTimes(1);
    expect(db.tdsInvestmentDeclaration.findMany).toHaveBeenCalledTimes(1);
    expect(db.tdsInvestmentDeclaration.findMany.mock.calls[0][0].where).toEqual({ employeeId: { in: [1, 2] }, financialYear: 2026, status: 'approved' });
  });

  it('reads none of the extras the display config switches off', async () => {
    db.payrollDisplayConfig.findUnique.mockResolvedValue({ decimalPlaces: 2, showYTD: false, showLeaveBalance: false, showTaxBreakdown: false });
    db.payrollLine.findMany.mockResolvedValueOnce([line(1, 1000)]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(db.payrollLine.findMany).toHaveBeenCalledTimes(1);
    expect(db.leaveBalance.findMany).not.toHaveBeenCalled();
    expect(db.tdsInvestmentDeclaration.findMany).not.toHaveBeenCalled();
  });
});
