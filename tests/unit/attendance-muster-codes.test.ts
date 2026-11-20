/**
 * Muster-format attendance sheet codes (2026-11-20): what the drop-down offers
 * and how a filled cell is read back.
 */
import { describe, expect, it } from 'vitest';
import { MUSTER_STATUS_CODES, musterCodeForStatus, musterLeaveEntries, parseMusterCell } from '@/lib/attendanceMusterCodes';

const leaves = musterLeaveEntries([
  { code: 'CL', name: 'Casual Leave' },
  { code: 'sl', name: 'Sick Leave' },
  { code: 'LOP', name: 'Loss of Pay leave' }, // clashes with the LOP status code
  { code: 'CL', name: 'Duplicate' },
  { code: '', name: 'No code' },
]);

describe('leave codes', () => {
  it('lists each leave type once, full day and half day, and moves a clashing code aside', () => {
    expect(leaves).toEqual([
      { full: 'CL', half: 'CL/2', name: 'Casual Leave' },
      { full: 'SL', half: 'SL/2', name: 'Sick Leave' },
      { full: 'L-LOP', half: 'L-LOP/2', name: 'Loss of Pay leave' },
    ]);
  });
});

describe('reading a cell', () => {
  it('blank is skipped', () => {
    expect(parseMusterCell('', leaves)).toBeNull();
    expect(parseMusterCell(null, leaves)).toBeNull();
    expect(parseMusterCell('   ', leaves)).toBeNull();
  });
  it('day codes become statuses, in any case', () => {
    expect(parseMusterCell('P', leaves)).toEqual({ status: 'Present' });
    expect(parseMusterCell('hd', leaves)).toEqual({ status: 'HalfDay' });
    expect(parseMusterCell(' lop ', leaves)).toEqual({ status: 'LOP' });
    expect(parseMusterCell('WO', leaves)).toEqual({ status: 'WeeklyOff' });
    expect(parseMusterCell('L', leaves)).toEqual({ status: 'Leave' });
  });
  it('leave codes become Leave with the type, /2 for half a day', () => {
    expect(parseMusterCell('CL', leaves)).toEqual({ status: 'Leave', leaveType: 'CL', halfDay: false });
    expect(parseMusterCell('sl/2', leaves)).toEqual({ status: 'Leave', leaveType: 'SL', halfDay: true });
    expect(parseMusterCell('L-LOP', leaves)).toEqual({ status: 'Leave', leaveType: 'LOP', halfDay: false });
  });
  it('anything else is passed on for the server to judge', () => {
    expect(parseMusterCell('Present', leaves)).toEqual({ status: 'Present' });
    expect(parseMusterCell('XYZ', leaves)).toEqual({ status: 'XYZ' });
  });
});

describe('writing a cell', () => {
  it('saved statuses show as their code; no record is blank', () => {
    expect(musterCodeForStatus('Present')).toBe('P');
    expect(musterCodeForStatus('Leave')).toBe('L');
    expect(musterCodeForStatus('NoRecord')).toBe('');
    expect(musterCodeForStatus(null)).toBe('');
    expect(musterCodeForStatus('CompOff')).toBe('CompOff');
  });
  it('every code reads back as the status it was written from', () => {
    for (const c of MUSTER_STATUS_CODES) expect(parseMusterCell(musterCodeForStatus(c.status), leaves)).toEqual({ status: c.status });
  });
});
