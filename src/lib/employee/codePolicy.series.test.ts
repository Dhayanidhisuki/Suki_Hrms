import { describe, expect, it } from 'vitest';
import { allocateSeriesCode, RECRUITMENT_CODE_PREFIX } from './codePolicy';

/** Just enough of the Prisma client for allocateSeriesCode. */
function fakeDb(codes: string[]) {
  return {
    employeeCodePolicy: { findUnique: async () => ({ id: 1, companyId: 1, prefix: 'EMP', width: 3, nextSequence: 1 }) },
    $queryRaw: async () => [],
    employee: {
      findMany: async ({ where }: { where: { employeeCode: { startsWith: string } } }) =>
        codes.filter((c) => c.startsWith(where.employeeCode.startsWith)).map((employeeCode) => ({ employeeCode })),
    },
  } as never;
}

describe('recruitment reference code', () => {
  it('is the REF series by default, whatever the tenant', () => {
    expect(RECRUITMENT_CODE_PREFIX).toBe('REF');
  });
  it('starts at REF0001 when the company has none', async () => {
    expect(await allocateSeriesCode(1, 'REF', fakeDb(['EMP001', 'KUN-2026-0004', 'E1245']))).toBe('REF0001');
  });
  it('continues one past the highest REF code, ignoring other series', async () => {
    expect(await allocateSeriesCode(1, 'REF', fakeDb(['REF0001', 'REF0007', 'REF0003', 'REFX9', 'EMP500']))).toBe('REF0008');
  });
});
