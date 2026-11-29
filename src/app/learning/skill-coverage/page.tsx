/**
 * Skill Coverage — cross-training view (manufacturing practice: at least 3
 * people qualified per critical operation and at least 1 who can train).
 * Per skill: how many are qualified, how many can train, how many are still
 * learning — with single-point-of-failure and no-trainer flags.
 */

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CircleCheck, Layers, Search, ShieldAlert, Target, TrendingDown, TriangleAlert, UserX } from 'lucide-react';
import {
  Alert, DataTable, EmptyState, Highlight, KPICard, KPIGrid, PageHeader, SearchableSelect, StatusBadge, Tabs, ValueChip, toneColors,
  type Column, type BadgeTone,
} from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Row {
  skillId: number; code: string | null; name: string; category: string | null; required: boolean;
  rated: number; qualified: number; trainers: number; learning: number; flags: string[];
}
interface Resp { rows: Row[]; summary: { skills: number; atTarget: number; singlePoint: number; noTrainer: number } }

// Rows are per skill (counts across people), so only the skill's own fields filter
// client-side; department goes to the API. Coverage is a current snapshot — no period.
const COVERAGE_FILTERS: FilterDef<Row>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category ?? '', width: 'w-48' },
  { key: 'required', label: 'Skills', options: [
    { value: 'required', label: 'Required by a role', test: (r) => r.required },
    { value: 'optional', label: 'Not required', test: (r) => !r.required },
  ] },
  { key: 'risk', label: 'Risks', options: [
    { value: 'single', label: 'Single point / nobody', test: (r) => r.flags.includes('SINGLE_POINT') || r.flags.includes('NOBODY_QUALIFIED') },
    { value: 'below', label: 'Below target', test: (r) => r.flags.some((x) => x === 'BELOW_TARGET' || x === 'SINGLE_POINT' || x === 'NOBODY_QUALIFIED') },
    { value: 'noTrainer', label: 'No trainer', test: (r) => r.flags.includes('NO_TRAINER') },
    { value: 'covered', label: 'Covered', test: (r) => r.flags.length === 0 },
  ] },
];

const FLAG: Record<string, { label: string; tone: BadgeTone }> = {
  NOBODY_QUALIFIED: { label: 'Nobody qualified', tone: 'danger' },
  SINGLE_POINT: { label: 'Single point of failure', tone: 'danger' },
  BELOW_TARGET: { label: 'Below target', tone: 'warning' },
  NO_TRAINER: { label: 'No trainer', tone: 'warning' },
};

type SortKey = 'coverage' | 'qualified' | 'name' | 'category';
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'coverage', label: 'Coverage (lowest first)' },
  { value: 'qualified', label: 'Most qualified first' },
  { value: 'name', label: 'Skill name (A–Z)' },
  { value: 'category', label: 'Category' },
];

/** Same rule the API applies to the level / target params: a positive whole number, else the default. */
const posInt = (s: string, d: number) => { const v = Number(s); return Number.isInteger(v) && v > 0 ? v : d; };
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

type Tone = 'danger' | 'warning' | 'success';
/** Card status — the same reading as the API's flags. */
function health(r: Row): { label: string; tone: Tone } {
  if (r.flags.includes('NOBODY_QUALIFIED') || r.flags.includes('SINGLE_POINT')) return { label: 'Critical', tone: 'danger' };
  if (r.flags.includes('BELOW_TARGET')) return { label: 'Deficit', tone: 'warning' };
  return { label: 'Healthy', tone: 'success' };
}

/**
 * Level bands from the counts the API returns: still learning (below the
 * qualified level), qualified but not yet a trainer, and can train. The API
 * does not split per level, so the bands follow the page's level settings.
 */
function levelBands(r: Row, q: number, tl: number) {
  const bands = [{ key: 'learning', label: `Below L${q}`, title: 'Still learning', count: r.learning, color: 'var(--color-warning)' }];
  if (tl > q) {
    bands.push({ key: 'qualified', label: tl - 1 === q ? `L${q}` : `L${q}–L${tl - 1}`, title: 'Qualified', count: Math.max(0, r.qualified - r.trainers), color: 'var(--color-success)' });
    bands.push({ key: 'trainers', label: `L${tl}+`, title: 'Can train', count: r.trainers, color: 'var(--primary)' });
  } else {
    bands.push({ key: 'qualified', label: `L${q}+`, title: 'Qualified', count: r.qualified, color: 'var(--color-success)' });
  }
  return bands;
}

