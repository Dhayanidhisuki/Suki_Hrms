import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const { pairsForEmptySubDepartments } = await import('./auto-openings');

describe('pairsForEmptySubDepartments', () => {
  it('takes the company from the department', () => {
    expect(pairsForEmptySubDepartments([{ id: 33, departmentId: 53 }], [{ departmentId: 53, companyId: 1 }], [1, 2])).toEqual(['1:33']);
  });
  it('every company working in the department gets its own pair', () => {
    expect(
      pairsForEmptySubDepartments(
        [{ id: 33, departmentId: 53 }],
        [
          { departmentId: 53, companyId: 1 },
          { departmentId: 53, companyId: 2 },
          { departmentId: 53, companyId: 1 },
        ],
        [1, 2]
      )
    ).toEqual(['1:33', '2:33']);
  });
  it('an empty department falls back to the only company with employees', () => {
    expect(pairsForEmptySubDepartments([{ id: 23, departmentId: 60 }], [], [1])).toEqual(['1:23']);
  });
  it('an empty department is skipped when several companies have employees', () => {
    expect(pairsForEmptySubDepartments([{ id: 23, departmentId: 60 }], [], [1, 2])).toEqual([]);
  });
  it('nothing when no company has employees', () => {
    expect(pairsForEmptySubDepartments([{ id: 23, departmentId: 60 }], [], [])).toEqual([]);
  });
});
