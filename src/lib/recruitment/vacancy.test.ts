import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const { computeVacancy } = await import('./vacancy');

describe('computeVacancy', () => {
  it('sanctioned − active − open places', () => {
    expect(computeVacancy({ subDepartmentId: 1, sanctioned: 10, active: 7, openings: [{ vacancies: 2, converted: 0 }] })).toMatchObject({
      inHiring: 2,
      vacant: 1,
      excess: 0,
    });
  });
  it('people already converted no longer hold an open place', () => {
    expect(computeVacancy({ subDepartmentId: 1, sanctioned: 10, active: 9, openings: [{ vacancies: 2, converted: 1 }] }).vacant).toBe(0);
  });
  it('blank sanctioned headcount = not planned, never a vacancy', () => {
    expect(computeVacancy({ subDepartmentId: 1, sanctioned: null, active: 3, openings: [] })).toMatchObject({ vacant: 0, excess: 0 });
  });
  it('headcount below strength shows the excess and no vacancy', () => {
    expect(computeVacancy({ subDepartmentId: 1, sanctioned: 8, active: 10, openings: [] })).toMatchObject({ vacant: 0, excess: 2 });
  });
});
