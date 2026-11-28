'use client';

/**
 * Skill Matrix — grid (the manufacturing learning cycle's start, docs/LEARNING_MASTERS_2026-11-28.md).
 *
 * Employees down, skills across; each cell is "current / required" coloured by how
 * far short. Click a cell: rate the level, see what is under way, and assign a
 * matching training from the Training Catalogue (online or classroom) to that
 * employee — or to everyone short on that skill. Matching uses the catalogue's
 * level step (from → to). Who may assign follows the Learning Roles master.
 * Data: /api/skill-matrix (gaps), /api/training-catalogue, /api/skill-gaps.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock, MonitorPlay, Presentation, Users } from 'lucide-react';
import { Alert, Button, InfoTip, KPICard, KPIGrid, PageHeader, PreviewButton, StatusBadge } from '@/components/ui';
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

const TONE = {
  met: { bg: 'color-mix(in srgb, var(--color-success) 22%, var(--bg-card))', fg: 'var(--text-primary)' },
  open: { bg: 'color-mix(in srgb, var(--color-warning) 28%, var(--bg-card))', fg: 'var(--text-primary)' },
  critical: { bg: 'color-mix(in srgb, var(--color-danger) 26%, var(--bg-card))', fg: 'var(--text-primary)' },
  none: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' },
};

export default function SkillGridPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [assigned, setAssigned] = useState<Assigned[]>([]);
  const [signOffs, setSignOffs] = useState<Array<{ employeeId: number; skillId: number }>>([]);
  const [canAssign, setCanAssign] = useState<'ALL' | number[]>([]);
  const [itemType, setItemType] = useState<'SKILL' | 'COMPETENCY'>('SKILL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [rateLevel, setRateLevel] = useState<number | ''>('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ view: 'employee' });
      const [m, t, g] = await Promise.all([fetch(`/api/skill-matrix?${q}`), fetch('/api/training-catalogue'), fetch('/api/skill-gaps')]);
      const mb = await m.json().catch(() => ({}));
      if (!m.ok) throw new Error(mb.error ?? 'Could not load the skill matrix');
      setRows(mb.data ?? []);
      if (t.ok) { const tb = await t.json(); setTrainings(tb.items ?? []); setLevels(tb.levels ?? []); }
      if (g.ok) { const gb = await g.json(); setAssigned(gb.assigned ?? []); setSignOffs(gb.signOffs ?? []); setCanAssign(gb.canAssign ?? []); }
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
  const items = useMemo(() => {
    const m = new Map<number, { id: number; name: string }>();
    for (const r of shown) if (!m.has(r.competencyId)) m.set(r.competencyId, { id: r.competencyId, name: r.competencyName });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [shown]);
  const byCell = useMemo(() => new Map(shown.map((r) => [cellKey(r.employeeId, r.itemType, r.competencyId), r])), [shown]);
  const level = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);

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

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Learning" title="Skill Matrix"
        description={<>Each cell is current / required level. Click a cell to rate it or assign the matching training — online or classroom.<InfoTip text="How it works: rate a level → if it is below what the job needs, assign a training from the Training Catalogue → when the employee passes, the score sets the new level (Score Bands), after a practical sign-off if the skill needs one." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <KPIGrid columns={4}>
        <KPICard label="Requirements met" value={total ? `${Math.round((met / total) * 100)}%` : '—'} tone="success" />
        <KPICard label="Open gaps" value={gaps.length} tone="warning" />
        <KPICard label="Training under way" value={underWay} tone="info" />
        <KPICard label="Only one person qualified" value={singlePerson} tone="danger" />
      </KPIGrid>

      <div className="flex flex-wrap items-center gap-2">
        {f.controls}
        <select className="form-control w-auto" value={itemType} onChange={(e) => { setItemType(e.target.value as 'SKILL' | 'COMPETENCY'); setSel(null); }} aria-label="Show">
          <option value="SKILL">Skills</option>
          <option value="COMPETENCY">Competencies</option>
        </select>
        <span className="flex items-center gap-2">
          <PreviewButton source={() => reportXlsxBlob(...gridTable())} fileName="skill-matrix-grid.xlsx" title="Skill Matrix" disabled={!employees.length} />
          <Button variant="secondary" size="sm" disabled={!employees.length} onClick={() => void exportReportXlsx(...gridTable())}>Export Excel</Button>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          {(['met', 'open', 'critical', 'none'] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded" style={{ backgroundColor: TONE[k].bg }} aria-hidden />{k === 'met' ? 'Met' : k === 'open' ? '1 level short' : k === 'critical' ? '2+ short' : 'Not rated'}</span>
          ))}
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} aria-hidden />Training assigned</span>
        </span>
      </div>

      {!cur && employees.length > 0 && !loading && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Click a cell to rate the level or assign training for that gap.</p>
      )}
      {/* The detail panel takes room only once a cell is picked — until then the grid gets the full width. */}
      <div className={`grid gap-4 ${cur ? 'xl:grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
        <div className="max-h-[72vh] overflow-auto rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          {loading ? <div className="learn-skeleton m-4 h-64" /> : employees.length === 0 ? (
            <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>{f.activeCount ? 'No employees match these filters.' : <>No role requirements match these employees yet. Set them under Masters → Learning → Skills &amp; Levels → Competencies &amp; Role Requirements.</>}</p>
          ) : (
            <table className="w-max border-separate text-sm" style={{ borderSpacing: '4px 6px' }}>
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-[3] min-w-[15rem] border-b px-3 py-3 text-left text-[13px] font-semibold uppercase tracking-wide" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}>Employee</th>
                  {items.map((it) => (
                    <th key={it.id} title={it.name} className="sticky top-0 z-[2] w-[7.5rem] min-w-[7.5rem] max-w-[7.5rem] border-b px-2 py-3 text-center align-bottom text-[13px] font-semibold leading-snug" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}>
                      <span className="line-clamp-2">{it.name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id} className="group">
                    <td className="sticky left-0 z-[1] rounded-lg px-3 py-2 group-hover:bg-[var(--bg-subtle)]" style={{ backgroundColor: 'var(--bg-card)' }}>
                      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{e.name}</div>
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{e.code} · {e.role}</div>
                    </td>
                    {items.map((it) => {
                      const k = cellKey(e.id, itemType, it.id);
                      const r = byCell.get(k);
                      if (!r) return <td key={it.id} className="text-center text-xs" style={{ color: 'color-mix(in srgb, var(--text-muted) 45%, transparent)' }} aria-label="Not needed for this job">—</td>;
                      const tone = r.currentLevelId == null ? TONE.none : TONE[r.gapStatus];
                      const busyCell = itemType === 'SKILL' && (assignedFor(e.id, it.id).length > 0 || signOffPending(e.id, it.id));
                      return (
                        <td key={it.id} className="p-0 text-center">
                          <button type="button" onClick={() => { setSel(k); setRateLevel(''); }}
                            aria-label={`${e.name}, ${it.name}: level ${r.currentLevelNumber || 'not rated'} of ${r.requiredLevelNumber}`}
                            className="relative mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums transition-transform duration-150 hover:scale-[1.04] motion-reduce:transition-none"
                            style={{ backgroundColor: tone.bg, color: tone.fg, outline: sel === k ? '2px solid var(--primary)' : undefined, outlineOffset: 2 }}>
                            {r.currentLevelId == null ? '–' : r.currentLevelNumber}/{r.requiredLevelNumber}
                            {busyCell && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2" style={{ backgroundColor: 'var(--primary)', borderColor: 'var(--bg-card)' }} aria-hidden />}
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

        {cur && (
        <aside className="space-y-3 rounded-2xl border p-4 xl:sticky xl:top-4 xl:self-start" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          {(
            <div key={sel} className="learn-enter space-y-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold">{cur.employeeName} · {cur.competencyName}</div>
                  <button type="button" aria-label="Close" className="rounded-md px-1.5 text-lg leading-none" style={{ color: 'var(--text-muted)' }} onClick={() => setSel(null)}>×</button>
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {cur.currentLevelId == null ? 'Not rated yet' : `Level ${cur.currentLevelNumber} (${cur.currentLevelName})`} — role needs level {cur.requiredLevelNumber} ({cur.requiredLevelName})
                </div>
                <div className="mt-1">{cur.gapStatus === 'met' ? <StatusBadge tone="success" dot>Met</StatusBadge> : <StatusBadge tone={cur.gapStatus === 'critical' ? 'danger' : 'warning'} dot>{cur.gap} level{cur.gap === 1 ? '' : 's'} short</StatusBadge>}</div>
              </div>

              {cur.itemType === 'SKILL' && (assignedFor(cur.employeeId, cur.competencyId).length > 0 || signOffPending(cur.employeeId, cur.competencyId)) && (
                <div className="space-y-1 rounded-xl p-2 text-xs" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="font-semibold">Under way</div>
                  {assignedFor(cur.employeeId, cur.competencyId).map((a, i) => (
                    <div key={i}>{a.kind === 'ONLINE' ? 'Online' : 'Classroom'}: {a.title} — {a.kind === 'ONLINE' ? `${Math.round(a.progressPct ?? 0)}% done` : a.status.toLowerCase()}</div>
                  ))}
                  {signOffPending(cur.employeeId, cur.competencyId) && <div className="inline-flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden /> Waiting for practical sign-off</div>}
                </div>
              )}

              {cur.itemType === 'SKILL' && cur.gapStatus !== 'met' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Matching training<InfoTip label="About matching training" text="Trainings from the Training Catalogue for this skill that reach a higher level. The best fit — starting at or below the current level — is outlined. Pick a due date on the right, or leave it empty for no deadline." /></span>
                    <input type="date" className="form-control w-auto text-xs" value={dueDate} onChange={(e) => setDueDate(e.target.value)} aria-label="Due date" title="Due date" />
                  </div>
                  {matches.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No training in the catalogue reaches level {cur.requiredLevelNumber} for this skill. Link one under Masters → Learning → Training Catalogue.</p>
                  ) : matches.map((t) => (
                    <div key={t.key} className="rounded-xl border p-2" style={{ borderColor: t.fits ? 'var(--primary)' : 'var(--border-main)' }}>
                      <div className="flex items-start gap-2">
                        {t.type === 'ONLINE' ? <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden /> : <Presentation className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--color-warning)' }} aria-hidden />}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium leading-snug">{t.title}</div>
                          <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {t.type === 'ONLINE' ? 'Online' : 'Classroom'} · {t.from != null ? `L${t.from}` : 'Any'} <ArrowRight className="h-3 w-3" aria-hidden /> L{t.to}{t.length ? ` · ${t.length}` : ''}{t.type === 'ONLINE' && t.status !== 'PUBLISHED' ? ' · not published' : ''}
                          </div>
                        </div>
                      </div>
                      {mayAssign(cur.employeeId) && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <Button size="xs" variant={t.fits ? 'primary' : 'secondary'} className="learn-press rounded-lg" disabled={busy || (t.type === 'ONLINE' && t.status !== 'PUBLISHED')}
                            onClick={() => void assign(t, [cur.employeeId])}>Assign</Button>
                          {shortOnColumn.length > 1 && (
                            <Button size="xs" variant="ghost" disabled={busy || (t.type === 'ONLINE' && t.status !== 'PUBLISHED')} onClick={() => void assign(t, shortOnColumn.map((r) => r.employeeId))}>
                              <Users className="h-3.5 w-3.5" /> All {shortOnColumn.length} short
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {!mayAssign(cur.employeeId) && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>You can&apos;t assign training to this employee (Masters → Learning → Learning Roles).</p>}
                </div>
              )}

              <div className="space-y-1 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                <div className="text-xs font-semibold">Rate the level<InfoTip label="About rating" text="Set the level you have seen the employee work at. Example: the supervisor rates a new welder Level 1. If auto-assign is on, a rating below the job's level assigns training on its own." /></div>
                <div className="flex gap-2">
                  <select className="form-control" value={rateLevel} onChange={(e) => setRateLevel(e.target.value ? Number(e.target.value) : '')} aria-label="Level">
                    <option value="">— Level —</option>
                    {levels.map((l) => <option key={l.id} value={l.id}>{l.levelNumber} · {l.name}</option>)}
                  </select>
                  <Button variant="secondary" disabled={busy || rateLevel === ''} onClick={() => void rate()}>Save</Button>
                </div>
              </div>
            </div>
          )}
        </aside>
        )}
      </div>
    </div>
  );
}
