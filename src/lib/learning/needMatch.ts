/**
 * Which training needs belong to a closed gap (pure, tested).
 *
 * A training need names the item it is for: a competency (appraisal / competency
 * gaps) or a skill (Skill Matrix gaps, auto-assign, classroom programs). When the
 * employee reaches the required level of that item, its open needs are resolved.
 * Before 2026-11-29 only competency needs were matched, so needs raised for a skill
 * stayed open after the level went up and the Skill Matrix kept showing
 * "training under way".
 */

/** Statuses a need can be in while it still waits for training. */
export const RESOLVABLE_NEED_STATUSES = ['SUBMITTED', 'APPROVED', 'PLANNED'] as const;

/** The need field to match for a closed gap on this item. */
export function needItemFilter(itemType: 'COMPETENCY' | 'SKILL', itemId: number): { competencyId: number } | { skillId: number } {
  return itemType === 'COMPETENCY' ? { competencyId: itemId } : { skillId: itemId };
}
