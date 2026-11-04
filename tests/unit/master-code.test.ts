/**
 * typedOrNextCode (src/lib/master-code.ts) — the uniform Add rule for a
 * master's code: typed wins unless taken, blank gets the next in sequence.
 */

import { describe, it, expect } from 'vitest';
import { typedOrNextCode } from '@/lib/master-code';

describe('typedOrNextCode', () => {
  it('generates the next code when the field is left blank', () => {
    expect(typedOrNextCode('', ['DEPT001', 'DEPT004', 'IT'], 'DEPT')).toEqual({ code: 'DEPT005' });
    expect(typedOrNextCode(undefined, [], 'DEPT')).toEqual({ code: 'DEPT001' });
    expect(typedOrNextCode('   ', ['GATE01'], 'GATE', 2)).toEqual({ code: 'GATE02' });
  });

  it('keeps a typed code, trimmed', () => {
    expect(typedOrNextCode('  IT ', ['DEPT001'], 'DEPT')).toEqual({ code: 'IT' });
  });

  it('rejects a typed code that is already taken, ignoring case', () => {
    expect(typedOrNextCode('it', ['IT'], 'DEPT')).toEqual({ error: 'Code "it" is already in use' });
  });
});
