import { describe, expect, it } from 'vitest';
import { previewSandwich, type PreviewType } from './SandwichPreview';
import { DEFAULT_SANDWICH_RULE, type SandwichRule } from '@/lib/leave/sandwichRules';

const CL: PreviewType = { id: 1, code: 'CL', name: 'Casual Leave', isPaid: true, countsSandwich: true };
const EL: PreviewType = { id: 2, code: 'EL', name: 'Earned Leave', isPaid: true, countsSandwich: false };
const LOP: PreviewType = { id: 3, code: 'LOP', name: 'Loss of Pay', isPaid: false, countsSandwich: true };

const rule = (r: Partial<SandwichRule> = {}): SandwichRule => ({ ...DEFAULT_SANDWICH_RULE, ...r });
const one = { satHoliday: false, separate: false };
/** Sat and Sun as codes, '-' = stays a paid off day. */
const weekend = (res: ReturnType<typeof previewSandwich>) => res.days.slice(2, 4).map((d) => d.type?.code ?? '-');

describe('previewSandwich', () => {
  it('same type with its tick on counts Sat/Sun as that type', () => {
    const res = previewSandwich(rule(), CL, CL, one);
    expect(weekend(res)).toEqual(['CL', 'CL']);
    expect(res.total).toBe(4);
    expect(res.days[0].type).toBeNull();
    expect(res.days[5].type).toBeNull();
  });

  it('same type with its tick off leaves Sat/Sun paid', () => {
    const res = previewSandwich(rule(), EL, EL, one);
    expect(weekend(res)).toEqual(['-', '-']);
    expect(res.total).toBe(2);
    expect(res.reason).toContain('tick is off');
  });

  it('mixed types follow the company rule', () => {
    expect(weekend(previewSandwich(rule({ mixedTypes: 'LOP_WINS' }), CL, LOP, one))).toEqual(['LOP', 'LOP']);
    expect(weekend(previewSandwich(rule({ mixedTypes: 'PAID_SIDE' }), CL, LOP, one))).toEqual(['CL', 'CL']);
    expect(weekend(previewSandwich(rule({ mixedTypes: 'NONE' }), CL, LOP, one))).toEqual(['-', '-']);
    expect(weekend(previewSandwich(rule({ mixedTypes: 'ALWAYS_LOP' }), CL, LOP, one))).toEqual(['LOP', 'LOP']);
    expect(weekend(previewSandwich(rule({ mixedTypes: 'ALWAYS_LOP' }), CL, CL, { ...one, lop: LOP }))).toEqual(['LOP', 'LOP']);
  });

  it('mixed types with neither tick on stay paid', () => {
    const elNoTick: PreviewType = { ...EL, id: 4 };
    const res = previewSandwich(rule(), EL, elNoTick, one);
    expect(weekend(res)).toEqual(['-', '-']);
    expect(res.reason).toContain('neither');
  });

  it('a holiday is never counted when the rule says so', () => {
    const res = previewSandwich(rule({ holidays: 'NEVER' }), CL, CL, { satHoliday: true, separate: false });
    expect(weekend(res)).toEqual(['-', 'CL']);
    expect(res.days[2].kind).toBe('HOLIDAY');
    expect(res.reason).toContain('never counted');
  });

  it('separate requests only join when the rule is on', () => {
    const sep = { satHoliday: false, separate: true };
    expect(weekend(previewSandwich(rule({ acrossRequests: false }), CL, CL, sep))).toEqual(['-', '-']);
    expect(weekend(previewSandwich(rule({ acrossRequests: true }), CL, CL, sep))).toEqual(['CL', 'CL']);
  });

  it('adds up the parts', () => {
    const res = previewSandwich(rule(), CL, LOP, one);
    expect(res.parts.map((p) => [p.type.code, p.days])).toEqual([['CL', 1], ['LOP', 3]]);
    expect(res.total).toBe(4);
  });
});
