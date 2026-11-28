/**
 * Learning masters rules (2026-11-28, docs/LEARNING_MASTERS_2026-11-28.md).
 *
 *   Score bands: a test score % maps to the skill level reached. A skill's own
 *   bands replace the company default; below the lowest band nothing is raised.
 *   Bands must climb: a higher score never gives a lower level.
 *
 *   Learning roles: who may ASSIGN training, REVIEW test results and SIGN_OFF
 *   practicals — a login role (everyone), the reporting manager (own team) or
 *   the department head (own department).
 *
 * Pure functions — no database — unit tested in tests/unit/learning-skill-rules.test.ts.
 */

export interface Band { minScore: number; levelId: number }
export interface LevelRef { id: number; levelNumber: number; name: string }

/** The bands that apply to a skill: its own when it has any, else the company default. */
export function bandsFor(all: Array<Band & { skillId: number | null }>, skillId: number | null): Band[] {
  const own = skillId ? all.filter((b) => b.skillId === skillId) : [];
  const use = own.length ? own : all.filter((b) => b.skillId == null);
  return use.map((b) => ({ minScore: Number(b.minScore), levelId: b.levelId })).sort((a, b) => b.minScore - a.minScore);
}

/** The level a score reaches, or null when it is below every band. */
export function levelForScore(bands: Band[], score: number): number | null {
  const hit = [...bands].sort((a, b) => b.minScore - a.minScore).find((b) => score >= b.minScore);
  return hit ? hit.levelId : null;
}

/** Checks a band list for saving. Returns the clean list or an error. */
export function cleanBands(raw: unknown, levels: LevelRef[]): { bands: Band[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Bands must be a list' };
  const byId = new Map(levels.map((l) => [l.id, l]));
  const out: Band[] = [];
  for (const [i, r] of raw.entries()) {
    const b = (r ?? {}) as Record<string, unknown>;
    const min = Number(b.minScore);
    const levelId = Number(b.levelId);
    if (!Number.isFinite(min) || min < 0 || min > 100) return { error: `Row ${i + 1}: score must be 0–100` };
    if (Math.round(min * 100) !== min * 100) return { error: `Row ${i + 1}: score has at most 2 decimals` };
    if (!byId.has(levelId)) return { error: `Row ${i + 1}: choose a level` };
    out.push({ minScore: min, levelId });
  }
  if (new Set(out.map((b) => b.minScore)).size !== out.length) return { error: 'Two rows have the same score' };
  if (new Set(out.map((b) => b.levelId)).size !== out.length) return { error: 'Two rows give the same level' };
  const sorted = [...out].sort((a, b) => a.minScore - b.minScore);
  for (let i = 1; i < sorted.length; i++) {
    if (byId.get(sorted[i]!.levelId)!.levelNumber <= byId.get(sorted[i - 1]!.levelId)!.levelNumber) {
      return { error: 'A higher score must give a higher level' };
    }
  }
  return { bands: sorted.reverse() };
}

/* ── Learning roles ─────────────────────────────────────────────────────── */

export const LEARNING_ACTIONS = ['ASSIGN', 'REVIEW', 'SIGN_OFF'] as const;
export type LearningAction = (typeof LEARNING_ACTIONS)[number];
export const LEARNING_WHO = ['ROLE', 'REPORTING_MANAGER', 'DEPARTMENT_HEAD'] as const;
export type LearningWho = (typeof LEARNING_WHO)[number];

export interface RoleRule { action: LearningAction; who: LearningWho; roleId: number | null }

/** Checks the rule list for saving (unknown actions / roles dropped as errors, duplicates removed). */
export function cleanRoleRules(raw: unknown, roleIds: Set<number>): { rules: RoleRule[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Rules must be a list' };
  const seen = new Set<string>();
  const out: RoleRule[] = [];
  for (const r of raw) {
    const x = (r ?? {}) as Record<string, unknown>;
    const action = String(x.action) as LearningAction;
    const who = String(x.who) as LearningWho;
    if (!(LEARNING_ACTIONS as readonly string[]).includes(action)) return { error: `Unknown action ${String(x.action)}` };
    if (!(LEARNING_WHO as readonly string[]).includes(who)) return { error: `Unknown "who" ${String(x.who)}` };
    const roleId = who === 'ROLE' ? Number(x.roleId) : null;
    if (who === 'ROLE' && !roleIds.has(roleId!)) return { error: 'Unknown login role' };
    const key = `${action}|${who}|${roleId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ action, who, roleId });
  }
  return { rules: out };
}

/**
 * Defaults when a company has saved no rules: HR-side roles do everything (as
 * today), and reporting managers may review and sign off for their own team.
 */
export const DEFAULT_ROLE_RULES: Array<{ action: LearningAction; who: LearningWho }> = [
  { action: 'REVIEW', who: 'REPORTING_MANAGER' },
  { action: 'SIGN_OFF', who: 'REPORTING_MANAGER' },
];

export const EXPIRY_ACTIONS = ['DROP_LEVEL', 'FLAG'] as const;
