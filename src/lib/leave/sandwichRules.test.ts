import { describe, it, expect } from 'vitest';
import { DEFAULT_SANDWICH_RULE, fillOffDays, offDayMayCount, sandwichTypeFor, toSandwichRule, type PlannedDay, type SandwichRule, type SideType } from './sandwichRules';

// Leave types as the rule sees them: CL / EL paid with the tick off (the
// default for paid leave), LOP unpaid with the tick on (the default for unpaid).
const CL: SideType = { leaveMasterId: 1, isPaid: true, countsSandwich: false };
const EL: SideType = { leaveMasterId: 2, isPaid: true, countsSandwich: false };
const LOP: SideType = { leaveMasterId: 3, isPaid: false, countsSandwich: true };
const CL_ON: SideType = { ...CL, countsSandwich: true };
const LOP_OFF: SideType = { ...LOP, countsSandwich: false };
const TYPES = new Map([CL, EL, LOP].map((t) => [t.leaveMasterId, t]));
const typeOf = (id: number) => TYPES.get(id);

const SUGGESTED: SandwichRule = { acrossRequests: true, mixedTypes: 'LOP_WINS', holidays: 'NEVER' };

describe('sandwichTypeFor', () => {
  it('same type on both sides follows that type’s own tick', () => {
    expect(sandwichTypeFor(CL, CL, DEFAULT_SANDWICH_RULE)).toBeNull();
    expect(sandwichTypeFor(CL_ON, CL_ON, DEFAULT_SANDWICH_RULE)).toEqual(CL_ON);
    expect(sandwichTypeFor(LOP, LOP, DEFAULT_SANDWICH_RULE)).toEqual(LOP);
  });

  // The five cases asked about on 2026-11-29 (Sat / weekly off / Mon), suggested rule.
  it('Sat CL + Mon LOP → the off day is LOP', () => expect(sandwichTypeFor(CL, LOP, SUGGESTED)).toEqual(LOP));
  it('Sat CL + Mon EL → stays a paid off day (neither tick on)', () => expect(sandwichTypeFor(CL, EL, SUGGESTED)).toBeNull());
  it('Sat LOP + Mon LOP → LOP', () => expect(sandwichTypeFor(LOP, LOP, SUGGESTED)).toEqual(LOP));
  it('Sat LOP + Mon CL → LOP', () => expect(sandwichTypeFor(LOP, CL, SUGGESTED)).toEqual(LOP));
  it('Sat EL + Mon CL → stays a paid off day', () => expect(sandwichTypeFor(EL, CL, SUGGESTED)).toBeNull());

  it('LOP wins even when only the paid side has the tick on', () => {
    expect(sandwichTypeFor(CL_ON, LOP_OFF, SUGGESTED)).toEqual(LOP_OFF);
  });
  it('two paid types with a tick on count as the type before', () => {
    expect(sandwichTypeFor({ ...EL, countsSandwich: true }, CL, SUGGESTED)?.leaveMasterId).toBe(EL.leaveMasterId);
  });
  it('PAID_SIDE counts them as the paid leave', () => {
    expect(sandwichTypeFor(LOP, CL, { ...SUGGESTED, mixedTypes: 'PAID_SIDE' })).toEqual(CL);
    expect(sandwichTypeFor(CL, LOP, { ...SUGGESTED, mixedTypes: 'PAID_SIDE' })).toEqual(CL);
  });
  it('NONE never counts different types', () => {
    expect(sandwichTypeFor(CL, LOP, { ...SUGGESTED, mixedTypes: 'NONE' })).toBeNull();
    // …but the same type still follows its tick.
    expect(sandwichTypeFor(LOP, LOP, { ...SUGGESTED, mixedTypes: 'NONE' })).toEqual(LOP);
  });
});

describe('offDayMayCount', () => {
  it('a weekly off may always count; a holiday only when holidays count like weekly offs', () => {
    expect(offDayMayCount('WEEKLY_OFF', SUGGESTED)).toBe(true);
    expect(offDayMayCount('HOLIDAY', SUGGESTED)).toBe(false);
    expect(offDayMayCount('HOLIDAY', DEFAULT_SANDWICH_RULE)).toBe(true);
  });
});

const line = (...days: [string, PlannedDay['kind'], number | null][]): PlannedDay[] => days.map(([date, kind, leaveMasterId]) => ({ date, kind, leaveMasterId }));

describe('fillOffDays', () => {
  it('fills the off days between two leave days from the rule', () => {
    const out = fillOffDays(line(['2026-11-27', 'WORK', 1], ['2026-11-28', 'WEEKLY_OFF', null], ['2026-11-29', 'WEEKLY_OFF', null], ['2026-11-30', 'WORK', 3]), typeOf, SUGGESTED);
    expect(out.map((d) => d.leaveMasterId)).toEqual([1, 3, 3, 3]);
  });

  it('a holiday stays paid under "never", the weekly off beside it still counts', () => {
    const out = fillOffDays(line(['2026-11-28', 'WORK', 3], ['2026-11-29', 'WEEKLY_OFF', null], ['2026-11-30', 'HOLIDAY', null], ['2026-12-01', 'WORK', 3]), typeOf, SUGGESTED);
    expect(out.map((d) => d.leaveMasterId)).toEqual([3, 3, null, 3]);
  });

  it('off days at either end never count', () => {
    const out = fillOffDays(line(['2026-11-29', 'WEEKLY_OFF', 3], ['2026-11-30', 'WORK', 3], ['2026-12-06', 'WEEKLY_OFF', 3]), typeOf, SUGGESTED);
    expect(out.map((d) => d.leaveMasterId)).toEqual([null, 3, null]);
  });

  it('any weekday can be the off day (department weekly off on Tuesday)', () => {
    const out = fillOffDays(line(['2026-12-07', 'WORK', 1], ['2026-12-08', 'WEEKLY_OFF', null], ['2026-12-09', 'WORK', 3]), typeOf, SUGGESTED);
    expect(out[1].leaveMasterId).toBe(3);
  });

  it('does not change the working days', () => {
    const days = line(['2026-11-27', 'WORK', 2], ['2026-11-28', 'WEEKLY_OFF', 3], ['2026-11-30', 'WORK', 1]);
    expect(fillOffDays(days, typeOf, SUGGESTED).filter((d) => d.kind === 'WORK')).toEqual(days.filter((d) => d.kind === 'WORK'));
  });
});

describe('toSandwichRule', () => {
  it('falls back to the old behaviour for a missing or odd row', () => {
    expect(toSandwichRule(null)).toEqual(DEFAULT_SANDWICH_RULE);
    expect(toSandwichRule({ acrossRequests: true, mixedTypes: 'WHATEVER', holidays: 'NEVER' })).toEqual({ acrossRequests: true, mixedTypes: 'LOP_WINS', holidays: 'NEVER' });
  });
});
