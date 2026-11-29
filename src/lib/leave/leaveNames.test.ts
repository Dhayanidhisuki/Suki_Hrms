import { describe, it, expect } from 'vitest';
import { leaveLabel, leaveShortName } from './leaveNames';

describe('leaveShortName', () => {
  it('uses a code that is already a word of letters', () => {
    expect(leaveShortName({ code: 'CL', name: 'Casual Leave' })).toBe('CL');
    expect(leaveShortName({ code: 'lop', name: 'Loss of Pay' })).toBe('LOP');
  });
  it('never shows a numbered code like LT01 — uses the name’s initials', () => {
    expect(leaveShortName({ code: 'LT01', name: 'Casual Leave' })).toBe('CL');
    expect(leaveShortName({ code: 'LT05', name: 'Loss of Pay' })).toBe('LOP');
    expect(leaveShortName({ code: 'LT07', name: 'Leave Without Pay' })).toBe('LWP');
  });
  it('comp-off is CO', () => {
    expect(leaveShortName({ code: 'COMPOFF', name: 'Compensatory Off' })).toBe('CO');
  });
  it('a one-word name', () => {
    expect(leaveShortName({ code: 'LT09', name: 'Bereavement' })).toBe('BER');
    expect(leaveShortName({ code: 'X1', name: 'Sick' })).toBe('SICK');
  });
});

describe('leaveLabel', () => {
  it('short name and full name', () => {
    expect(leaveLabel({ code: 'LT01', name: 'Casual Leave' })).toBe('CL — Casual Leave');
  });
  it('just the name when the short form adds nothing', () => {
    expect(leaveLabel({ code: 'X1', name: 'Sick' })).toBe('Sick');
  });
});
