'use client';

/**
 * Skill Matrix — grid (the manufacturing learning cycle's start, docs/LEARNING_MASTERS_2026-11-28.md).
 *
 * Employees down, skills across (grouped by category); each cell is "current / required"
 * coloured by how far short. Click a cell: a side panel to rate the level, see what is
 * under way, and assign a matching training from the Training Catalogue (online or
 * classroom) to that employee — or to everyone short on that skill. Matching uses the
 * catalogue's level step (from → to). Who may assign follows the Learning Roles master.
 * Data: /api/skill-matrix (gaps), /api/training-catalogue, /api/skill-gaps, /api/skills
 * (sign-off / validity, read only — optional).
 * Layout follows the Stitch design (docs/STITCH_PROMPT_LEARNING_2026-11-29.md, Prompt 0 + H1).
 */

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, Check, CheckCircle2, ClipboardCheck, Clock, MonitorPlay, Presentation, Search, Star, TrendingUp, TriangleAlert, Zap } from 'lucide-react';
import { Alert, Button, Checkbox, Drawer, InfoTip, KPICard, KPIGrid, PageHeader, PreviewButton } from '@/components/ui';
import { exportReportXlsx, reportXlsxBlob, type Cell, type ReportXlsxMeta } from '@/lib/reportXlsx';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import '@/components/learning/learning.css';

interface Row {
  employeeId: number; employeeCode: string; employeeName: string; departmentName: string; designationName: string;
  itemType: 'COMPETENCY' | 'SKILL'; competencyId: number; competencyName: string; category: string;
  requiredLevelId: number; requiredLevelNumber: number; requiredLevelName: string;
  currentLevelId: number | null; currentLevelNumber: number; currentLevelName: string;
  gap: number; gapStatus: 'met' | 'open' | 'critical';
}
interface Training { key: string; type: 'ONLINE' | 'CLASSROOM'; id: number; title: string; status: string; length: string | null; skillId: number | null; fromLevelId: number | null; toLevelId: number | null }
interface Level { id: number; levelNumber: number; name: string }
interface Assigned { employeeId: number; skillId: number; kind: 'ONLINE' | 'CLASSROOM'; title: string; status: string; progressPct: number | null }
interface SkillInfo { id: number; practicalSignOff?: boolean; validityMonths?: number | null; expiryAction?: string | null }
/** A test result waiting in Approvals → Test Review (GET /api/course-test-review, read only). */
interface ReviewRow { lesson: { isFinal: boolean } | null; course: { title: string } | null; result: 'PASS' | 'FAIL'; scorePct: number }

/* ── Gap tracker: where this employee is in the cycle, and the one next move ── */

type StepState = 'done' | 'current' | 'todo' | 'skip';
interface Step { title: string; detail: string; state: StepState }
interface NextMove { text: string; who: string; href?: string; action?: string }

/**
 * The six steps of the cycle for one employee × skill, worked out from what the grid
 * already knows (gap, training under way, practical check) plus the final test waiting
 * in Test Review. Pure, so the panel only draws it.
 */
function trackGap(input: {
  first: string; cur: number; curName: string; req: number; reqName: string; met: boolean;
  online: Assigned | undefined; classroom: Assigned | undefined; signOff: boolean; needsSignOff: boolean | undefined;
  finalTest: ReviewRow | undefined; hasMatches: boolean;
}): { steps: Step[]; next: NextMove } {
  const { first, cur, req, met, online, classroom, signOff, needsSignOff, finalTest } = input;
  const assigned = !!online || !!classroom;
  // How far along: 1 gap · 2 assigned · 3 learning · 4 result accepted · 5 practical · 6 raised
  const at = met ? 7 : signOff ? 5 : finalTest ? 4 : assigned ? 3 : 2;
  const state = (n: number): StepState => (n < at ? 'done' : n === at ? 'current' : 'todo');
  const route = online ? 'online' : classroom ? 'classroom' : null;

  const steps: Step[] = [
    { title: 'Gap found', detail: met ? `At L${cur} — the job needs L${req}` : `L${cur || '–'} now · the job needs L${req}`, state: 'done' },
    { title: 'Training assigned', detail: online ? online.title : classroom ? classroom.title : 'Nothing assigned yet', state: state(2) },
    {
      title: route === 'classroom' ? 'Classroom session' : 'Learning',
      detail: online ? `${first}: ${Math.round(online.progressPct ?? 0)}% of the course done`
        : classroom ? `Need ${classroom.status.toLowerCase()} — plan a session and nominate`
        : 'The employee does the course or attends the session',
      state: state(3),
    },
    {
      title: route === 'classroom' ? 'Assessment passed' : 'Final test accepted',
      detail: finalTest ? `${finalTest.result === 'PASS' ? 'Passed' : 'Failed'} with ${Math.round(finalTest.scorePct)}% — waiting for HR`
        : route === 'classroom' ? 'Trainer records the score' : 'HR or the manager accepts it in Test Review',
      state: state(4),
    },
    needsSignOff === false
      ? { title: 'Practical check', detail: 'Not needed for this skill', state: 'skip' }
      : { title: 'Practical check', detail: 'Supervisor ticks the checklist on the machine', state: state(5) },
    { title: 'Level raised', detail: met ? `L${cur} reached — gap closed` : `Reaches L${req} — the Skill Matrix turns green`, state: met ? 'done' : 'todo' },
  ];

  let next: NextMove;
  if (met) next = { text: `Nothing to do. ${first} is at the level the job needs.`, who: '—' };
  else if (signOff) next = { text: `The supervisor watches ${first} do the job and ticks the checklist. Passed raises the level.`, who: 'Reporting manager or HR', href: '/approvals/learning/practical-signoff', action: 'Open Practical Sign-off' };
  else if (finalTest?.result === 'PASS') next = { text: `Accept ${first}'s final test (${Math.round(finalTest.scorePct)}%). The score then sets the new level.`, who: 'HR or reporting manager', href: '/approvals/learning/test-review', action: 'Open Test Review' };
  else if (finalTest) next = { text: `${first} failed the final test (${Math.round(finalTest.scorePct)}%). Order a retest with a reason.`, who: 'HR or reporting manager', href: '/approvals/learning/test-review', action: 'Open Test Review' };
  else if (online) next = { text: `${first} finishes the course — ${Math.round(online.progressPct ?? 0)}% done. ${first} opens it in Services → Learning.`, who: first, href: '/learning/course-progress', action: 'See course progress' };
  else if (classroom) next = { text: `Plan a session for "${classroom.title}" and nominate ${first}. After it, record the assessment score.`, who: 'HR', href: '/learning/training-calendar', action: 'Open Classroom Sessions' };
  else if (input.hasMatches) next = { text: `Pick the matching training below and assign it to ${first}.`, who: 'HR or reporting manager' };
  else next = { text: `No training in the catalogue covers this skill and level yet. Link one first.`, who: 'HR', href: '/masters/learning/training-catalogue', action: 'Open Training Catalogue' };
  return { steps, next };
}

