import { describe, expect, it } from 'vitest';
import { checklist, currentDesk, deskCheck, dueDate, nextDesk, openItems, previousDesk, worksAt, type Desk, type PartStats } from './rules';

const desk = (id: number, kind: string, over: Partial<Desk> = {}): Desk => ({
  id, stageOrder: id, name: kind, kind, buttonLabel: 'Go', roleId: null, userId: null, dueDay: null, isActive: true, ...over,
});
const desks = [
  desk(1, 'SUBMIT', { roleId: 10 }),
  desk(2, 'LOCK', { roleId: 20 }),
  desk(3, 'SALARY', { userId: 7 }),
  desk(4, 'APPROVE', { roleId: 30 }),
];
const at = (deskId: number | null, stageOrder: number, closed = false) => ({ deskId, stageOrder, closed });

describe('who works at a desk', () => {
  it('person first, else role, else anyone', () => {
    expect(worksAt({ userId: 7, roleId: 20 }, { userId: 7, roleId: 99 })).toBe(true);
    expect(worksAt({ userId: 7, roleId: 20 }, { userId: 8, roleId: 20 })).toBe(false);
    expect(worksAt({ userId: null, roleId: 20 }, { userId: 8, roleId: 20 })).toBe(true);
    expect(worksAt({ userId: null, roleId: null }, { userId: 8, roleId: null })).toBe(true);
  });
});

describe('deskCheck', () => {
  it('only the owning desk may press its buttons', () => {
    expect(deskCheck(desks, 'freeze', { userId: 1, roleId: 20 })).toEqual({ allowed: true, names: ['LOCK'] });
    expect(deskCheck(desks, 'freeze', { userId: 1, roleId: 10 })?.allowed).toBe(false);
    expect(deskCheck(desks, 'approve', { userId: 7, roleId: 20 })?.allowed).toBe(false);
  });

  it('nothing is restricted without desks, or when that desk is off', () => {
    expect(deskCheck([], 'freeze', { userId: 1, roleId: 1 })).toBeNull();
    expect(deskCheck([desk(2, 'LOCK', { roleId: 20, isActive: false })], 'freeze', { userId: 1, roleId: 1 })).toBeNull();
    expect(deskCheck(desks, 'circulate', { userId: 1, roleId: 1 })).toBeNull();
  });
});

describe('moving between desks', () => {
  it('starts at the first desk and walks to closed', () => {
    const first = currentDesk(desks, null)!;
    expect(first.id).toBe(1);
    expect(nextDesk(desks, first)?.id).toBe(2);
    expect(previousDesk(desks, first)).toBeNull();
    expect(nextDesk(desks, desks[3])).toBeNull();
    expect(previousDesk(desks, desks[3])?.id).toBe(3);
    expect(currentDesk(desks, at(null, 4, true))).toBeNull();
  });

  it('skips a desk switched off while a part was at it', () => {
    const off = desks.map((x) => (x.id === 2 ? { ...x, isActive: false } : x));
    expect(currentDesk(off, at(2, 2))?.id).toBe(3);
    expect(nextDesk(off, off[0])?.id).toBe(3);
    const lastOff = desks.map((x) => (x.id === 4 ? { ...x, isActive: false } : x));
    expect(currentDesk(lastOff, at(4, 4))?.id).toBe(3);
  });

  it('follows the saved order, not the ids', () => {
    const moved = [desk(9, 'SUBMIT', { stageOrder: 1 }), desk(2, 'LOCK', { stageOrder: 2 })];
    expect(nextDesk(moved, moved[0])?.id).toBe(2);
  });
});

describe('openItems', () => {
  const clean: PartStats = { employees: 5, notFinalised: 0, notVerified: 0, notFrozen: 0, notPushed: 0, missingPunches: 0, runStatus: 'APPROVED', pending: 0, inProgress: 0, onHold: 0, credited: 5, notCirculated: 0 };

  it('is empty when the desk’s work is done', () => {
    for (const k of ['SUBMIT', 'LOCK', 'SALARY', 'APPROVE', 'PAY', 'PUBLISH', 'MANUAL']) expect(openItems(k, clean)).toEqual([]);
  });

  it('names what is left', () => {
    expect(openItems('SUBMIT', { ...clean, missingPunches: 12, notFinalised: 1 })).toEqual(['12 missing punches', '1 employee not finalised']);
    expect(openItems('LOCK', { ...clean, notVerified: 3 })).toEqual(['3 employees not verified']);
    expect(openItems('SALARY', { ...clean, runStatus: null })).toEqual(['Salary is not calculated']);
    expect(openItems('APPROVE', { ...clean, runStatus: 'CALCULATED' })).toEqual(['Salary is not approved']);
    expect(openItems('PAY', { ...clean, pending: 2, inProgress: 1 })).toEqual(['2 employees not processed into a batch', '1 employee not credited']);
  });
});

describe('dueDate', () => {
  const end = new Date('2026-11-25T00:00:00Z');
  const iso = (x: Date | null) => x?.toISOString().slice(0, 10) ?? null;
  it('falls after the cycle ends', () => {
    expect(iso(dueDate(27, 2026, 11, end))).toBe('2026-11-27');
    expect(iso(dueDate(1, 2026, 11, end))).toBe('2026-12-01');
    expect(iso(dueDate(2, 2026, 12, new Date('2026-12-31T00:00:00Z')))).toBe('2027-01-02');
    expect(iso(dueDate(31, 2027, 1, new Date('2027-02-01T00:00:00Z')))).toBe('2027-02-28');
    expect(dueDate(null, 2026, 11, end)).toBeNull();
  });
});

describe('checklist', () => {
  const s: PartStats = { employees: 10, notFinalised: 1, notVerified: 2, notFrozen: 3, notPushed: 10, missingPunches: 4, runStatus: 'CALCULATED', pending: 5, inProgress: 2, onHold: 1, credited: 1, notCirculated: 1 };
  const of = (kind: string, over: Partial<PartStats> = {}) => checklist(kind, { ...s, ...over }).map((c) => [c.label, c.left, c.total]);

  it('counts each desk’s own work', () => {
    expect(of('SUBMIT')).toEqual([['Missing punches', 4, null], ['Finalised', 1, 10]]);
    expect(of('LOCK')).toEqual([['Finalised', 1, 10], ['Verified', 2, 10], ['Frozen', 3, 10], ['Pushed', 10, 10]]);
    expect(of('SALARY')).toEqual([['Salary calculated', 1, 10], ['On hold', 1, null]]);
    expect(of('PAY')).toEqual([['In a batch', 5, 8], ['Credited', 7, 8], ['On hold', 1, null]]);
    expect(of('PUBLISH')).toEqual([['Payslips published', 1, 1]]);
    expect(of('MANUAL')).toEqual([]);
  });

  it('approval is all or nothing', () => {
    expect(of('APPROVE')[0]).toEqual(['Approved', 8, 8]);
    expect(of('APPROVE', { runStatus: 'APPROVED' })[0]).toEqual(['Approved', 0, 8]);
  });

  it('before salary is calculated nobody is done', () => {
    expect(of('SALARY', { runStatus: null })[0]).toEqual(['Salary calculated', 10, 10]);
  });
});
