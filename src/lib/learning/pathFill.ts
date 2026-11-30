/**
 * Learning path auto-fill (2026-11-30, Suresh): pick a skill and the level to
 * reach, and the path gets that skill's published courses in level order —
 * the course that reaches the lowest level first (e.g. React Fundamentals
 * L1 → L2, then React 19 L2 → L3). Level ranges no course covers come back as
 * gaps so HR can see which course is still missing.
 */

export interface FillCourse {
  id: number;
  title: string;
  status: string;
  skillId: number | null;
  skillFromLevelId: number | null;
  skillLevelOnCompletionId: number | null;
}

export interface FillLevel { id: number; levelNumber: number }

/** A run of levels no published course takes the learner to, e.g. { from: 1, to: 1 }. */
export interface LevelGap { from: number; to: number }

export interface SkillFill {
  /** Course ids in the order to take them. */
  courseIds: number[];
  gaps: LevelGap[];
}

/**
 * The published courses of `skillId` that end at or below `targetLevel`
 * (level numbers, not ids), ordered by the level they reach, then the level
 * they start from, then title. "Any level" counts as starting from 0.
 */
export function fillFromSkill(courses: FillCourse[], levels: FillLevel[], skillId: number, targetLevel: number): SkillFill {
  const num = new Map(levels.map((l) => [l.id, l.levelNumber]));
  const picked = courses
    .filter((c) => c.status === 'PUBLISHED' && c.skillId === skillId && c.skillLevelOnCompletionId != null)
    .map((c) => ({
      c,
      from: c.skillFromLevelId == null ? 0 : (num.get(c.skillFromLevelId) ?? 0),
      to: num.get(c.skillLevelOnCompletionId as number) ?? 0,
    }))
    .filter((x) => x.to > 0 && x.to <= targetLevel)
    .sort((a, b) => a.to - b.to || a.from - b.from || a.c.title.localeCompare(b.c.title));

  const gaps: LevelGap[] = [];
  let reached = 0;
  for (const x of picked) {
    // The course starts above what the earlier courses reach: nothing gets the learner there.
    if (x.from > reached) gaps.push({ from: reached + 1, to: x.from });
    reached = Math.max(reached, x.to);
  }
  if (reached < targetLevel) gaps.push({ from: reached + 1, to: targetLevel });
  return { courseIds: picked.map((x) => x.c.id), gaps };
}

/** "Any → L1", "L2 → L3"; null when the course has no "to" level. */
export function levelStepText(fromLevel: number | null, toLevel: number | null): string | null {
  if (toLevel == null) return null;
  return `${fromLevel == null ? 'Any' : `L${fromLevel}`} → L${toLevel}`;
}

/** "Level 1", "Levels 1–2, 4". Empty string when there are no gaps. */
export function gapsText(gaps: LevelGap[]): string {
  if (gaps.length === 0) return '';
  const parts = gaps.map((g) => (g.from === g.to ? `${g.from}` : `${g.from}–${g.to}`));
  const single = gaps.length === 1 && gaps[0].from === gaps[0].to;
  return `${single ? 'Level' : 'Levels'} ${parts.join(', ')}`;
}