function GapTracker({ name, steps, next }: { name: string; steps: Step[]; next: NextMove }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>Where {name} is</h3>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{steps.filter((s) => s.state === 'done').length} of {steps.filter((s) => s.state !== 'skip').length} steps done</span>
      </div>
      <ol className="relative rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          const dot: CSSProperties = s.state === 'done' ? { backgroundColor: 'var(--color-success)', borderColor: 'var(--color-success)', color: 'var(--primary-foreground)' }
            : s.state === 'current' ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: 'var(--primary-foreground)', boxShadow: '0 0 0 4px color-mix(in srgb, var(--primary) 18%, transparent)' }
            : s.state === 'skip' ? { borderColor: 'var(--border-strong)', borderStyle: 'dashed', color: 'var(--text-subtle)' }
            : { borderColor: 'var(--border-strong)', color: 'var(--text-subtle)' };
          return (
            <li key={s.title} className="relative flex gap-3 pb-3 last:pb-0" aria-current={s.state === 'current' ? 'step' : undefined}>
              {!last && <span aria-hidden className="absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-0.5" style={{ backgroundColor: s.state === 'done' ? 'var(--color-success)' : 'var(--border-main)' }} />}
              <span className="relative z-[1] inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold" style={dot}>
                {s.state === 'done' ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="block text-sm font-semibold" style={{ color: s.state === 'todo' || s.state === 'skip' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                  {s.title}{s.state === 'current' && <span className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>Now</span>}
                </span>
                <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 rounded-2xl border p-3" style={{ borderColor: 'color-mix(in srgb, var(--primary) 40%, transparent)', backgroundColor: 'var(--primary-light)' }}>
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden /> Next move
        </div>
        <p className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{next.text}</p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Who: <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{next.who}</span></span>
          {next.href && next.action && (
            <Link href={next.href} className="learn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)' }}>
              {next.action} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

// Department / Designation come from the row (always present); Employee Type needs the
// employee directory and is left out when it can't be read. Levels are a current
// snapshot (no rated-on date), so the grid has no period filter.
const ROW_FILTERS: FilterDef<Row>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.departmentName, width: 'w-48' },
  { key: 'designation', label: 'Designations', get: (r) => r.designationName, width: 'w-48' },
];
const CATEGORY_FILTER: FilterDef<Row> = { key: 'category', label: 'Categories', get: (r) => r.category, width: 'w-48' };

const cellKey = (employeeId: number, type: string, id: number) => `${employeeId}|${type}|${id}`;
/** Excel colours for a "current/required" cell — the same meaning as the grid (Met / 1 short / 2+ short / not rated). */
const XLSX_TONE = {
  met: { fill: '#CDEFDC', color: '#14532D' },
  open: { fill: '#FCE6B8', color: '#7C4A03' },
  critical: { fill: '#F9CFCF', color: '#7F1D1D' },
  none: { fill: '#EEF1F5', color: '#64748B' },
};
function levelCellTone(value: Cell): keyof typeof XLSX_TONE | null {
  const m = typeof value === 'string' ? value.match(/^(–|\d+)\/(\d+)$/) : null;
  if (!m) return null;
  if (m[1] === '–') return 'none';
  const gap = Number(m[2]) - Number(m[1]);
  return gap <= 0 ? 'met' : gap === 1 ? 'open' : 'critical';
}

type Tone = 'met' | 'open' | 'critical' | 'none';
/** Cell chip colours: soft fill, matching border, strong text — theme tokens only (4 themes + dark mode). */
const TONE: Record<Tone, { bg: string; border: string; fg: string; label: string }> = {
  met: { bg: 'var(--color-success-bg)', border: 'color-mix(in srgb, var(--color-success) 45%, transparent)', fg: 'var(--color-success-text)', label: 'Met' },
  open: { bg: 'var(--color-warning-bg)', border: 'color-mix(in srgb, var(--color-warning) 50%, transparent)', fg: 'var(--color-warning-text)', label: '1 level short' },
  critical: { bg: 'var(--color-danger-bg)', border: 'color-mix(in srgb, var(--color-danger) 45%, transparent)', fg: 'var(--color-danger-text)', label: '2+ levels short' },
  none: { bg: 'var(--bg-subtle)', border: 'var(--border-strong)', fg: 'var(--text-muted)', label: 'Not rated' },
};
/** "Not needed for this job" — a hatched, empty cell. */
const HATCH = 'repeating-linear-gradient(135deg, var(--bg-subtle) 0 6px, transparent 6px 12px)';
/** Avatar colours, picked from the employee id so a person keeps the same colour. */
const AVATAR = ['var(--primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-info)', 'var(--color-danger)'];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function Avatar({ id, name, size = 'md' }: { id: number; name: string; size?: 'md' | 'lg' }) {
  const c = AVATAR[id % AVATAR.length];
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-xs'}`}
      style={{ backgroundColor: `color-mix(in srgb, ${c} 14%, var(--bg-card))`, color: c }}>
      {initials(name)}
    </span>
  );
}

/** Small uppercase heading used in the side panel. */
function PanelHeading({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>{children}</h3>
      {right}
    </div>
  );
}

export default function SkillGridPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [assigned, setAssigned] = useState<Assigned[]>([]);
  const [signOffs, setSignOffs] = useState<Array<{ employeeId: number; skillId: number }>>([]);
  const [canAssign, setCanAssign] = useState<'ALL' | number[]>([]);
  const [skillInfo, setSkillInfo] = useState<Map<number, SkillInfo>>(new Map());
  const [itemType, setItemType] = useState<'SKILL' | 'COMPETENCY'>('SKILL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [rateLevel, setRateLevel] = useState<number | ''>('');
  const [pick, setPick] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyGaps, setOnlyGaps] = useState(false);
  // Results waiting in Test Review for the open cell's employee (for the tracker's step 4).
  const [review, setReview] = useState<{ key: string; rows: ReviewRow[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ view: 'employee' });
      const [m, t, g, s] = await Promise.all([
        fetch(`/api/skill-matrix?${q}`), fetch('/api/training-catalogue'), fetch('/api/skill-gaps'),
        // Sign-off / validity for the side panel; optional (a manager may not read the master).
        fetch('/api/skills').catch(() => null),
      ]);
      const mb = await m.json().catch(() => ({}));
      if (!m.ok) throw new Error(mb.error ?? 'Could not load the skill matrix');
      setRows(mb.data ?? []);
      if (t.ok) { const tb = await t.json(); setTrainings(tb.items ?? []); setLevels(tb.levels ?? []); }
      if (g.ok) { const gb = await g.json(); setAssigned(gb.assigned ?? []); setSignOffs(gb.signOffs ?? []); setCanAssign(gb.canAssign ?? []); }
      if (s?.ok) { const sb = await s.json().catch(() => ({})); setSkillInfo(new Map(((sb.data ?? []) as SkillInfo[]).map((x) => [x.id, x]))); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load');
    } finally {
      setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(
    () => [...ROW_FILTERS, ...employeeOrgFilters<Row>(dir, (r) => dir.byId.get(r.employeeId), ['employeeType']), CATEGORY_FILTER],
    [dir],
  );
  const ofType = useMemo(() => rows.filter((r) => r.itemType === itemType), [rows, itemType]);
  // The KPIs, the grid's rows and columns all follow these filters.
  const f = useTableFilters(ofType, filterDefs);
  const shown = f.filtered;
  const employees = useMemo(() => {
    const m = new Map<number, { id: number; name: string; code: string; dept: string; role: string }>();
    for (const r of shown) if (!m.has(r.employeeId)) m.set(r.employeeId, { id: r.employeeId, name: r.employeeName, code: r.employeeCode, dept: r.departmentName, role: r.designationName });
    return [...m.values()];
  }, [shown]);
  // Columns grouped by category (A–Z), skills A–Z inside a category.
  const items = useMemo(() => {
    const m = new Map<number, { id: number; name: string; category: string }>();
    for (const r of shown) if (!m.has(r.competencyId)) m.set(r.competencyId, { id: r.competencyId, name: r.competencyName, category: r.category?.trim() || 'Other' });
    return [...m.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [shown]);
  const groups = useMemo(() => {
    const out: Array<{ category: string; span: number }> = [];
    for (const it of items) {
      const last = out[out.length - 1];
      if (last && last.category === it.category) last.span += 1; else out.push({ category: it.category, span: 1 });
    }
    return out;
  }, [items]);
  const byCell = useMemo(() => new Map(shown.map((r) => [cellKey(r.employeeId, r.itemType, r.competencyId), r])), [shown]);
  const level = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);
  const scale = useMemo(() => [...levels].sort((a, b) => a.levelNumber - b.levelNumber), [levels]);

  // Search and "Only gaps" narrow the grid's rows only; the KPIs stay on the filters above.
  const gridEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (q && !`${e.name} ${e.code}`.toLowerCase().includes(q)) return false;
      if (onlyGaps && !items.some((it) => { const r = byCell.get(cellKey(e.id, itemType, it.id)); return !!r && r.gapStatus !== 'met'; })) return false;
      return true;
    });
  }, [employees, search, onlyGaps, items, byCell, itemType]);

  /** The grid as a formatted workbook: one row per employee, "current/required" per item, coloured like the screen. */
  const gridTable = (): [string[], Cell[][], ReportXlsxMeta] => {
    const fixed = ['Emp ID', 'Employee', 'Department', 'Designation'];
    const headers = [...fixed, ...items.map((it) => it.name), 'Met', 'Short'];
    const rows: Cell[][] = employees.map((e) => {
      let met = 0, short = 0;
      const cells = items.map((it) => {
        const r = byCell.get(cellKey(e.id, itemType, it.id));
        if (!r) return '';
        if (r.currentLevelId != null && r.currentLevelNumber >= r.requiredLevelNumber) met += 1; else short += 1;
        return `${r.currentLevelId == null ? '–' : r.currentLevelNumber}/${r.requiredLevelNumber}`;
      });
      return [e.code, e.name, e.dept ?? '', e.role ?? '', ...cells, met, short];
    });
    const first = fixed.length;
    return [headers, rows, {
      title: itemType === 'SKILL' ? 'Skill Matrix' : 'Competency Matrix',
      subtitle: `Current / required level · ${employees.length} employees · green met, amber 1 level short, red 2+ short, grey not rated`,
      columns: headers.map((_, i) => (i < first ? (i === 1 ? { width: 24 } : { width: 16 }) : i >= headers.length - 2 ? { width: 8, center: true } : { width: 12, center: true })),
      cellStyle: (col, value) => {
        if (col < first || col >= headers.length - 2) return col === headers.length - 1 && Number(value) > 0 ? { color: '#B91C1C', bold: true } : null;
        const t = levelCellTone(value);
        return t ? { ...XLSX_TONE[t], bold: true } : null;
      },
    }];
  };
  const assignedFor = (employeeId: number, skillId: number) => assigned.filter((a) => a.employeeId === employeeId && a.skillId === skillId);
  const signOffPending = (employeeId: number, skillId: number) => signOffs.some((s) => s.employeeId === employeeId && s.skillId === skillId);
  const mayAssign = (employeeId: number) => canAssign === 'ALL' || canAssign.includes(employeeId);

  // KPIs
  const total = shown.length;
  const met = shown.filter((r) => r.gapStatus === 'met').length;
  const gaps = shown.filter((r) => r.gapStatus !== 'met');
  const gapDepartments = new Set(gaps.map((r) => r.departmentName).filter(Boolean)).size;
  const underWay = gaps.filter((r) => r.itemType === 'SKILL' && (assignedFor(r.employeeId, r.competencyId).length || signOffPending(r.employeeId, r.competencyId))).length;
  const singlePerson = items.filter((it) => shown.filter((r) => r.competencyId === it.id && r.gapStatus === 'met').length === 1).length;

  const cur = sel ? byCell.get(sel) ?? null : null;
  const matches = useMemo(() => {
    if (!cur || cur.itemType !== 'SKILL') return [];
    const now = cur.currentLevelNumber;
    return trainings
      .filter((t) => t.skillId === cur.competencyId && t.toLevelId && (level.get(t.toLevelId)?.levelNumber ?? 0) > now)
      .map((t) => {
        const from = t.fromLevelId ? level.get(t.fromLevelId)?.levelNumber ?? null : null;
        const to = level.get(t.toLevelId!)?.levelNumber ?? 0;
        // Best fit: starts at their level (or any level) and is the next step up.
        const fits = from == null || from <= now;
        return { ...t, from, to, fits };
      })
      .sort((a, b) => Number(b.fits) - Number(a.fits) || a.to - b.to);
  }, [cur, trainings, level]);
  const assignable = (t: { type: string; status: string }) => !(t.type === 'ONLINE' && t.status !== 'PUBLISHED');
  // The picked training; until one is picked, the first assignable match (best fit first).
  const chosen = matches.find((m) => m.key === pick) ?? matches.find(assignable) ?? null;

  const assign = async (t: { type: 'ONLINE' | 'CLASSROOM'; id: number; title: string }, employeeIds: number[]) => {
    if (!cur) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/skill-gaps', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId: cur.competencyId, employeeIds, training: { type: t.type, id: t.id }, dueDate: dueDate || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not assign');
      setNotice(`${t.title}: ${body.assigned} assigned${body.already ? `, ${body.already} already had it` : ''}${t.type === 'CLASSROOM' ? ' — it now waits in classroom planning' : ''}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign');
    } finally {
      setBusy(false);
    }
  };

  const rate = async () => {
    if (!cur || rateLevel === '') return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/skill-matrix', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId: cur.employeeId, competencyId: cur.competencyId, itemType: cur.itemType, currentLevelId: rateLevel }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save the level');
      setNotice(`${cur.employeeName} · ${cur.competencyName} rated.`);
      setRateLevel('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  const shortOnColumn = cur ? shown.filter((r) => r.competencyId === cur.competencyId && r.itemType === cur.itemType && r.gapStatus !== 'met' && mayAssign(r.employeeId)) : [];
  const openCell = (k: string) => {
    setSel(k); setRateLevel(''); setPick(null); setReview(null);
    const r = byCell.get(k);
    if (r?.itemType !== 'SKILL') return;
    // Read only; a caller who may not review gets a 403 and the tracker just skips step 4's detail.
    fetch(`/api/course-test-review?status=PENDING&employeeId=${r.employeeId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((b) => { if (Array.isArray(b?.data)) setReview({ key: k, rows: b.data as ReviewRow[] }); })
      .catch(() => {});
  };
  const closePanel = useCallback(() => setSel(null), []);

  const curTone: Tone = !cur ? 'none' : cur.currentLevelId == null ? 'none' : cur.gapStatus;
  const curSkill = cur && cur.itemType === 'SKILL' ? skillInfo.get(cur.competencyId) : undefined;
  const curUnderWay = cur && cur.itemType === 'SKILL' ? assignedFor(cur.employeeId, cur.competencyId) : [];
  const curSignOff = cur && cur.itemType === 'SKILL' ? signOffPending(cur.employeeId, cur.competencyId) : false;
  const showAssign = !!cur && cur.itemType === 'SKILL' && cur.gapStatus !== 'met';
  const firstName = cur?.employeeName.split(/\s+/)[0] ?? '';
  const levelName = (n: number) => scale.find((l) => l.levelNumber === n)?.name ?? '';
  const tracker = cur && cur.itemType === 'SKILL' ? (() => {
    const online = curUnderWay.find((a) => a.kind === 'ONLINE');
    const classroom = curUnderWay.find((a) => a.kind === 'CLASSROOM');
    const onlineTitles = new Set(curUnderWay.filter((a) => a.kind === 'ONLINE').map((a) => a.title));
    const finalTest = review?.key === sel ? review.rows.find((x) => x.lesson?.isFinal && x.course && onlineTitles.has(x.course.title)) : undefined;
    return trackGap({
      first: firstName, cur: cur.currentLevelId == null ? 0 : cur.currentLevelNumber, curName: cur.currentLevelName,
      req: cur.requiredLevelNumber, reqName: cur.requiredLevelName, met: cur.gapStatus === 'met',
      online, classroom, signOff: curSignOff, needsSignOff: curSkill ? !!curSkill.practicalSignOff : undefined,
      finalTest, hasMatches: matches.length > 0,
    });
  })() : null;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Learning" title="Skill Matrix"
        description={<>Click a cell to rate the level or assign training for that gap.<InfoTip text="How it works: rate a level → if it is below what the job needs, assign a training from the Training Catalogue → when the employee passes, the score sets the new level (Score Bands), after a practical sign-off if the skill needs one." /></>}
        actions={(
          <span className="flex items-center gap-2">
            <PreviewButton source={() => reportXlsxBlob(...gridTable())} fileName="skill-matrix-grid.xlsx" title="Skill Matrix" disabled={!employees.length} />
            <Button variant="secondary" disabled={!employees.length} onClick={() => void exportReportXlsx(...gridTable())}>Export Excel</Button>
          </span>
        )} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <KPIGrid columns={4}>
        <KPICard label="Requirements met" value={total ? `${Math.round((met / total) * 100)}%` : '—'} tone="success" icon={<CheckCircle2 className="h-4 w-4" />}
          subtitle={total ? `${met} of ${total} requirements` : 'No requirements yet'} />
        <KPICard label="Open gaps" value={gaps.length} tone="warning" icon={<TrendingUp className="h-4 w-4" />}
          subtitle={gapDepartments ? `Across ${gapDepartments} department${gapDepartments === 1 ? '' : 's'}` : 'No gaps'} />
        <KPICard label="Training under way" value={underWay} tone="info" icon={<BookOpen className="h-4 w-4" />}
          subtitle="Course, classroom or sign-off" />
        <KPICard label="Only one person qualified" value={singlePerson} tone="danger" icon={<TriangleAlert className="h-4 w-4" />}
          badge={singlePerson ? 'Single-point risk' : undefined} subtitle="Skills only one person meets" />
      </KPIGrid>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <label className="relative min-w-[14rem] flex-1 sm:max-w-xs">
          <span className="sr-only">Search employee</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-subtle)' }} aria-hidden />
          <input type="search" className="form-control pl-9" placeholder="Search employee…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {f.controls}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Show" className="inline-flex rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            {(['SKILL', 'COMPETENCY'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={itemType === t}
                onClick={() => { setItemType(t); setSel(null); }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
                style={itemType === t ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', boxShadow: '0 1px 2px rgb(0 0 0 / 0.08)' } : { color: 'var(--text-muted)' }}>
                {t === 'SKILL' ? 'Skills' : 'Competencies'}
              </button>
            ))}
          </div>
          <Checkbox checked={onlyGaps} onChange={setOnlyGaps} label="Only gaps" />
        </div>
      </div>

      {/* Grid */}
      <div className="max-h-[72vh] overflow-auto rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        {loading ? <div className="learn-skeleton m-4 h-64" /> : gridEmployees.length === 0 ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
            {employees.length > 0 ? (onlyGaps ? 'Nobody here has a gap — every requirement is met.' : 'No employee matches this search.')
              : f.activeCount ? 'No employees match these filters.'
              : <>No role requirements match these employees yet. Set them under Masters → Learning → Skills &amp; Levels → Competencies &amp; Role Requirements.</>}
          </p>
        ) : (
          <table className="w-max min-w-full border-collapse text-sm">
            <thead>
              <tr className="h-10">
                <th rowSpan={2} className="sticky left-0 top-0 z-[4] min-w-[17rem] border-b border-r px-4 text-left align-bottom text-xs font-semibold uppercase tracking-wider"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', borderColor: 'var(--border-main)', paddingBottom: '0.9rem' }}>Employee</th>
                {groups.map((g, i) => (
                  <th key={`${g.category}-${i}`} colSpan={g.span}
                    className="sticky top-0 z-[2] h-10 border-b border-l px-2 text-center text-xs font-semibold uppercase tracking-wider"
                    style={{ backgroundColor: i % 2 ? 'var(--bg-card)' : 'var(--bg-subtle)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}>
                    {g.category}
                  </th>
                ))}
              </tr>
              <tr>
                {items.map((it) => (
                  <th key={it.id} title={it.name}
                    className="sticky top-10 z-[2] w-[8.5rem] min-w-[8.5rem] max-w-[8.5rem] border-b border-l px-2 py-2.5 text-center align-middle text-[13px] font-semibold leading-snug"
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}>
                    <span className="line-clamp-2 whitespace-normal break-words">{it.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gridEmployees.map((e) => (
                <tr key={e.id} className="group">
                  <td className="sticky left-0 z-[1] border-b border-r px-4 py-3 transition-colors group-hover:bg-[var(--bg-subtle)]"
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
                    <div className="flex items-center gap-3">
                      <Avatar id={e.id} name={e.name} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{e.name}</div>
                        <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{[e.code, e.role, e.dept].filter(Boolean).join(' · ')}</div>
                      </div>
                    </div>
                  </td>
                  {items.map((it) => {
                    const k = cellKey(e.id, itemType, it.id);
                    const r = byCell.get(k);
                    if (!r) {
                      return (
                        <td key={it.id} className="border-b border-l text-center text-xs" style={{ borderColor: 'var(--border-main)', backgroundImage: HATCH, color: 'var(--text-subtle)' }} aria-label="Not needed for this job">—</td>
                      );
                    }
                    const tone = TONE[r.currentLevelId == null ? 'none' : r.gapStatus];
                    const underway = itemType === 'SKILL' && assignedFor(e.id, it.id).length > 0;
                    const signoff = itemType === 'SKILL' && signOffPending(e.id, it.id);
                    return (
                      <td key={it.id} className="border-b border-l px-2 py-3 text-center transition-colors group-hover:bg-[var(--bg-subtle)]" style={{ borderColor: 'var(--border-main)' }}>
                        <button type="button" onClick={() => openCell(k)}
                          aria-label={`${e.name}, ${it.name}: level ${r.currentLevelNumber || 'not rated'} of ${r.requiredLevelNumber}${underway ? ', training under way' : ''}${signoff ? ', waiting for practical sign-off' : ''}`}
                          className="relative mx-auto inline-flex h-9 min-w-[4rem] items-center justify-center rounded-lg border px-3 text-[13px] font-semibold tabular-nums transition-transform duration-150 hover:-translate-y-px motion-reduce:transition-none"
                          style={{ backgroundColor: tone.bg, color: tone.fg, borderColor: tone.border, borderStyle: r.currentLevelId == null ? 'dashed' : 'solid', outline: sel === k ? '2px solid var(--primary)' : undefined, outlineOffset: 2 }}>
                          {r.currentLevelId == null ? '–' : r.currentLevelNumber} / {r.requiredLevelNumber}
                          {underway && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2" style={{ backgroundColor: 'var(--primary)', borderColor: 'var(--bg-card)' }} aria-hidden />}
                          {signoff && (
                            <span className={`absolute -top-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full ${underway ? '-left-1.5' : '-right-1.5'}`} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }} aria-hidden>
                              <Clock className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-col gap-2 rounded-2xl border px-4 py-3 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Levels:</span>
          {(['met', 'open', 'critical', 'none'] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded border" style={{ backgroundColor: TONE[k].bg, borderColor: TONE[k].border, borderStyle: k === 'none' ? 'dashed' : 'solid' }} aria-hidden />{TONE[k].label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3.5 w-3.5 rounded border" style={{ backgroundImage: HATCH, borderColor: 'var(--border-main)' }} aria-hidden />Not needed for this job</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Status:</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--primary)' }} aria-hidden />Training under way</span>
          <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" aria-hidden />Waiting for practical sign-off</span>
        </span>
      </div>

      {/* Cell panel */}
      <Drawer open={!!cur} onClose={closePanel} width="lg"
        title={cur?.employeeName ?? ''}
        subtitle={cur ? [cur.employeeCode, cur.designationName, cur.departmentName].filter(Boolean).join(' · ') : undefined}
        footer={showAssign && cur && mayAssign(cur.employeeId) && matches.length > 0 ? (
          <div className="space-y-2">
            {/* With training already under way the tracker's Next move is the main action, so this steps back. */}
            <Button variant={curUnderWay.length || curSignOff ? 'secondary' : 'primary'} className="learn-press w-full justify-center" disabled={busy || !chosen || !assignable(chosen)}
              onClick={() => chosen && void assign(chosen, [cur.employeeId])}>
              {curUnderWay.length || curSignOff ? `Assign another training to ${firstName}` : `Assign to ${firstName}`}
            </Button>
            {shortOnColumn.length > 1 && (
              <Button variant="secondary" className="w-full justify-center" disabled={busy || !chosen || !assignable(chosen)}
                onClick={() => chosen && void assign(chosen, shortOnColumn.map((r) => r.employeeId))}>
                Assign to everyone short on this skill ({shortOnColumn.length})
              </Button>
            )}
          </div>
        ) : undefined}>
        {cur && (
          <div key={sel} className="learn-enter space-y-6">
            {/* The skill */}
            <div className="flex items-center gap-3 rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }} aria-hidden><Zap className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{cur.itemType === 'SKILL' ? 'Skill' : 'Competency'}</div>
                <div className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>{cur.competencyName}</div>
              </div>
              <span className="shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold" style={{ backgroundColor: TONE[curTone].bg, color: TONE[curTone].fg, borderColor: TONE[curTone].border }}>
                {cur.gapStatus === 'met' ? 'Met' : `${cur.gap} level${cur.gap === 1 ? '' : 's'} short`}
              </span>
            </div>

            {/* Where this employee is in the cycle, and the one next move */}
            {tracker && <GapTracker name={firstName} steps={tracker.steps} next={tracker.next} />}

            {/* Level progression */}
            <section>
              <PanelHeading right={curSkill?.practicalSignOff ? (
                <span className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', borderColor: 'color-mix(in srgb, var(--color-warning) 45%, transparent)' }}>
                  <ClipboardCheck className="h-3.5 w-3.5" aria-hidden /> Needs practical sign-off
                </span>
              ) : undefined}>Level progression</PanelHeading>
              <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
                <div className="rounded-2xl border p-3" style={{ backgroundColor: TONE[curTone].bg, borderColor: TONE[curTone].border }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: TONE[curTone].fg }}>Current level</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-bold" style={{ color: TONE[curTone].fg }}>{cur.currentLevelId == null ? '–' : `L${cur.currentLevelNumber}`}</span>
                    <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{cur.currentLevelId == null ? 'Not rated yet' : cur.currentLevelName}</span>
                  </div>
                </div>
                <span className="flex items-center" style={{ color: 'var(--text-subtle)' }} aria-hidden><ArrowRight className="h-4 w-4" /></span>
                <div className="rounded-2xl border p-3" style={{ backgroundColor: 'var(--color-success-bg)', borderColor: TONE.met.border }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--color-success-text)' }}>Required level</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-bold" style={{ color: 'var(--color-success-text)' }}>L{cur.requiredLevelNumber}</span>
                    <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{cur.requiredLevelName}</span>
                  </div>
                </div>
              </div>
              {scale.length > 0 && (
                <div className="mt-3 rounded-2xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="mb-2 flex justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>Scale: L{scale[0].levelNumber} ({scale[0].name}) to L{scale[scale.length - 1].levelNumber} ({scale[scale.length - 1].name})</span>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Target: L{cur.requiredLevelNumber}</span>
                  </div>
                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${scale.length}, minmax(0, 1fr))` }}>
                    {scale.map((l) => {
                      const n = l.levelNumber;
                      const now = cur.currentLevelId == null ? 0 : cur.currentLevelNumber;
                      const isCur = n === now;
                      const done = n < now || (isCur && cur.gapStatus === 'met');
                      const target = n > now && n <= cur.requiredLevelNumber;
                      const bar: CSSProperties = done ? { backgroundColor: 'var(--color-success)' }
                        : isCur ? { backgroundColor: 'var(--color-warning)' }
                        : target ? { border: '2px dashed var(--color-success)' }
                        : { backgroundColor: 'var(--bg-subtle)' };
                      return (
                        <div key={l.id} className="text-center">
                          <div className="h-2 rounded-full" style={bar} />
                          <div className="mt-1 truncate text-[11px]" style={{ color: isCur ? 'var(--color-warning-text)' : n === cur.requiredLevelNumber ? 'var(--color-success-text)' : 'var(--text-muted)', fontWeight: isCur || n === cur.requiredLevelNumber ? 600 : 400 }}>
                            L{n} {isCur ? 'Current' : n === cur.requiredLevelNumber ? 'Target' : l.name}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {curSkill?.validityMonths ? (
                    <div className="mt-2 border-t pt-2 text-xs" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                      A level lasts {curSkill.validityMonths} month{curSkill.validityMonths === 1 ? '' : 's'} after it is reached — then it {curSkill.expiryAction === 'FLAG' ? 'shows as expired' : 'drops one level'}.
                    </div>
                  ) : null}
                </div>
              )}
            </section>

            {/* Rate the level */}
            <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
              <PanelHeading right={<span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>HR &amp; manager</span>}>
                Rate the level<InfoTip label="About rating" text="Set the level you have seen the employee work at. Example: the supervisor rates a new welder Level 1. If auto-assign is on, a rating below the job's level assigns training on its own." />
              </PanelHeading>
              <div className="flex gap-2">
                <select className="form-control" value={rateLevel} onChange={(e) => setRateLevel(e.target.value ? Number(e.target.value) : '')} aria-label="Level">
                  <option value="">— Level —</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>L{l.levelNumber} — {l.name}{l.levelNumber === cur.requiredLevelNumber ? ' (target)' : ''}</option>)}
                </select>
                <Button variant="primary" className="learn-press shrink-0" disabled={busy || rateLevel === ''} onClick={() => void rate()}>Save rating</Button>
              </div>
            </section>

            {/* Under way */}
            {cur.itemType === 'SKILL' && (
              <section>
                <PanelHeading right={<span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{curUnderWay.length + (curSignOff ? 1 : 0)} active</span>}>Under way</PanelHeading>
                {curUnderWay.length === 0 && !curSignOff ? (
                  <div className="rounded-2xl border border-dashed px-4 py-6 text-center" style={{ borderColor: 'var(--border-strong)' }}>
                    <BookOpen className="mx-auto h-5 w-5" style={{ color: 'var(--text-subtle)' }} aria-hidden />
                    <div className="mt-2 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Nothing under way for this skill</div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No online course, classroom training or practical check is open for {firstName}.</div>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {curUnderWay.map((a, i) => (
                      <li key={i} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
                        <div className="flex items-start gap-2">
                          {a.kind === 'ONLINE' ? <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden /> : <Presentation className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--color-warning)' }} aria-hidden />}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{a.title}</div>
                            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.kind === 'ONLINE' ? `Online · ${Math.round(a.progressPct ?? 0)}% done` : `Classroom · ${a.status.toLowerCase()}`}</div>
                            {a.kind === 'ONLINE' && (
                              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                                <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.round(a.progressPct ?? 0))}%`, backgroundColor: 'var(--primary)' }} />
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                    {curSignOff && (
                      <li className="flex items-center gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                        <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--color-warning)' }} aria-hidden /> Waiting for practical sign-off
                      </li>
                    )}
                  </ul>
                )}
              </section>
            )}

            {/* Matching training */}
            {showAssign && (
              <section>
                <PanelHeading right={<span className="text-[11px] font-medium" style={{ color: 'var(--primary)' }}>{matches.length} option{matches.length === 1 ? '' : 's'}</span>}>
                  Matching training<InfoTip label="About matching training" text="Trainings from the Training Catalogue for this skill that take the employee above their current level; best fit first. Pick one, then assign it below." />
                </PanelHeading>
                {matches.length === 0 ? (
                  <p className="rounded-xl p-3 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>No training in the catalogue reaches level {cur.requiredLevelNumber} for this skill. Link one under Masters → Learning → Training Catalogue.</p>
                ) : (
                  <div role="radiogroup" aria-label="Matching training" className="space-y-2">
                    {matches.map((t) => {
                      const on = chosen?.key === t.key;
                      const ok = assignable(t);
                      return (
                        <button key={t.key} type="button" role="radio" aria-checked={on} disabled={!ok} onClick={() => setPick(t.key)}
                          className="w-full rounded-2xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                          style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)', boxShadow: on ? '0 0 0 1px var(--primary)' : undefined }}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                              style={t.type === 'ONLINE' ? { backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' } : { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
                              {t.type === 'ONLINE' ? <MonitorPlay className="h-3 w-3" aria-hidden /> : <Presentation className="h-3 w-3" aria-hidden />}
                              {t.type === 'ONLINE' ? 'Online' : 'Classroom'}
                            </span>
                            {t.fits && <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold" style={{ color: 'var(--color-success-text)' }}><Star className="h-3 w-3" aria-hidden /> Best fit</span>}
                            <span className="ml-auto text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{cur.competencyName} · {t.from != null ? `L${t.from}` : 'Any'} → L{t.to}</span>
                          </div>
                          <div className="mt-1.5 text-sm font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>{t.title}</div>
                          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {[t.length, levelName(t.to) && `reaches ${levelName(t.to)}`, !ok && 'not published yet'].filter(Boolean).join(' · ') || ' '}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                {matches.length > 0 && (mayAssign(cur.employeeId) ? (
                  <label className="mt-3 flex items-center justify-between gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>Due date <span style={{ color: 'var(--text-subtle)' }}>(optional)</span></span>
                    <input type="date" className="form-control w-auto text-sm" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                  </label>
                ) : (
                  <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>You can&apos;t assign training to this employee (Masters → Learning → Learning Roles).</p>
                ))}
              </section>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
