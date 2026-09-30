/**
 * Name rendering. Employee.lastName is a required column, so users with no
 * surname type a placeholder — "-" in this database — and every screen that
 * concatenated first + last rendered "Suresh -".
 */

import { describe, it, expect } from 'vitest';
import { displayName, displayNameWithCode } from '@/lib/displayName';

describe('displayName', () => {
  it('joins the parts that exist', () => {
    expect(displayName({ firstName: 'Lingu', lastName: 'Prasath' })).toBe('Lingu Prasath');
    expect(displayName({ firstName: 'Asha', middleName: 'R', lastName: 'Kumar' })).toBe('Asha R Kumar');
  });

  it('drops a placeholder surname instead of printing it', () => {
    for (const ph of ['-', '--', '.', 'NA', 'n/a', 'NIL', 'null']) {
      expect(displayName({ firstName: 'Suresh', lastName: ph }), ph).toBe('Suresh');
    }
  });

  it('ignores surrounding whitespace on a placeholder', () => {
    expect(displayName({ firstName: 'Divya', lastName: '  -  ' })).toBe('Divya');
  });

  it('keeps real short surnames that merely look odd', () => {
    // These exist in this database and must not be mistaken for placeholders.
    expect(displayName({ firstName: 'Test', lastName: 'Case' })).toBe('Test Case');
    expect(displayName({ firstName: 'Tranche', lastName: 'Zero' })).toBe('Tranche Zero');
  });

  it('never leaves a stray double space from an empty middle name', () => {
    expect(displayName({ firstName: 'Gokul', middleName: '', lastName: 'M' })).toBe('Gokul M');
    expect(displayName({ firstName: 'Gokul', middleName: null, lastName: null })).toBe('Gokul');
  });

  it('handles null, undefined and empty input without throwing', () => {
    expect(displayName(null)).toBe('');
    expect(displayName(undefined)).toBe('');
    expect(displayName({})).toBe('');
    expect(displayName({ firstName: null, lastName: null })).toBe('');
  });
});

describe('displayNameWithCode', () => {
  it('appends the employee code', () => {
    expect(displayNameWithCode({ firstName: 'Suresh', lastName: '-', employeeCode: 'EMP027' }))
      .toBe('Suresh (EMP027)');
  });

  it('falls back to the code alone when there is no usable name', () => {
    expect(displayNameWithCode({ firstName: '-', lastName: '-', employeeCode: 'EMP001' })).toBe('EMP001');
  });

  it('omits the brackets when there is no code', () => {
    expect(displayNameWithCode({ firstName: 'Divya', lastName: '-' })).toBe('Divya');
  });
});
