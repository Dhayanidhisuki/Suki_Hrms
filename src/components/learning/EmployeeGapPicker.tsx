'use client';

/**
 * Raise Training Need → "Gaps for <name>".
 *
 * Picking an employee loads their open skill and competency gaps (the Skill
 * Matrix rows for their job), the training linked to each gap (Training
 * Catalogue level steps for skills, the classroom program for competencies)
 * and anything already raised or under way. One click fills the need form.
 * Read-only: it only calls existing GET endpoints.
 */

import { useEffect, useState } from 'react';
import { ChartColumn, Monitor, Presentation, Target } from 'lucide-react';
import { StatusBadge } from '@/components/ui';
import { humanizeStatus } from '@/hooks/useStatusTabs';

export type GapItemType = 'SKILL' | 'COMPETENCY';

export interface EmployeeGap {
  key: string;
  itemType: GapItemType;
  itemId: number;
  name: string;
  category: string;
  designation: string;
  currentLevelId: number | null;
  currentNumber: number;
  requiredLevelId: number;
  requiredNumber: number;
  gap: number;
  classroom: { id: number; name: string } | null;
  online: { id: number; title: string } | null;
  /** An open need for this item ("Submitted", "Approved" …), or an online course in progress. */
  underWay: string | null;
}

export interface EmployeeGapLookup {
  employeeId: number;
  gaps: EmployeeGap[];
  /** The job has skill / competency levels set (false: nothing to compare against). */
  hasRequirements: boolean;
  designation: string;
  error: string | null;
}

interface MatrixRow {
  itemType: GapItemType;
  competencyId: number; // skill id on SKILL rows
  competencyName: string;
  category: string;
  designationName: string;
  currentLevelId: number | null;
  currentLevelNumber: number;
  requiredLevelId: number;
  requiredLevelNumber: number;
  gap: number;
}
interface CatalogueItem { type: 'ONLINE' | 'CLASSROOM'; id: number; title: string; status: string; skillId: number | null; fromLevelId: number | null; toLevelId: number | null }
interface Catalogue { items: CatalogueItem[]; levels: { id: number; levelNumber: number }[] }
interface ProgramRow { id: number; name: string; competencyId: number | null; isActive?: boolean }
interface NeedRow { skillId: number | null; competencyId: number | null; status: string }
interface AssignedRow { employeeId: number; skillId: number; kind: 'ONLINE' | 'CLASSROOM'; title: string; progressPct: number | null }

const OPEN_NEED = new Set(['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED']);

const getJson = <T,>(url: string): Promise<T | null> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

/**
 * The training that best fits a skill gap: it starts at or below the current
 * level and ends above it, the smallest step first. Falls back to any
 * training linked to the skill.
 */
function bestStep(items: CatalogueItem[], current: number, levelNo: Map<number, number>): CatalogueItem | null {
  if (!items.length) return null;
  const num = (id: number | null) => (id == null ? null : levelNo.get(id) ?? null);
  const fits = items
    .filter((x) => {
      const from = num(x.fromLevelId);
      const to = num(x.toLevelId);
      return (from == null || from <= current) && (to == null || to > current);
    })
    .sort((a, b) => (num(a.toLevelId) ?? 99) - (num(b.toLevelId) ?? 99));
  return fits[0] ?? items[0];
}

/** Gap size → the need form's Gap Level. */
export const gapLevelOf = (gap: number) => (gap >= 3 ? 'CRITICAL' : gap === 2 ? 'HIGH' : 'MEDIUM');

/**
 * Loads one employee's gaps. Catalogue and programs are company-wide and are
 * fetched once per page visit.
 */