/** The one line under the bar: the most serious single-point risk, or how many can train. */
function riskNote(r: Row, q: number, tl: number): { tone: Tone; text: string } {
  const noTrainer = r.trainers === 0;
  if (r.qualified === 0) return { tone: 'danger', text: `Nobody qualified at L${q}+ yet` };
  if (r.qualified === 1) return { tone: 'danger', text: `SPOF: only 1 person qualified at L${q}+${noTrainer ? ' · no trainer' : ''}` };
  if (noTrainer) return { tone: 'warning', text: `No in-house trainer at L${tl}+` };
  if (r.trainers === 1) return { tone: 'danger', text: `SPOF: only 1 person can train (L${tl}+)` };
  return { tone: 'success', text: `${r.trainers} people can train (L${tl}+)` };
}

function CoverageRing({ pct, color }: { pct: number; color: string }) {
  const radius = 15;
  const circ = 2 * Math.PI * radius;
  return (
    <div className="relative h-12 w-12 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={radius} fill="none" strokeWidth="3.2" style={{ stroke: 'var(--border-main)' }} />
        {pct > 0 && (
          <circle
            cx="18" cy="18" r={radius} fill="none" strokeWidth="3.2" strokeLinecap="round"
            strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)}
            style={{ stroke: color, transition: 'stroke-dashoffset 0.5s ease' }}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold tabular-nums" style={{ color }}>{pct}%</span>
    </div>
  );
}

function SkillCard({ r, q, tl, t, query }: { r: Row; q: number; tl: number; t: number; query: string }) {
  const h = health(r);
  const hc = toneColors(h.tone).fg;
  const pct = t > 0 ? Math.min(100, Math.round((r.qualified / t) * 100)) : 0;
  const bands = levelBands(r, q, tl);
  const note = riskNote(r, q, tl);
  const nc = toneColors(note.tone);
  const NoteIcon = note.tone === 'success' ? CircleCheck : note.tone === 'warning' ? UserX : TriangleAlert;

  return (
    <article
      className="flex flex-col rounded-2xl border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {r.category
            ? <ValueChip value={r.category} query={query} />
            : <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>No category</span>}
        </div>
        {r.code && (
          <span className="shrink-0 font-mono text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            <Highlight text={r.code} query={query} />
          </span>
        )}
      </div>
      <h3 className="mt-2.5 text-sm font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
        <Highlight text={r.name} query={query} />
      </h3>
      <div className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {r.required && <StatusBadge tone="accent" size="xs">Required</StatusBadge>}
        <span>{people(r.rated)} rated</span>
      </div>

      {/* Coverage against the target headcount */}
      <div className="mt-4 flex items-center justify-between gap-3 rounded-xl p-3.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <div className="flex min-w-0 items-center gap-3">
          <CoverageRing pct={pct} color={hc} />
          <div className="min-w-0">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              {r.qualified >= t ? (
                <><span className="font-bold" style={{ color: hc }}>{r.qualified}</span> qualified · target met</>
              ) : (
                <><span className="font-bold" style={{ color: hc }}>{r.qualified}</span> of {t} at target</>
              )}
            </div>
            <div className="mt-0.5 text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              Target: {people(t)} at L{q}+
            </div>
          </div>
        </div>
        <StatusBadge tone={h.tone}>{h.label}</StatusBadge>
      </div>

      {/* Level distribution */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
          <span>Level distribution</span>
          <span>{people(r.rated)}</span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          {r.rated > 0 && bands.map((b) => b.count > 0 && (
            <div key={b.key} className="h-full" title={`${b.title} (${b.label}): ${b.count}`} style={{ width: `${(b.count / r.rated) * 100}%`, backgroundColor: b.color }} />
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          {r.rated === 0 ? (
            <span>Nobody rated on this skill yet</span>
          ) : bands.map((b) => (
            <span key={b.key} className="flex items-center gap-1" title={b.title}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: b.color }} />
              {b.label}: <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.count}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="mt-3.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-[11px] font-medium" style={{ backgroundColor: nc.bg, color: nc.fg }}>
        <NoteIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate" title={note.text}>{note.text}</span>
      </div>

      <div className="flex-1" />
      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
        <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
          {r.learning ? `${people(r.learning)} still learning` : `Nobody below L${q}`}
        </span>
        <Link
          href="/learning/skill-matrix"
          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition hover:bg-[var(--primary-light)]"
          style={{ color: 'var(--primary)' }}
          title="Open the skill gap list"
        >
          View gaps <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-[300px] animate-pulse rounded-2xl border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }} />
      ))}
    </div>
  );
}

