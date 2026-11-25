import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  arrear: { id: 1, companyId: 7, employeeId: 5, amountType: 'EARNING', amount: 1500, status: 'APPROVED' } as Record<string, unknown>,
  line: null as null | { id: number; status: string; otherEarningsTotal: number; otherDeductionsTotal: number; netSalary: number },
  runStatus: 'CALCULATED',
  component: null as null | { id: number },
  rows: [] as Record<string, unknown>[],
}));

vi.mock('./prisma', () => {
  const tx = {
    manualArrear: {
      findUniqueOrThrow: async () => ({ ...db.arrear }),
      updateMany: async ({ where, data }: { where: { status: string }; data: object }) => {
        if (db.arrear.status !== where.status) return { count: 0 };
        Object.assign(db.arrear, data);
        return { count: 1 };
      },
    },
    payrollRun: { findUnique: async () => ({ status: db.runStatus }) },
    payrollLine: {
      findUnique: async () => db.line,
      updateMany: async ({ data }: { data: Record<string, { increment?: number; decrement?: number }> }) => {
        if (!db.line || db.line.status === 'PROCESSED') return { count: 0 };
        for (const [k, v] of Object.entries(data)) {
          (db.line as unknown as Record<string, number>)[k] += (v.increment ?? 0) - (v.decrement ?? 0);
        }
        return { count: 1 };
      },
    },
    salaryComponent: {
      findUnique: async () => db.component,
      create: async ({ data }: { data: object }) => ({ id: 99, ...data }),
    },
    payrollLineComponent: { create: async ({ data }: { data: Record<string, unknown> }) => db.rows.push(data) },
  };
  return { prisma: { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { applyManualArrearToPayroll } from './manualArrearApply';

beforeEach(() => {
  Object.assign(db.arrear, { amountType: 'EARNING', amount: 1500, status: 'APPROVED' });
  // 800 of automatic earnings and 1,200 of automatic deductions are already there.
  db.line = { id: 11, status: 'OK', otherEarningsTotal: 800, otherDeductionsTotal: 1200, netSalary: 20000 };
  db.runStatus = 'CALCULATED';
  db.component = { id: 42 };
  db.rows = [];
});

describe('applyManualArrearToPayroll', () => {
  it('adds an earning to other earnings and net, and leaves deductions alone', async () => {
    await applyManualArrearToPayroll(1, 3);
    expect(db.line).toMatchObject({ otherEarningsTotal: 2300, otherDeductionsTotal: 1200, netSalary: 21500 });
    expect(db.rows).toEqual([{ payrollLineId: 11, salaryComponentId: 42, amount: 1500, isAdhoc: true }]);
    expect(db.arrear).toMatchObject({ status: 'APPLIED', appliedPayrollRunId: 3 });
  });

  it('adds a deduction on top of the automatic deductions and lowers net', async () => {
    db.arrear.amountType = 'DEDUCTION';
    await applyManualArrearToPayroll(1, 3);
    expect(db.line).toMatchObject({ otherEarningsTotal: 800, otherDeductionsTotal: 2700, netSalary: 18500 });
  });

  it('creates the salary component the first time', async () => {
    db.component = null;
    await applyManualArrearToPayroll(1, 3);
    expect(db.rows[0]).toMatchObject({ salaryComponentId: 99 });
  });

  it.each(['APPROVED', 'LOCKED'])('refuses a %s run and changes nothing', async (status) => {
    db.runStatus = status;
    await expect(applyManualArrearToPayroll(1, 3)).rejects.toThrow('can no longer be edited');
    expect(db.line).toMatchObject({ otherEarningsTotal: 800, netSalary: 20000 });
    expect(db.arrear.status).toBe('APPROVED');
  });

  it('refuses an employee whose salary is already processed', async () => {
    db.line!.status = 'PROCESSED';
    await expect(applyManualArrearToPayroll(1, 3)).rejects.toThrow('already processed');
    expect(db.rows).toEqual([]);
  });

  it('refuses an employee who is not in the run', async () => {
    db.line = null;
    await expect(applyManualArrearToPayroll(1, 3)).rejects.toThrow('no payroll line');
  });

  it('does not pay the same arrear twice', async () => {
    await applyManualArrearToPayroll(1, 3);
    await expect(applyManualArrearToPayroll(1, 3)).rejects.toThrow('APPLIED');
    expect(db.line).toMatchObject({ netSalary: 21500 });
  });
});
