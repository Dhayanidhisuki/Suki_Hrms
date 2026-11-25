import { beforeEach, describe, expect, it, vi } from 'vitest';

const { state, fakeDb } = vi.hoisted(() => {
  const state = { row: {} as Record<string, unknown>, codes: [] as Array<string | null> };
  const fakeDb = {
    employeeCodePolicy: {
      findUnique: async () => state.row,
      findUniqueOrThrow: async () => state.row,
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(state.row, data),
    },
    employee: { findMany: async () => state.codes.map((oldEmployeeCode) => ({ oldEmployeeCode })) },
    $queryRaw: async () => [],
  };
  return { state, fakeDb };
});
vi.mock('@/lib/prisma', () => ({ prisma: fakeDb }));

const { allocateEmpId, deriveEmpIdSeries, firstFree, formatEmpId, getEmpIdPolicy } = await import('./empIdPolicy');
const { empId } = await import('../employeeId');
const db = fakeDb as never;

beforeEach(() => {
  state.row = { empIdAuto: true, empIdPrefix: 'E', empIdWidth: 3, empIdNext: 135 };
  state.codes = ['E133', 'E134', null];
});

describe('allocateEmpId', () => {
  it('gives the next number and moves on', async () => {
    expect(await allocateEmpId(1, db)).toBe('E135');
    state.codes.push('E135');
    expect(await allocateEmpId(1, db)).toBe('E136');
    expect(state.row.empIdNext).toBe(137);
  });

  it('skips numbers in use, whatever their case', async () => {
    state.codes.push('e135', 'E136');
    expect(await allocateEmpId(1, db)).toBe('E137');
  });

  it('reuses a number moved back to, then skips to the next free one', async () => {
    state.row.empIdNext = 120;
    expect(await allocateEmpId(1, db)).toBe('E120');
    state.row.empIdNext = 133;
    expect(await allocateEmpId(1, db)).toBe('E135');
  });

  it('gives nothing when off or never set up', async () => {
    state.row.empIdAuto = false;
    expect(await allocateEmpId(1, db)).toBeNull();
    state.row = { empIdAuto: true, empIdPrefix: null, empIdWidth: 3, empIdNext: 1 };
    expect(await allocateEmpId(1, db)).toBeNull();
  });
});

describe('getEmpIdPolicy', () => {
  it('suggests the series in use until it is saved, switched off', async () => {
    state.row = { empIdAuto: false, empIdPrefix: null, empIdWidth: 3, empIdNext: 1 };
    expect(await getEmpIdPolicy(1, db)).toEqual({ auto: false, prefix: 'E', width: 3, next: 135, saved: false, nextEmpId: 'E135' });
  });
});

describe('series', () => {
  it('picks the largest series', () => {
    expect(deriveEmpIdSeries(['2680', '972', 'E094'])).toEqual({ prefix: '', width: 3, next: 2681 });
    expect(deriveEmpIdSeries(['AEE-71', 'AEE-6'])).toEqual({ prefix: 'AEE-', width: 1, next: 72 });
    expect(deriveEmpIdSeries([])).toEqual({ prefix: 'E', width: 3, next: 1 });
  });
  it('formats and finds a free number', () => {
    expect(formatEmpId('E', 3, 1000)).toBe('E1000');
    expect(firstFree({ prefix: 'E', width: 3, next: 1 }, new Set(['E001', 'E002']))).toBe(3);
  });
});

describe('empId', () => {
  it('never shows the Reference ID', () => {
    expect(empId({ employeeCode: 'EMP001', oldEmployeeCode: 'E001' })).toBe('E001');
    expect(empId({ employeeCode: 'EMP001', oldEmployeeCode: null })).toBe('-');
    expect(empId({ employeeCode: 'EMP001', oldEmployeeCode: ' ' })).toBe('-');
  });
  it('keeps an Emp ID the API already mapped', () => {
    expect(empId({ employeeCode: 'E001' })).toBe('E001');
    expect(empId(null)).toBe('');
  });
});