export function useEmployeeGaps(employeeId: number | null) {
  const [lookup, setLookup] = useState<EmployeeGapLookup | null>(null);
  const [shared, setShared] = useState<{ catalogue: Catalogue | null; programs: ProgramRow[] | null } | null>(null);

  useEffect(() => {
    if (employeeId == null) return;
    let alive = true;
    void Promise.all([
      getJson<{ data: MatrixRow[] }>(`/api/skill-matrix?view=employee&employeeId=${employeeId}`),
      shared ? Promise.resolve(shared.catalogue) : getJson<Catalogue>('/api/training-catalogue'),
      shared ? Promise.resolve(shared.programs) : getJson<ProgramRow[]>('/api/training-programs?full=1'),
      getJson<{ data: NeedRow[] }>(`/api/training-needs?employeeId=${employeeId}&limit=200`),
      getJson<{ assigned: AssignedRow[] }>('/api/skill-gaps'),
    ]).then(([matrix, catalogue, programs, needs, underWay]) => {
      if (!alive) return;
      if (!shared) setShared({ catalogue, programs });
      const rows = Array.isArray(matrix?.data) ? matrix.data : [];
      const levelNo = new Map((catalogue?.levels ?? []).map((l) => [l.id, l.levelNumber]));
      const items = catalogue?.items ?? [];
      const openNeeds = (needs?.data ?? []).filter((n) => OPEN_NEED.has(n.status));
      const online = (underWay?.assigned ?? []).filter((a) => a.employeeId === employeeId && a.kind === 'ONLINE');

      const gaps: EmployeeGap[] = rows
        .filter((r) => r.gap > 0)
        .map((r) => {
          const id = r.competencyId;
          let classroom: EmployeeGap['classroom'] = null;
          let course: EmployeeGap['online'] = null;
          let underWayText: string | null = null;
          if (r.itemType === 'SKILL') {
            const forSkill = items.filter((x) => x.skillId === id);
            const room = bestStep(forSkill.filter((x) => x.type === 'CLASSROOM' && x.status === 'ACTIVE'), r.currentLevelNumber, levelNo);
            const web = bestStep(forSkill.filter((x) => x.type === 'ONLINE' && x.status === 'PUBLISHED'), r.currentLevelNumber, levelNo);
            classroom = room ? { id: room.id, name: room.title } : null;
            course = web ? { id: web.id, title: web.title } : null;
            const need = openNeeds.find((n) => n.skillId === id);
            const enrol = online.find((a) => a.skillId === id);
            underWayText = need ? `Need ${humanizeStatus(need.status).toLowerCase()}` : enrol ? `Online ${Math.round(enrol.progressPct ?? 0)}%` : null;
          } else {
            const prog = (programs ?? []).find((p) => p.competencyId === id && p.isActive !== false);
            classroom = prog ? { id: prog.id, name: prog.name } : null;
            const need = openNeeds.find((n) => n.competencyId === id && n.skillId == null);
            underWayText = need ? `Need ${humanizeStatus(need.status).toLowerCase()}` : null;
          }
          return {
            key: `${r.itemType}-${id}`,
            itemType: r.itemType,
            itemId: id,
            name: r.competencyName,
            category: r.category,
            designation: r.designationName,
            currentLevelId: r.currentLevelId,
            currentNumber: r.currentLevelNumber,
            requiredLevelId: r.requiredLevelId,
            requiredNumber: r.requiredLevelNumber,
            gap: r.gap,
            classroom,
            online: course,
            underWay: underWayText,
          };
        })
        // Not yet raised first, then the biggest gap, skills before competencies.
        .sort((a, b) => Number(!!a.underWay) - Number(!!b.underWay) || b.gap - a.gap || (a.itemType === b.itemType ? 0 : a.itemType === 'SKILL' ? -1 : 1) || a.name.localeCompare(b.name));

      setLookup({
        employeeId,
        gaps,
        hasRequirements: rows.length > 0,
        designation: rows[0]?.designationName ?? '',
        error: matrix ? null : 'Could not load the skill matrix for this employee.',
      });
    });
    return () => { alive = false; };
    // `shared` is a cache: refetching gaps when it fills would double the calls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  const current = employeeId != null && lookup?.employeeId === employeeId ? lookup : null;
  return { lookup: current, loading: employeeId != null && !current };
}

/** The values a gap puts into the need form. */
export function needValuesFromGap(employeeId: number, g: EmployeeGap, year: number): Record<string, string | number> {
  const isSkill = g.itemType === 'SKILL';
  const method = g.classroom && g.online ? 'Online + Classroom' : g.online ? 'Online' : g.classroom ? 'Classroom' : '';
  const reason = [
    `${g.name}: level ${g.currentNumber} now, the ${g.designation} job needs level ${g.requiredNumber}.`,
    g.online ? `Online course available: ${g.online.title}.` : '',
  ].filter(Boolean).join(' ');
  return {
    employeeId,
    source: isSkill ? 'SKILL_GAP' : 'COMPETENCY_GAP',
    skillId: isSkill ? g.itemId : '',
    competencyId: isSkill ? '' : g.itemId,
    currentLevelId: g.currentLevelId ?? '',
    requiredLevelId: g.requiredLevelId,
    gapLevel: gapLevelOf(g.gap),
    priority: g.gap >= 2 ? 'HIGH' : 'MEDIUM',
    trainingProgramId: g.classroom?.id ?? '',
    proposedMethod: method,
    reason,
    category: g.category && g.category !== '—' ? g.category : '',
    tnaYear: year,
  };
}

function LevelPill({ n, tone }: { n: number; tone: 'warning' | 'success' }) {
  return (
    <span
      className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
      style={{
        backgroundColor: `var(--color-${tone}-bg)`,
        color: `var(--color-${tone}-text)`,
        borderColor: `color-mix(in srgb, var(--color-${tone}) 35%, transparent)`,
      }}
    >
      L{n}
    </span>
  );
}

export default function EmployeeGapPicker({ firstName, lookup, loading, pickedKey, onPick }: {
  firstName: string;
  lookup: EmployeeGapLookup | null;
  loading: boolean;
  pickedKey: string | null;
  onPick: (gap: EmployeeGap) => void;
}) {
  const box = 'rounded-xl border px-3 py-3 text-xs';
  const boxStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' };

  if (loading) {
    return (
      <div className={box} style={boxStyle} role="status">
        Looking up {firstName}&apos;s skill and competency gaps…
      </div>
    );
  }
  if (!lookup) return null;
  if (lookup.error) {
    return <div className={box} style={{ ...boxStyle, color: 'var(--color-danger-text)' }}>{lookup.error} Fill the form by hand.</div>;
  }
  if (!lookup.hasRequirements) {
    return (
      <div className={box} style={boxStyle}>
        No skill or competency levels are set for {firstName}&apos;s job yet, so there is no gap to fill from. Set them in
        Skill Matrix requirements, or fill the form by hand (Mandatory, New Joining, Refresher…).
      </div>
    );
  }
  if (!lookup.gaps.length) {
    return (
      <div className={box} style={boxStyle}>
        <b style={{ color: 'var(--color-success-text)' }}>No gaps.</b> {firstName} meets every level the {lookup.designation} job needs.
        You can still raise a need for another reason (Mandatory, Refresher, Promotion…).
      </div>
    );
  }

  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
        <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
          {firstName}&apos;s gaps · {lookup.designation}
          <span className="ml-1.5 font-normal" style={{ color: 'var(--text-muted)' }}>
            {lookup.gaps.length} open — pick one to fill the form
          </span>
        </p>
      </div>
      <ul role="list" className="max-h-64 space-y-1.5 overflow-y-auto p-3">
        {lookup.gaps.map((g) => {
          const picked = g.key === pickedKey;
          const Icon = g.itemType === 'SKILL' ? ChartColumn : Target;
          return (
            <li key={g.key}>
              <button
                type="button"
                aria-pressed={picked}
                onClick={() => onPick(g)}
                className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                  picked ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone={g.itemType === 'SKILL' ? 'info' : 'accent'} size="xs">
                    <Icon className="mr-0.5 inline h-3 w-3" aria-hidden />
                    {g.itemType === 'SKILL' ? 'Skill' : 'Competency'}
                  </StatusBadge>
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{g.name}</span>
                  <LevelPill n={g.currentNumber} tone="warning" />
                  <span aria-hidden style={{ color: 'var(--text-muted)' }}>→</span>
                  <LevelPill n={g.requiredNumber} tone="success" />
                  <StatusBadge tone={g.gap >= 2 ? 'danger' : 'warning'} size="xs">gap {g.gap}</StatusBadge>
                  {g.underWay && <StatusBadge tone="neutral" size="xs">{g.underWay}</StatusBadge>}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {g.classroom && (
                    <span className="inline-flex items-center gap-1"><Presentation className="h-3 w-3" aria-hidden />Classroom: {g.classroom.name}</span>
                  )}
                  {g.online && (
                    <span className="inline-flex items-center gap-1"><Monitor className="h-3 w-3" aria-hidden />Online: {g.online.title}</span>
                  )}
                  {!g.classroom && !g.online && (
                    <span>
                      No training linked yet — {g.itemType === 'SKILL' ? 'add a level step in Training Catalogue' : 'link a classroom program to this competency'}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="border-t px-3 py-2 text-[11px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
        Skill gaps close online or in a classroom. Competency gaps go to a classroom program — online courses link to skills only.
      </p>
    </div>
  );
}
