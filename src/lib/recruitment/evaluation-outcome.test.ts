import { describe, expect, it } from 'vitest';
import { nextRoundNumber } from './evaluation-outcome';

// The master as in the Suki DB: two level rows per round for rounds 1-3, one for round 4.
const LEVELS = [
  { id: 1, sequenceNo: 1 }, { id: 5, sequenceNo: 1 },
  { id: 2, sequenceNo: 2 }, { id: 6, sequenceNo: 2 },
  { id: 3, sequenceNo: 3 }, { id: 7, sequenceNo: 3 },
  { id: 4, sequenceNo: 4 },
];

describe('nextRoundNumber', () => {
  it('points at the next round after the first one passes', () => {
    expect(nextRoundNumber(LEVELS, new Set(), 5)).toBe(2);
  });
  it('counts a round as passed when either of its two level rows is', () => {
    expect(nextRoundNumber(LEVELS, new Set([5]), 7)).toBe(2);
    expect(nextRoundNumber(LEVELS, new Set([5, 6]), 7)).toBe(4);
  });
  it('is null once the last round has passed - the candidate moves on to documents', () => {
    expect(nextRoundNumber(LEVELS, new Set([5, 6, 7]), 4)).toBeNull();
  });
});
