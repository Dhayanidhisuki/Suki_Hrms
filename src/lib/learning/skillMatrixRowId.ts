/**
 * Row id for one Skill Matrix line (GET /api/skill-matrix). A line is not a
 * database row — it is one employee × one competency or skill requirement —
 * so the id is built from those three facts.
 *
 * The old formula (employee × 1,000,000 + competency, employee × 2,000,000 +
 * skill) collided across the two kinds: employee 2 / competency 8 and
 * employee 1 / skill 8 were both 2,000,008. Here the kind takes its own slot,
 * (employee × 2 + kind) × 10,000,000 + item, so two lines share an id only if
 * they are the same employee, kind and item. Stays a safe integer for
 * employee ids up to ~450 million; item ids must stay below 10 million.
 */
export type SkillMatrixItemType = 'COMPETENCY' | 'SKILL';

const ITEM_SLOT = 10_000_000;

export function skillMatrixRowId(employeeId: number, itemType: SkillMatrixItemType, itemId: number): number {
  return (employeeId * 2 + (itemType === 'SKILL' ? 1 : 0)) * ITEM_SLOT + itemId;
}
