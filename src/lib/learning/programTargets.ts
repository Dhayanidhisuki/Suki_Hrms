/**
 * What a classroom training program raises when someone passes it (pure, tested).
 *
 * A program can be linked to a skill, a competency, or both. Each linked item is
 * raised on its own rule:
 *   - SKILL      → Score Bands, then practical sign-off when the skill needs one
 *                  (learning masters 2026-11-28, applyTrainingResult).
 *   - COMPETENCY → the direct promotion (assessment level / one level up).
 * Before 2026-11-29 a program with both links raised only the competency, so the
 * skill never moved and its practical check never started. Skill comes first.
 */

export type ProgramItem = { itemType: 'SKILL' | 'COMPETENCY'; itemId: number };

export function programTargets(program: { skillId?: number | null; competencyId?: number | null } | null | undefined): ProgramItem[] {
  if (!program) return [];
  const out: ProgramItem[] = [];
  if (program.skillId) out.push({ itemType: 'SKILL', itemId: program.skillId });
  if (program.competencyId) out.push({ itemType: 'COMPETENCY', itemId: program.competencyId });
  return out;
}
