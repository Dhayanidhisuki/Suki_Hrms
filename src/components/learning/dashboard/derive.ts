/**
 * Display-side shaping for the Training Dashboard overview blocks that read
 * existing GET endpoints (/api/skill-matrix, /api/employee-skill-levels,
 * /api/skills). Pure — no fetching, no writes.
 */

/** The fields of a /api/skill-matrix row the dashboard uses. */
export interface MatrixRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  itemType: 'COMPETENCY' | 'SKILL';
  competencyId: number;
  competencyName: string;
  category: string;
  gap: number;
  gapStatus: 'met' | 'open' | 'critical';
}

/** The fields of a /api/employee-skill-levels row the dashboard uses (dates arrive as ISO strings). */
export interface EmployeeLevelRow {
  employeeId: number;
  skillId: number;
  levelAchievedAt: string | null;
  expiredAt: string | null;
  skill: { id: number; name: string } | null;
  currentLevel: { levelNumber: number; name: string } | null;
}

/** The fields of a /api/skills row the dashboard uses. */
export interface SkillInfo { id: number; validityMonths: number | null }

const DAY = 86_400_000;
const NO_CATEGORY = 'Uncategorised';
const NO_DEPARTMENT = 'No department';

const skillRows = (rows: MatrixRow[]) => rows.filter((r) => r.itemType === 'SKILL');
const categoryOf = (r: MatrixRow) => (r.category && r.category !== '—' ? r.category : NO_CATEGORY);
const departmentOf = (r: MatrixRow) => (r.departmentName && r.departmentName !== '—' ? r.departmentName : NO_DEPARTMENT);

export interface Heatmap {
  departments: { name: string; total: number }[];
  categories: { name: string; total: number }[];
  /** Open gaps in a department × category, or null when no one there needs a skill of that category. */
  cell: (department: string, category: string) => number | null;
  max: number;
  totalGaps: number;
}

/** Open skill gaps (employee × required skill below level) by department and skill category. */
export function gapHeatmap(rows: MatrixRow[]): Heatmap {
  const counts = new Map<string, number>();
  const deptTotals = new Map<string, number>();
  const catTotals = new Map<string, number>();
  for (const r of skillRows(rows)) {
    const d = departmentOf(r);
    const c = categoryOf(r);
    const key = `${d}\u0000${c}`;
    const open = r.gapStatus !== 'met' ? 1 : 0;
    counts.set(key, (counts.get(key) ?? 0) + open);
    deptTotals.set(d, (deptTotals.get(d) ?? 0) + open);
    catTotals.set(c, (catTotals.get(c) ?? 0) + open);
  }
  const sorted = (m: Map<string, number>) => [...m.entries()]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return {
    departments: sorted(deptTotals),
    categories: sorted(catTotals),
    cell: (d, c) => counts.get(`${d}\u0000${c}`) ?? null,
    max: Math.max(0, ...counts.values()),
    totalGaps: [...deptTotals.values()].reduce((n, v) => n + v, 0),
  };
}

export interface TopGap { skillId: number; name: string; category: string; short: number; critical: number }

/** Skills with the most people below the required level. */
export function topSkillGaps(rows: MatrixRow[], limit = 5): TopGap[] {
  const by = new Map<number, TopGap>();
  for (const r of skillRows(rows)) {
    if (r.gapStatus === 'met') continue;
    let g = by.get(r.competencyId);
    if (!g) { g = { skillId: r.competencyId, name: r.competencyName, category: categoryOf(r), short: 0, critical: 0 }; by.set(r.competencyId, g); }
    g.short += 1;
    if (r.gapStatus === 'critical') g.critical += 1;
  }
  return [...by.values()]
    .sort((a, b) => b.short - a.short || b.critical - a.critical || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export interface ExpiringLevel {
  key: string;
  employeeName: string;
  employeeCode: string;
  skillName: string;
  levelName: string | null;
  until: Date;
  daysLeft: number;
}

/**
 * Required skill levels whose validity (Skill.validityMonths from the day the
 * level was reached) ends within `days` — the same rule the dashboard's
 * "expiring (30 days)" count uses, listed per person.
 */
export function expiringLevels(levels: EmployeeLevelRow[], skills: SkillInfo[], rows: MatrixRow[], now: Date, days = 30): ExpiringLevel[] {
  const validity = new Map(skills.map((s) => [s.id, s.validityMonths]));
  const people = new Map<number, { name: string; code: string }>();
  const required = new Set<string>();
  for (const r of skillRows(rows)) {
    required.add(`${r.employeeId}|${r.competencyId}`);
    if (!people.has(r.employeeId)) people.set(r.employeeId, { name: r.employeeName, code: r.employeeCode });
  }
  const end = now.getTime() + days * DAY;
  const out: ExpiringLevel[] = [];
  for (const l of levels) {
    if (l.expiredAt || !l.levelAchievedAt) continue;
    const months = validity.get(l.skillId);
    if (!months) continue;
    if (!required.has(`${l.employeeId}|${l.skillId}`)) continue;
    const until = new Date(l.levelAchievedAt);
    until.setMonth(until.getMonth() + months);
    if (until.getTime() < now.getTime() || until.getTime() > end) continue;
    const who = people.get(l.employeeId);
    out.push({
      key: `${l.employeeId}|${l.skillId}`,
      employeeName: who?.name ?? `Employee #${l.employeeId}`,
      employeeCode: who?.code ?? '',
      skillName: l.skill?.name ?? 'Skill',
      levelName: l.currentLevel?.name ?? null,
      until,
      daysLeft: Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY)),
    });
  }
  return out.sort((a, b) => a.until.getTime() - b.until.getTime() || a.employeeName.localeCompare(b.employeeName));
}
