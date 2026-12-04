import { describe, it, expect } from 'vitest';
import { DEFAULT_SANDWICH_RULE, fillOffDays, lopTypeId, offDayMayCount, sandwichTypeFor, toSandwichRule, type PlannedDay, type SandwichRule, type SideType } from './sandwichRules';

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

// Suki (2026-12-04): any full-day leave on both sides of a WO / HO → the off day is LOP.
describe('ALWAYS_LOP — the table agreed with Suki (rows 1–9)', () => {
  const SUKI: SandwichRule = { acrossRequests: true, mixedTypes: 'ALWAYS_LOP', holidays: 'LIKE_WEEKLY_OFF' };
  const COMPOFF: SideType = { leaveMasterId: 4, isPaid: true, countsSandwich: false };
  const ALL = new Map([CL, LOP, COMPOFF].map((t) => [t.leaveMasterId, t]));
  const sukiTypeOf = (id: number) => ALL.get(id);

  // [day 1, day 2, joins the LOP side? (rows 1–5) or LOP on its own (rows 6–9)]
  const cases: [string, SideType, SideType, 'lop-side' | 'as-lop'][] = [
    ['1 CL | WO | LOP', CL, LOP, 'lop-side'],
    ['2 LOP | WO | CL', LOP, CL, 'lop-side'],
    ['3 COMPOFF | WO | LOP', COMPOFF, LOP, 'lop-side'],
    ['4 LOP | WO | COMPOFF', LOP, COMPOFF, 'lop-side'],
    ['5 LOP | WO | LOP', LOP, LOP, 'lop-side'],
    ['6 COMPOFF | WO | CL', COMPOFF, CL, 'as-lop'],
    ['7 CL | WO | COMPOFF', CL, COMPOFF, 'as-lop'],
    ['8 CL | WO | CL', CL, CL, 'as-lop'],
    ['9 COMPOFF | WO | COMPOFF', COMPOFF, COMPOFF, 'as-lop'],
  ];
  for (const [name, before, after, how] of cases) {
    it(`row ${name} → the off day is LOP`, () => {
      const got = sandwichTypeFor(before, after, SUKI);
      expect(got).not.toBeNull();
      if (how === 'lop-side') {
        expect(got).toEqual(LOP);
        expect(got?.asLop).toBeUndefined();
      } else {
        // Paid on both sides: kept on the leave before, as LOP — never a paid day.
        expect(got).toEqual({ ...before, asLop: true });
      }
    });
    it(`row ${name} in the approver's day line → LOP type, weekly off and holiday alike`, () => {
      for (const kind of ['WEEKLY_OFF', 'HOLIDAY'] as const) {
        const out = fillOffDays(line(['2026-12-05', 'WORK', before.leaveMasterId], ['2026-12-06', kind, null], ['2026-12-07', 'WORK', after.leaveMasterId]), sukiTypeOf, SUKI, LOP.leaveMasterId);
        expect(out.map((d) => d.leaveMasterId)).toEqual([before.leaveMasterId, LOP.leaveMasterId, after.leaveMasterId]);
      }
    });
  }

  it('ignores the leave types’ own ticks (paid ticks off, LOP tick off)', () => {
    expect(sandwichTypeFor(CL, CL, SUKI)?.asLop).toBe(true);
    expect(sandwichTypeFor(CL, LOP_OFF, SUKI)).toEqual(LOP_OFF);
  });

  it('a holiday still stays paid when the company says holidays never count', () => {
    const out = fillOffDays(line(['2026-12-05', 'WORK', 1], ['2026-12-06', 'HOLIDAY', null], ['2026-12-07', 'WORK', 1]), sukiTypeOf, { ...SUKI, holidays: 'NEVER' }, LOP.leaveMasterId);
    expect(out[1].leaveMasterId).toBeNull();
  });

  it('without a LOP type to use, a paid-both-sides off day stays an off day', () => {
    const out = fillOffDays(line(['2026-12-05', 'WORK', 1], ['2026-12-06', 'WEEKLY_OFF', null], ['2026-12-07', 'WORK', 4]), sukiTypeOf, SUKI);
    expect(out[1].leaveMasterId).toBeNull();
  });

  it('a day the approver halved on either side → no sandwich, the off day stays off', () => {
    for (const halfAt of [0, 2]) {
      const days = line(['2026-12-05', 'WORK', 1], ['2026-12-06', 'WEEKLY_OFF', null], ['2026-12-07', 'WORK', 3]);
      days[halfAt] = { ...days[halfAt], half: halfAt === 0 ? 'SECOND' : 'FIRST' };
      expect(fillOffDays(days, sukiTypeOf, SUKI, LOP.leaveMasterId)[1].leaveMasterId).toBeNull();
    }
  });

  it('lopTypeId picks the unpaid type', () => {
    expect(lopTypeId([{ id: 1, isPaid: true }, { id: 3, isPaid: false }])).toBe(3);
    expect(lopTypeId([{ id: 1, isPaid: true }])).toBeNull();
  });

  it('is kept when stored', () => {
    expect(toSandwichRule({ acrossRequests: true, mixedTypes: 'ALWAYS_LOP', holidays: 'LIKE_WEEKLY_OFF' })).toEqual(SUKI);
  });
});

describe('toSandwichRule', () => {
  it('falls back to the old behaviour for a missing or odd row', () => {
    expect(toSandwichRule(null)).toEqual(DEFAULT_SANDWICH_RULE);
    expect(toSandwichRule({ acrossRequests: true, mixedTypes: 'WHATEVER', holidays: 'NEVER' })).toEqual({ acrossRequests: true, mixedTypes: 'LOP_WINS', holidays: 'NEVER' });
  });
});
