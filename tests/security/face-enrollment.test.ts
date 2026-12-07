// Face enrollment scoring rules (pure — no database, no face model). Lives in this no-DB suite so CI runs it.
import { describe, expect, it } from 'vitest';
import { bestMatch, galleryAgreement, identityMatch, punchRejection, selfUploadRule, setConsistency, shouldLearn } from '@/lib/faceScoring';

// Toy embeddings: cosine similarity of 2-D unit vectors at an angle.
const v = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
const cos = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]!;

describe('bestMatch', () => {
  it('picks the closest enrolled photo, not the first', () => {
    const refs = [{ pose: 'front', embedding: v(0) }, { pose: 'left', embedding: v(40) }, { pose: 'right', embedding: v(-40) }];
    expect(bestMatch(v(35), refs, cos)).toEqual({ pose: 'left', score: 1 });
  });
  it('a turned head still matches through the side photo', () => {
    const refs = [{ pose: 'front', embedding: v(0) }, { pose: 'left', embedding: v(60) }];
    const r = bestMatch(v(55), refs, cos)!;
    expect(r.pose).toBe('left');
    expect(r.score).toBeGreaterThan(cos(v(55), v(0)));
  });
  it('is null with no reference photos', () => {
    expect(bestMatch(v(0), [], cos)).toBeNull();
  });
});

describe('setConsistency', () => {
  it('is high when every photo resembles at least one other (side views vs straight)', () => {
    expect(setConsistency([v(0), v(25), v(-25), v(10), v(-10)], cos)).toBeGreaterThan(0.9);
  });
  it('drops when one photo is a different person', () => {
    expect(setConsistency([v(0), v(10), v(-10), v(5), v(120)], cos)).toBeLessThan(0.6);
  });
  it('is null for a single photo', () => {
    expect(setConsistency([v(0)], cos)).toBeNull();
  });
});

describe('galleryAgreement', () => {
  const gallery = [{ pose: 'front', embedding: v(0) }, { pose: 'left', embedding: v(30) }];
  it('is the weakest new photo’s best match', () => {
    expect(galleryAgreement([v(0), v(30), v(90)], gallery, cos)).toBe(Math.round(cos(v(90), v(30)) * 100) / 100);
  });
  it('is null when nothing is enrolled yet', () => {
    expect(galleryAgreement([v(0)], [], cos)).toBeNull();
  });
});

describe('selfUploadRule', () => {
  const now = new Date('2026-11-10T10:00:00Z');
  const later = new Date('2026-11-12T10:00:00Z');
  const earlier = new Date('2026-11-09T10:00:00Z');
  it('anyone without photos in use can set them up once', () => {
    expect(selfUploadRule({ hasActive: false, allowedUntil: null, now })).toBe('first');
  });
  it('photos in use are locked — the employee must ask HR', () => {
    expect(selfUploadRule({ hasActive: true, allowedUntil: null, now })).toBe('locked');
  });
  it('an update HR allowed opens it once', () => {
    expect(selfUploadRule({ hasActive: true, allowedUntil: later, now })).toBe('allowed');
  });
  it('an unused allowance closes when it expires', () => {
    expect(selfUploadRule({ hasActive: true, allowedUntil: earlier, now })).toBe('locked');
  });
});

describe('shouldLearn', () => {
  it('learns a strong match against enrolled photos', () => {
    expect(shouldLearn({ matchedPose: 'front', score: 0.85, learnThreshold: 0.8 })).toBe(true);
  });
  it('never learns from the profile-photo fallback', () => {
    expect(shouldLearn({ matchedPose: 'profile', score: 0.95, learnThreshold: 0.8 })).toBe(false);
  });
  it('skips weak matches and near-copies', () => {
    expect(shouldLearn({ matchedPose: 'left', score: 0.7, learnThreshold: 0.8 })).toBe(false);
    expect(shouldLearn({ matchedPose: 'left', score: 0.99, learnThreshold: 0.8 })).toBe(false);
  });
});

describe('punchRejection', () => {
  it('refuses a different person measured against enrolled photos', () => {
    expect(punchRejection({ check: 'mismatch', matched: 'down' })).toMatch(/^Different person/);
    expect(punchRejection({ check: 'mismatch', matched: 'auto' })).toMatch(/^Different person/);
  });
  it('refuses no face, several faces and a photo of a photo', () => {
    for (const check of ['noface', 'multiple', 'spoof', 'small']) expect(punchRejection({ check, matched: null })).toBeTruthy();
  });
  it('accepts the account holder', () => {
    expect(punchRejection({ check: 'match', matched: 'front' })).toBeNull();
  });
  it('refuses an employee with no face photos set up and no usable profile photo', () => {
    expect(punchRejection({ check: 'noprofile', matched: null })).toMatch(/^Set up your face photos/);
  });
  it('does not lock anyone out when the face model itself fails', () => {
    expect(punchRejection({ check: 'error', matched: null })).toBeNull();
    // Profile-photo fallback (no enrolled photos) stays a warning for HR.
    expect(punchRejection({ check: 'mismatch', matched: 'profile' })).toBeNull();
  });
});

describe('identityMatch', () => {
  // A stranger who happens to sit close to the side photo, but far from the straight one
  // (Suki, 11 Nov 2026: 62% vs "turned left", 48% vs straight).
  const refs = [{ pose: 'front', embedding: v(0) }, { pose: 'left', embedding: v(60) }, { pose: 'up', embedding: v(-50) }];
  it('ignores side / up / down photos when deciding who it is', () => {
    expect(bestMatch(v(58), refs, cos)!.pose).toBe('left');
    const id = identityMatch(v(58), refs, cos)!;
    expect(id.pose).toBe('front');
    expect(id.score).toBeLessThan(bestMatch(v(58), refs, cos)!.score);
  });
  it('counts learned recent punches alongside the straight photo', () => {
    expect(identityMatch(v(20), [...refs, { pose: 'auto', embedding: v(21) }], cos)!.pose).toBe('auto');
  });
  it('falls back to every photo when a set has no straight photo', () => {
    expect(identityMatch(v(58), refs.slice(1), cos)!.pose).toBe('left');
  });
});
