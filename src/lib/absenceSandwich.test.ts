import { describe, expect, it } from 'vitest';
import { absenceSandwichDates, slotOf, type SlotDay, type SandwichSlot } from './absenceSandwich';

/** Builds consecutive days from 2026-11-01 out of short codes. */
function row(codes: string, holidays: number[] = []): SlotDay[] {
  const map: Record<string, SandwichSlot> = { O: 'OFF', A: 'UNPAID', L: 'PAID_LEAVE', P: 'OTHER', U: 'UNKNOWN' };
  return codes.split('').map((c, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    slot: map[c],
    holiday: holidays.includes(i + 1),
  }));
}
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;

describe('absenceSandwichDates', () => {
  it('A | WO | A → the off day is LOP', () => {
    expect(absenceSandwichDates(row('AOA'))).toEqual([day(2)]);
  });

  it('a run of off days between two absences counts whole', () => {
    expect(absenceSandwichDates(row('AOOA'))).toEqual([day(2), day(3)]);
  });

  it('worked / paid on one side → no sandwich', () => {
    expect(absenceSandwichDates(row('AOP'))).toEqual([]);
    expect(absenceSandwichDates(row('POA'))).toEqual([]);
  });

  it('paid leave on one side, absent / LOP on the other → the off day is LOP', () => {
    expect(absenceSandwichDates(row('LOA'))).toEqual([day(2)]);
    expect(absenceSandwichDates(row('AOL'))).toEqual([day(2)]);
    expect(absenceSandwichDates(row('LOOA'))).toEqual([day(2), day(3)]);
  });

  it('paid leave on both sides is left to the leave rule; leave next to a worked / unknown day is no sandwich', () => {
    expect(absenceSandwichDates(row('LOL'))).toEqual([]);
    expect(absenceSandwichDates(row('LOP'))).toEqual([]);
    expect(absenceSandwichDates(row('POL'))).toEqual([]);
    expect(absenceSandwichDates(row('LOU'))).toEqual([]);
  });

  it('Divya, Nov 2026: 7 L (Sat) | 8 H | 9 LOP → the 8 Nov holiday is LOP', () => {
    const days = row('PPPPPPLOAP', [8]); // 1–6 P, 7 L, 8 H, 9 LOP, 10 P
    expect(absenceSandwichDates(days)).toEqual([day(8)]);
    expect(absenceSandwichDates(days, false)).toEqual([]); // holidays "never counted" → stays paid
  });

  it('unknown side (today, future, outside employment) → no sandwich yet', () => {
    expect(absenceSandwichDates(row('AOU'))).toEqual([]);
    expect(absenceSandwichDates(row('OA'))).toEqual([]); // nothing before
    expect(absenceSandwichDates(row('AO'))).toEqual([]); // nothing after
  });

  it('holidays stay paid when the company rule says holidays never count — but still do not break the run', () => {
    expect(absenceSandwichDates(row('AOOA', [2]), false)).toEqual([day(3)]);
    expect(absenceSandwichDates(row('AOOA', [2]), true)).toEqual([day(2), day(3)]);
  });

  it("Vinoth Kumar, Nov 2026: 8 Nov holiday between absences is LOP; 15 Nov WO after a present day is not", () => {
    // 1 WO, 2–7 A, 8 H, 9–11 A, 12–14 P, 15 WO, 16–17 A, 18 P
    const days = row('OAAAAAAOAAAPPPOAAP', [8]);
    days.unshift({ date: '2026-10-31', slot: 'UNKNOWN', holiday: false });
    expect(absenceSandwichDates(days)).toEqual([day(8)]);
  });
});

describe('slotOf', () => {
  const ctx = { holiday: false, weeklyOff: false, past: true, today: false, employed: true };
  const rec = (status: string, extra: Partial<{ inTime: string; outTime: string; source: string; leaveApplicationId: number; leaveDayKind: string; workingMinutes: number }> = {}) => ({
    status, inTime: null, outTime: null, workingMinutes: 0, source: null, ...extra,
  });

  it('a weekly off with no row or a WeeklyOff row is OFF', () => {
    expect(slotOf(null, { ...ctx, weeklyOff: true })).toBe('OFF');
    expect(slotOf(rec('WeeklyOff'), { ...ctx, weeklyOff: true })).toBe('OFF');
    expect(slotOf(rec('Holiday'), { ...ctx, holiday: true })).toBe('OFF');
  });

  it('a worked off day is OTHER, never sandwiched', () => {
    expect(slotOf(rec('Present', { inTime: '2026-11-08T09:00:00Z', outTime: '2026-11-08T18:00:00Z', workingMinutes: 540 }), { ...ctx, weeklyOff: true })).toBe('OTHER');
  });

  it('an off-day row already Absent / LOP is an unpaid side, not a second deduction', () => {
    expect(slotOf(rec('Absent'), { ...ctx, holiday: true })).toBe('UNPAID');
  });

  it('absent, blank past working day, LOP (leave or freeze-filled) are UNPAID', () => {
    expect(slotOf(rec('Absent'), ctx)).toBe('UNPAID');
    expect(slotOf(null, ctx)).toBe('UNPAID');
    expect(slotOf(rec('LOP', { leaveApplicationId: 5 }), ctx)).toBe('UNPAID');
    expect(slotOf(rec('LOP', { source: 'SYSTEM_AUTO' }), ctx)).toBe('UNPAID');
  });

  it('a full day of paid leave is PAID_LEAVE, also on a holiday', () => {
    expect(slotOf(rec('Leave', { leaveApplicationId: 5 }), ctx)).toBe('PAID_LEAVE');
    expect(slotOf(rec('Leave', { leaveApplicationId: 5 }), { ...ctx, holiday: true })).toBe('PAID_LEAVE');
  });

  it('half day (leave or not) and present are OTHER', () => {
    expect(slotOf(rec('HalfDay', { leaveApplicationId: 5 }), ctx)).toBe('OTHER');
    expect(slotOf(rec('Present', { inTime: '2026-11-02T09:00:00Z', outTime: '2026-11-02T18:00:00Z', workingMinutes: 540 }), ctx)).toBe('OTHER');
  });

  it('today / future with no row, or not employed, is UNKNOWN', () => {
    expect(slotOf(null, { ...ctx, past: false, today: true })).toBe('UNKNOWN');
    expect(slotOf(null, { ...ctx, past: false })).toBe('UNKNOWN');
    expect(slotOf(rec('Absent'), { ...ctx, employed: false })).toBe('UNKNOWN');
  });
});
