/**
 * Rating scale band (BRD §21 — configurable, never hard-coded). A goal set's
 * final score is an achievement % (0-120 by default, see the cycle's cap), so
 * bands are expressed on that same % scale, e.g. A+ = 90-120.
 */

import { z } from 'zod';

export const ratingScaleSchema = z
  .object({
    code: z.string().trim().min(1).max(20).transform((s) => s.toUpperCase()),
    label: z.string().trim().min(1).max(60),
    grade: z.string().trim().min(1).max(10),
    minScore: z.coerce.number().min(0).max(999),
    maxScore: z.coerce.number().min(0).max(999),
    sortOrder: z.coerce.number().int().min(0).max(999).default(0),
    // Soft calibration guideline: % of employees expected in this band (blank = none).
    guidelinePct: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().min(0).max(100).nullable()).default(null),
    // z.coerce.boolean() would turn the string "false" into true.
    isActive: z.preprocess((v) => (v === 'false' ? false : v === 'true' ? true : v), z.boolean()).default(true),
  })
  .refine((v) => v.maxScore >= v.minScore, { message: 'Max score must be at or above min score', path: ['maxScore'] });

export type RatingScaleInput = z.infer<typeof ratingScaleSchema>;

/** Active bands must not overlap, or a score could resolve to two grades. */
export function findOverlap(
  band: { minScore: number; maxScore: number },
  others: Array<{ code: string; minScore: number; maxScore: number }>,
): string | null {
  const hit = others.find((o) => band.minScore <= o.maxScore && band.maxScore >= o.minScore);
  return hit ? hit.code : null;
}
