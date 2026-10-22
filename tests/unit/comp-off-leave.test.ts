import { describe, expect, it } from 'vitest';
import { compOffWorkedOn, workedOnColumns } from '@/lib/compOffLeave';

const row = (code: string, reason: string | null) => ({ reason, leaveMaster: { code } });

describe('compOffWorkedOn', () => {
  it('returns the worked day for a Comp-Off application', () => {
    expect(compOffWorkedOn(row('COMPOFF', 'Worked on 2026-10-11'))).toBe('2026-10-11');
  });

  it('ignores other leave types even if the reason looks the same', () => {
    expect(compOffWorkedOn(row('CL', 'Worked on 2026-10-11'))).toBeNull();
  });

  it('is null when the reason is anything else', () => {
    expect(compOffWorkedOn(row('COMPOFF', 'went to a wedding'))).toBeNull();
    expect(compOffWorkedOn(row('COMPOFF', null))).toBeNull();
  });
});

describe('workedOnColumns', () => {
  it('adds no column when no row is a Comp-Off with a worked day', () => {
    expect(workedOnColumns([row('CL', null), row('COMPOFF', 'old free text')])).toEqual([]);
  });

  it('adds one "Worked On" column when any row has it, dashing the others', () => {
    const rows = [row('COMPOFF', 'Worked on 2026-10-11'), row('CL', null)];
    const cols = workedOnColumns(rows);
    expect(cols).toHaveLength(1);
    expect(cols[0].label).toBe('Worked On');
    expect(cols[0].render?.(rows[0])).toBe('11 Oct 2026');
    expect(cols[0].render?.(rows[1])).toBe('—');
  });
});