export default function SkillCoveragePage() {
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [departmentId, setDepartmentId] = useState('');
  const [qualifiedLevel, setQualifiedLevel] = useState('3');
  const [trainerLevel, setTrainerLevel] = useState('4');
  const [target, setTarget] = useState('3');
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('coverage');
  const [view, setView] = useState<'cards' | 'table'>('cards');

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/masters/departments?limit=500');
      if (res.ok) setDepartments((await res.json()).data ?? []);
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ qualifiedLevel, trainerLevel, target, ...(departmentId ? { departmentId } : {}) });
      const res = await fetch(`/api/learning-automation/coverage?${qs}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load coverage');
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coverage');
    } finally {
      setLoading(false);
    }
  }, [departmentId, qualifiedLevel, trainerLevel, target]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const t = posInt(target, 3);
  const q = posInt(qualifiedLevel, 3);
  const tl = posInt(trainerLevel, 4);
  const f = useTableFilters(data?.rows ?? [], COVERAGE_FILTERS);
  // KPIs follow the filters (the API summary is for the whole department).
  const kpi = useMemo(() => {
    const rows = f.filtered;
    const skills = rows.length;
    const atTarget = rows.filter((r) => r.qualified >= t).length;
    return {
      skills,
      required: rows.filter((r) => r.required).length,
      atTarget,
      pct: skills ? Math.round((atTarget / skills) * 100) : 0,
      below: rows.filter((r) => r.qualified < t).length,
      single: rows.filter((r) => r.qualified <= 1).length,
      nobody: rows.filter((r) => r.qualified === 0).length,
      noTrainer: rows.filter((r) => r.flags.includes('NO_TRAINER')).length,
      // Qualified people still needed to bring every skill up to target.
      shortfall: rows.reduce((s, r) => s + Math.max(0, t - r.qualified), 0),
    };
  }, [f.filtered, t]);

  // Search and sort only shape the list below; the KPIs keep following the dropdown filters.
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = needle
      ? f.filtered.filter((r) => [r.name, r.code, r.category].some((v) => v?.toLowerCase().includes(needle)))
      : f.filtered;
    const ratio = (r: Row) => (t > 0 ? r.qualified / t : 0);
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
    return [...rows].sort((a, b) => {
      if (sort === 'coverage') return ratio(a) - ratio(b) || a.trainers - b.trainers || byName(a, b);
      if (sort === 'qualified') return b.qualified - a.qualified || byName(a, b);
      if (sort === 'category') return (a.category ?? '￿').localeCompare(b.category ?? '￿') || byName(a, b);
      return byName(a, b);
    });
  }, [f.filtered, query, sort, t]);

  const columns: Column<Row>[] = [
    {
      key: 'name', label: 'Skill', render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.name}{r.required && <StatusBadge tone="accent" className="ml-2">Required</StatusBadge>}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.code, r.category].filter(Boolean).join(' · ')}</div>
        </div>
      ),
    },
    {
      key: 'qualified', label: `Qualified (≥ L${qualifiedLevel})`, render: (r) => (
        <div className="flex items-center gap-2">
          <div className="h-2 w-24 overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div className="h-full" style={{ width: `${Math.min(100, (r.qualified / t) * 100)}%`, backgroundColor: r.qualified >= t ? 'var(--color-success)' : r.qualified <= 1 ? 'var(--color-danger)' : 'var(--color-warning)' }} />
          </div>
          <span className="tabular-nums text-sm">{r.qualified} / {t}</span>
        </div>
      ),
    },
    { key: 'trainers', label: `Can train (≥ L${trainerLevel})`, render: (r) => <span className="tabular-nums">{r.trainers}</span> },
    { key: 'learning', label: 'Still learning', render: (r) => <span className="tabular-nums">{r.learning}</span> },
    {
      key: 'flags', label: 'Risk', render: (r) => r.flags.length === 0
        ? <StatusBadge tone="success" dot>Covered</StatusBadge>
        : <div className="flex flex-wrap gap-1">{r.flags.map((fl) => <StatusBadge key={fl} tone={FLAG[fl]?.tone ?? 'neutral'}>{FLAG[fl]?.label ?? fl}</StatusBadge>)}</div>,
    },
  ];

  const pending = loading && !data;
  const filtering = f.activeCount > 0 || query.trim() !== '';
  const emptyMessage = filtering ? 'No skills match these filters.' : 'No skills rated yet. Import a skill library (Learning → Industry Setup) and rate people in the Skill Matrix.';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Skill Coverage"
        description="Cross-training view: how many people are qualified for each skill against the target, who can train, and where one absence stops the work."
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <KPIGrid columns={4}>
        <KPICard
          label="Skills tracked" tone="info" icon={<Layers />}
          value={pending ? '—' : kpi.skills}
          subtitle={pending ? undefined : `${kpi.required} required by a role`}
        />
        <KPICard
          label="Target coverage met" tone="success" icon={<Target />}
          value={pending ? '—' : `${kpi.pct}%`}
          subtitle={pending ? undefined : `${kpi.atTarget} of ${kpi.skills} skills at ${t}+ qualified`}
        />
        <KPICard
          label="Single point of failure" tone="danger" icon={<ShieldAlert />} highlight={kpi.single > 0}
          value={pending ? '—' : kpi.single} suffix={pending ? undefined : kpi.single === 1 ? 'skill' : 'skills'}
          subtitle={pending ? undefined : kpi.nobody ? `${kpi.nobody} with nobody qualified` : `1 or 0 people at L${q}+`}
        />
        <KPICard
          label="Open gaps" tone="warning" icon={<TrendingDown />} wrapFooter
          title="Qualified people still needed to bring every skill up to target"
          value={pending ? '—' : kpi.shortfall} suffix={pending ? undefined : kpi.shortfall === 1 ? 'person' : 'people'}
          subtitle={pending ? undefined : `${kpi.below} skill${kpi.below === 1 ? '' : 's'} below target${kpi.noTrainer ? ` · ${kpi.noTrainer} with no in-house trainer` : ''}`}
        />
      </KPIGrid>

      {/* Filter bar */}
      <div className="rounded-2xl border p-4 shadow-sm" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <div className="flex flex-wrap items-center gap-3" data-tour-auto="filters">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
            <input
              type="search"
              data-tour-auto="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search skill name, code…"
              aria-label="Search skills"
              className="form-control pl-9"
            />
          </div>
          <div className="w-56">
            <SearchableSelect
              value={departmentId}
              options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))]}
              onChange={(v) => setDepartmentId(String(v))}
              placeholder="All departments"
            />
          </div>
          {f.controls}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Showing <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{visible.length}</span> of {data?.rows.length ?? 0} skills
            </span>
            <Tabs<'cards' | 'table'>
              variant="segmented"
              active={view}
              onChange={setView}
              tabs={[{ key: 'cards', label: 'Cards' }, { key: 'table', label: 'Table' }]}
            />
            <div className="w-52">
              <SearchableSelect
                value={sort}
                options={SORTS}
                onChange={(v) => { if (v !== '') setSort(v as SortKey); }}
                placeholder="Sort"
              />
            </div>
          </div>
        </div>

        {/* Coverage rules — what counts as qualified / trainer, and the target headcount (sent to the API) */}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Coverage rules</span>
          {[
            { label: 'Qualified from level', value: qualifiedLevel, set: setQualifiedLevel },
            { label: 'Trainer from level', value: trainerLevel, set: setTrainerLevel },
            { label: 'Target qualified people', value: target, set: setTarget },
          ].map((x) => (
            <label key={x.label} className="flex items-center gap-2">
              <span>{x.label}</span>
              <input type="number" min={1} max={10} className="form-control w-20 py-1.5" value={x.value} onChange={(e) => x.set(e.target.value)} />
            </label>
          ))}
        </div>
      </div>

      {view === 'table' ? (
        <DataTable
          variant="card"
          columns={columns}
          data={visible}
          rowKey={(r) => r.skillId}
          loading={loading}
          emptyMessage={emptyMessage}
        />
      ) : pending ? (
        <CardsSkeleton />
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
          <EmptyState title={filtering ? 'No skills match these filters.' : 'No skills rated yet.'} description={filtering ? undefined : 'Import a skill library (Learning → Industry Setup) and rate people in the Skill Matrix.'} />
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {visible.map((r) => <SkillCard key={r.skillId} r={r} q={q} tl={tl} t={t} query={query.trim()} />)}
        </div>
      )}
    </div>
  );
}
