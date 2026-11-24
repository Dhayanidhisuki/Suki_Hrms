/**
 * Payroll's lock on attendance is per employee (2026-11-19): an APPROVED run
 * locks only employees whose line is OK (approved) or PROCESSED (batched); a
 * held employee or one not in the run can be reopened, corrected and pushed
 * again. LOCKED / POSTED still close the whole month. Hand-rolled fake db —
 * no database.
 */
import { describe, it, expect } from 'vitest';
import { getAttendanceLock, getAttendanceLockInRange, getPayrollMonthLock, employeePayrollLock } from '@/lib/attendanceFreeze';

type Line = { employeeId: number; status: 'OK' | 'HOLD' | 'PROCESSED' };

function fakeDb(o: { runStatus: string | null; lines?: Line[]; summary?: string | null; cutoff?: number; runMonth?: number }) {
  const lines = o.lines ?? [];
  const db = {
    monthlyAttendanceSummary: { findUnique: async () => (o.summary ? { status: o.summary } : null) },
    employee: { findUnique: async () => ({ companyId: 1 }) },
    payrollWorkflowConfig: { findUnique: async () => ({ cutoffDayOfMonth: o.cutoff ?? null, cycleFrom: new Date('2025-01-26T00:00:00Z') }) },
    payrollRun: {
      findFirst: async ({ where }: { where: { month: number; status: { in: string[] } } }) =>
        o.runStatus && where.status.in.includes(o.runStatus) && (!o.runMonth || o.runMonth === where.month) ? { id: 9, status: o.runStatus } : null,
    },
    payrollLine: {
      findUnique: async ({ where }: { where: { payrollRunId_employeeId: { employeeId: number } } }) =>
        lines.find((l) => l.employeeId === where.payrollRunId_employeeId.employeeId) ?? null,
      findMany: async ({ where }: { where: { status: { in: string[] } } }) => lines.filter((l) => where.status.in.includes(l.status)),
    },
  };
  return db as unknown as Parameters<typeof getAttendanceLock>[2];
}

const NOV = new Date(Date.UTC(2026, 10, 1));
const lines: Line[] = [
  { employeeId: 1, status: 'PROCESSED' },
  { employeeId: 2, status: 'OK' },
  { employeeId: 3, status: 'HOLD' },
];

describe('approved run — partial lock', () => {
  const db = fakeDb({ runStatus: 'APPROVED', lines });

  it('locks a processed employee', async () => {
    const lock = await getAttendanceLock(1, NOV, db);
    expect(lock?.reason).toBe('PAYROLL_PROCESSED');
    expect(lock?.message).toMatch(/processed into a batch/);
  });

  it('locks an approved (OK) employee and says to hold them first', async () => {
    const lock = await getAttendanceLock(2, NOV, db);
    expect(lock?.message).toMatch(/hold in Salary Processing/);
  });

  it('leaves a held employee and one not in the run open', async () => {
    expect(await getAttendanceLock(3, NOV, db)).toBeNull();
    expect(await getAttendanceLock(4, NOV, db)).toBeNull();
  });

  it('month lock lists only OK / PROCESSED employees', async () => {
    const m = await getPayrollMonthLock(1, 2026, 11, db);
    expect(m?.all).toBe(false);
    expect([...m!.lines.entries()]).toEqual([[1, 'PROCESSED'], [2, 'OK']]);
  });

  it('a frozen summary still locks a held employee', async () => {
    const lock = await getAttendanceLock(3, NOV, fakeDb({ runStatus: 'APPROVED', lines, summary: 'READY_FOR_PAYROLL' }));
    expect(lock?.reason).toBe('READY_FOR_PAYROLL');
  });
});

describe('locked / posted / draft runs', () => {
  it('LOCKED closes the whole month, held or not', async () => {
    const db = fakeDb({ runStatus: 'LOCKED', lines });
    expect(await employeePayrollLock(3, 1, 2026, 11, db)).toBe('LOCKED');
    expect((await getPayrollMonthLock(1, 2026, 11, db))?.all).toBe(true);
  });

  it('a calculated (not approved) run locks nobody', async () => {
    const db = fakeDb({ runStatus: 'CALCULATED', lines });
    expect(await getAttendanceLock(1, NOV, db)).toBeNull();
    expect(await getPayrollMonthLock(1, 2026, 11, db)).toBeNull();
  });
});

describe('salary cycle 26-25', () => {
  const db = fakeDb({ runStatus: 'LOCKED', cutoff: 25, runMonth: 11 });
  const on = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('November payroll locks 26 Oct - 25 Nov only', async () => {
    expect(await getAttendanceLock(1, on('2026-10-25'), db)).toBeNull();
    expect((await getAttendanceLock(1, on('2026-10-26'), db))?.month).toBe(11);
    expect((await getAttendanceLock(1, on('2026-11-25'), db))?.month).toBe(11);
    expect(await getAttendanceLock(1, on('2026-11-26'), db)).toBeNull();
  });

  it('a range is checked against every cycle it touches', async () => {
    expect((await getAttendanceLockInRange(1, on('2026-10-20'), on('2026-10-28'), db))?.month).toBe(11);
    expect(await getAttendanceLockInRange(1, on('2026-11-26'), on('2026-12-03'), db)).toBeNull();
  });
});
