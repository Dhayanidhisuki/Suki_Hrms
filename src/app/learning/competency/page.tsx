'use client';

import { useState, useEffect, useMemo } from 'react';
import { ChevronRight, Info, Plus, Search } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { InfoTip, saveError, Alert, Button, CodePill, DataTable, EmptyState, FormModal, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, StatusBadge } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useModuleStats } from '@/hooks/useModuleStats';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

interface Competency {
  id: number;
  code: string | null;
  name: string;
  category: string;
  type: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ApiResponse {
  data: Competency[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface Requirement {
  id: number;
  competencyId: number;
  departmentId: number | null;
  designationId: number | null;
  gradeId: number | null;
  jobRole: string | null;
  requiredLevelId: number;
  isActive: boolean;
  competency?: { id: number; name: string };
  requiredLevel?: { id: number; levelNumber: number; name: string };
}

interface NamedMaster { id: number; name: string }

interface SkillRequirementRow {
  id: number;
  skillId: number;
  departmentId: number | null;
  designationId: number | null;
  gradeId: number | null;
  jobRole: string | null;
  requiredLevelId: number;
  isActive: boolean;
  skill?: { id: number; code: string | null; name: string };
  requiredLevel?: { id: number; levelNumber: number; name: string };
}

/** A row of /api/skill-levels — colour and active flag come with it and drive the level pills / mini scales. */
interface LevelOpt { id: number; levelNumber: number; name: string; color?: string | null; isActive?: boolean }
interface SkillOpt { id: number; name: string; code: string | null; category?: string | null }

type FormVals = Record<string, string | number | boolean | undefined>;
/** Blank / "All" select → null, so the rule applies to everyone on that axis. */
const idOrNull = (v: unknown) => (v === undefined || v === '' || v === null || Number(v) === 0 ? null : Number(v));

// Add: type a code or leave it blank for the next CMP### in sequence.
// Edit: the code is shown read-only.
const addCodeField: FieldDef = codeField();
const autoCodeField: FieldDef = { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' };

const fields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. React' },
  { name: 'category', label: 'Category', type: 'text', required: true, placeholder: 'e.g. Technical, Behavioral' },
  { name: 'type', label: 'Type', type: 'text', placeholder: 'e.g. Skill, Competency' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional description' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

const SPECIFICITY_TIP = 'The most specific rule wins: a Designation rule beats a Department rule, and a Grade rule beats both. Leave Department, Designation and Grade as All for a rule that applies to everyone.';

// ── Level visuals ───────────────────────────────────────────────────────────

/** A level's own stored colour (data), or the neutral token when it has none. */
const levelColor = (c?: string | null) => (c && c.trim() ? c.trim() : 'var(--text-subtle)');

/** "L3 · Independent", outlined in the level's colour; text stays on the theme token so it reads in both modes. */
function LevelPill({ level }: { level?: LevelOpt }) {
  if (!level) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const col = levelColor(level.color);
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-semibold"
      style={{
        borderColor: `color-mix(in srgb, ${col} 50%, var(--border-main))`,
        backgroundColor: `color-mix(in srgb, ${col} 10%, var(--bg-card))`,
        color: 'var(--text-primary)',
      }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: col }} aria-hidden />
      L{level.levelNumber} · {level.name}
    </span>
  );
}

/** One bar per active level, filled (in each level's colour) up to the required one. */
function MiniScale({ scale, required }: { scale: LevelOpt[]; required?: LevelOpt }) {
  if (!required || scale.length === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <div className="flex flex-col gap-1" title={`Needs L${required.levelNumber} · ${required.name} or higher`}>
      <div className="flex gap-1" aria-hidden>
        {scale.map((l) => (
          <span
            key={l.id}
            className="h-1.5 w-6 rounded-full"
            style={{ backgroundColor: l.levelNumber <= required.levelNumber ? levelColor(l.color) : 'var(--border-main)' }}
          />
        ))}
      </div>
      <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
        L{required.levelNumber} target
      </span>
    </div>
  );
}

function ScaleLegend({ scale }: { scale: LevelOpt[] }) {
  if (scale.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
      <span className="text-[11px] font-semibold uppercase tracking-wider">Level scale</span>
      {scale.map((l) => (
        <span key={l.id} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: levelColor(l.color) }} aria-hidden />
          L{l.levelNumber} {l.name}
        </span>
      ))}
    </div>
  );
}

/** Two or three options as one pill row (Department / Designation / Grade, By role / All rules). */
function Segmented<T extends string>({ options, value, onChange, label, className = '' }: {
  options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`inline-grid gap-1 rounded-xl p-1 ${className}`} style={{ backgroundColor: 'var(--bg-subtle)', gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${on ? 'shadow-sm' : 'hover:text-[var(--text-primary)]'}`}
            style={on ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)' } : { color: 'var(--text-muted)' }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Role requirements (skills), picked by department / designation / grade ──

type Axis = 'department' | 'designation' | 'grade';
type AxisField = 'departmentId' | 'designationId' | 'gradeId';
const AXES: Array<{ value: Axis; label: string; field: AxisField; all: string; short: string }> = [
  { value: 'department', label: 'Department', field: 'departmentId', all: 'All departments', short: 'Dept' },
  { value: 'designation', label: 'Designation', field: 'designationId', all: 'All designations', short: 'Designation' },
  { value: 'grade', label: 'Grade', field: 'gradeId', all: 'All grades', short: 'Grade' },
];

type RoleKey = number | 'any';
interface RoleEntry { key: RoleKey; name: string; count: number }

/**
 * Left: pick a department / designation / grade. Right: the skill rules that
 * name it, with required level and a mini scale. Each rule is still one
 * SkillRequirement saved through the same modal — this only groups the list.
 */
function RoleRequirements({ rows, skills, departments, designations, grades, levels, scale, loading, onAdd, onEdit, onDelete }: {
  rows: SkillRequirementRow[];
  skills: SkillOpt[];
  departments: NamedMaster[];
  designations: NamedMaster[];
  grades: NamedMaster[];
  levels: LevelOpt[];
  scale: LevelOpt[];
  loading: boolean;
  onAdd: (prefill: FormVals) => void;
  onEdit: (row: SkillRequirementRow) => void;
  onDelete: (row: SkillRequirementRow) => void;
}) {
  const [axis, setAxis] = useState<Axis>('designation');
  const [scope, setScope] = useState<'mapped' | 'all'>('mapped');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Record<Axis, RoleKey | null>>({ department: null, designation: null, grade: null });

  const ax = AXES.find((a) => a.value === axis) ?? AXES[1];
  const masters = axis === 'department' ? departments : axis === 'designation' ? designations : grades;

  const entries = useMemo<RoleEntry[]>(() => {
    const counts = new Map<number, number>();
    let any = 0;
    for (const r of rows) {
      const v = r[ax.field];
      if (v == null) any += 1;
      else counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const list: RoleEntry[] = masters.map((m) => ({ key: m.id, name: m.name, count: counts.get(m.id) ?? 0 }));
    // A rule naming a record that is no longer in the list still needs a home.
    for (const [id, count] of counts) {
      if (!masters.some((m) => m.id === id)) list.push({ key: id, name: `Unknown ${ax.label.toLowerCase()} (id ${id})`, count });
    }
    list.sort((a, b) => (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0) || a.name.localeCompare(b.name));
    return [{ key: 'any', name: ax.all, count: any }, ...list];
  }, [rows, masters, ax]);

  const mappedCount = entries.filter((e) => e.key !== 'any' && e.count > 0).length;
  // Nothing mapped yet → show every record so there is something to pick.
  const effectiveScope = rows.length === 0 ? 'all' : scope;
  const q = query.trim().toLowerCase();
  const visible = entries.filter((e) => (effectiveScope === 'all' || e.count > 0) && (!q || e.name.toLowerCase().includes(q)));

  // Until something is picked, open on the first real role rather than the "All …" bucket.
  const current = entries.find((e) => e.key === picked[axis]) ?? visible.find((e) => e.key !== 'any') ?? visible[0] ?? null;

  const skillById = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const levelById = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);
  const nameIn = (list: NamedMaster[], id: number | null) => (id == null ? null : list.find((m) => m.id === id)?.name ?? `#${id}`);

  const selectedRows = useMemo(
    () => (current
      ? rows
          .filter((r) => (current.key === 'any' ? r[ax.field] == null : r[ax.field] === current.key))
          .sort((a, b) => (a.skill?.name ?? '').localeCompare(b.skill?.name ?? ''))
      : []),
    [rows, current, ax.field],
  );

  const requiredOf = (r: SkillRequirementRow): LevelOpt | undefined => {
    const own = levelById.get(r.requiredLevelId);
    return own ?? (r.requiredLevel ? { ...r.requiredLevel } : undefined);
  };

  const columns: Column<SkillRequirementRow>[] = [
    {
      key: 'skillId', label: 'Skill & code',
      render: (r) => {
        const s = skillById.get(r.skillId);
        const code = r.skill?.code ?? s?.code;
        return (
          <div className="min-w-0">
            <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>{r.skill?.name ?? s?.name ?? `#${r.skillId}`}</p>
            {code && <p className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{code}</p>}
          </div>
        );
      },
    },
    {
      key: 'category', label: 'Category',
      render: (r) => {
        const cat = skillById.get(r.skillId)?.category;
        return cat ? (
          <span className="inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>{cat}</span>
        ) : '—';
      },
    },
    { key: 'requiredLevelId', label: 'Required level', render: (r) => <LevelPill level={requiredOf(r)} /> },
    { key: 'scale', label: 'Level scale', render: (r) => <MiniScale scale={scale} required={requiredOf(r)} /> },
    {
      key: 'narrowed', label: 'Also limited to',
      render: (r) => {
        const parts = AXES.filter((a) => a.value !== axis && r[a.field] != null).map((a) => `${a.short}: ${nameIn(a.value === 'department' ? departments : a.value === 'designation' ? designations : grades, r[a.field])}`);
        if (r.jobRole) parts.push(`Job title: ${r.jobRole} (old)`);
        return parts.length ? (
          <div className="flex flex-col gap-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {parts.map((p) => <span key={p} className="whitespace-nowrap">{p}</span>)}
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        );
      },
    },
    {
      key: 'isActive', label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'} dot>{r.isActive ? 'Active' : 'Paused'}</StatusBadge>,
    },
  ];

  const prefill = (): FormVals => (current && current.key !== 'any' ? { [ax.field]: current.key } : {});
  const noun = ax.label.toLowerCase();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
      {/* Picker */}
      <aside className="border-b p-4 lg:border-b-0 lg:border-r" style={{ borderColor: 'var(--border-main)' }}>
        <Segmented options={AXES} value={axis} onChange={setAxis} label="Pick roles by" className="w-full" />

        <label
          className="mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-sm focus-within:ring-1"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${noun}s...`}
            className="w-full bg-transparent focus:outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
        </label>

        {rows.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {([['mapped', `With skills (${mappedCount})`], ['all', `All (${masters.length})`]] as const).map(([v, text]) => {
              const on = effectiveScope === v;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setScope(v)}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors"
                  style={on ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' } : { color: 'var(--text-muted)' }}
                >
                  {text}
                </button>
              );
            })}
          </div>
        )}

        <ul className="mt-3 max-h-[480px] space-y-1 overflow-y-auto pr-1">
          {loading && masters.length === 0 ? (
            [0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="h-14 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }} aria-hidden />
            ))
          ) : visible.length === 0 ? (
            <li className="px-2 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {q ? `No ${noun} matches "${query.trim()}".` : `No ${noun} has skills yet. Pick All to choose one.`}
            </li>
          ) : (
            visible.map((e) => {
              const on = current?.key === e.key;
              return (
                <li key={String(e.key)}>
                  <button
                    type="button"
                    onClick={() => setPicked((p) => ({ ...p, [axis]: e.key }))}
                    aria-current={on ? 'true' : undefined}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${on ? '' : 'hover:bg-[var(--bg-hover)]'}`}
                    style={on ? { borderColor: 'color-mix(in srgb, var(--primary) 35%, transparent)', backgroundColor: 'var(--primary-light)' } : { borderColor: 'transparent' }}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className={`truncate text-sm font-semibold ${e.key === 'any' ? 'italic' : ''}`} style={{ color: on ? 'var(--primary)' : 'var(--text-primary)' }}>
                        {e.name}
                      </span>
                      {on && <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />}
                    </span>
                    <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-muted)' }}>
                      {e.count ? `${e.count} ${e.count === 1 ? 'skill' : 'skills'} mapped` : 'No skills yet'}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </aside>

      {/* Selected role */}
      <div className="min-w-0 space-y-4 p-4 sm:p-5">
        {current ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>{ax.label}</p>
                <h3 className="text-lg font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{current.name}</h3>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {selectedRows.length} {selectedRows.length === 1 ? 'skill' : 'skills'} mapped
                </p>
              </div>
              <Button variant="primary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => onAdd(prefill())}>
                Add skill
              </Button>
            </div>

            <div
              className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed"
              style={{ backgroundColor: 'var(--color-info-bg)', borderColor: 'color-mix(in srgb, var(--color-info) 25%, transparent)', color: 'var(--color-info-text)' }}
            >
              <Info className="mt-px h-4 w-4 shrink-0" aria-hidden />
              <span>
                {current.key === 'any'
                  ? `These rules are not tied to one ${noun}, so they apply in every ${noun} (narrowed only by the conditions shown). Employees they cover are checked against these levels in the Skill Matrix; anyone below shows as a gap.`
                  : `Employees in this ${noun} are checked against these levels in the Skill Matrix. Anyone below the required level shows as a gap.`}
              </span>
            </div>

            <DataTable
              variant="card"
              columns={columns}
              data={selectedRows}
              loading={loading}
              actionStyle="icon"
              emptyMessage={`No skills mapped to ${current.name} yet. Add one with Add skill.`}
              onEdit={onEdit}
              onDelete={onDelete}
            />

            <ScaleLegend scale={scale} />
          </>
        ) : (
          <EmptyState
            title="Pick a role"
            description="Choose a department, designation or grade on the left to see the skills it needs."
            action={
              <Button variant="primary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => onAdd({})}>
                Add skill requirement
              </Button>
            }
          />
        )}
      </div>
    </div>
  );
}

export default function CompetencyPage() {
  const [records, setRecords] = useState<Competency[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const { stats, refetch: refetchStats } = useModuleStats('competencies');

  // `category` is accepted by GET /api/competencies, so it filters server-side; options come from the full list.
  const [categoryFilter, setCategoryFilter] = usePersistedState('categoryFilter', '');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Role Requirements (BRD "required skill/competency" — drives Skill Matrix gaps)
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [allCompetencies, setAllCompetencies] = useState<Competency[]>([]);
  const [skillLevels, setSkillLevels] = useState<LevelOpt[]>([]);
  const [departments, setDepartments] = useState<NamedMaster[]>([]);
  const [designations, setDesignations] = useState<NamedMaster[]>([]);
  const [grades, setGrades] = useState<NamedMaster[]>([]);
  const [reqModal, setReqModal] = useState(false);
  const [editReqId, setEditReqId] = useState<number | null>(null);
  const [reqValues, setReqValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteReqId, setDeleteReqId] = useState<number | null>(null);

  // Skill requirements (SkillRequirement — the skill side of the Skill Matrix gaps)
  const [skillReqs, setSkillReqs] = useState<SkillRequirementRow[]>([]);
  const [skills, setSkills] = useState<SkillOpt[]>([]);
  const [skillReqModal, setSkillReqModal] = useState(false);
  const [editSkillReqId, setEditSkillReqId] = useState<number | null>(null);
  const [skillReqValues, setSkillReqValues] = useState<FormVals>({});
  const [deleteSkillReqId, setDeleteSkillReqId] = useState<number | null>(null);
  // How the skill rules are shown: grouped by role (picker + detail) or as one flat list.
  const [skillReqView, setSkillReqView] = useState<'role' | 'list'>('role');

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(categoryFilter ? { category: categoryFilter } : {}) });
        const [res, rRes, lRes, dRes, gRes, grRes, allCRes, srRes, sRes] = await Promise.all([
          fetch(`/api/competencies?${params}`),
          fetch('/api/competency-requirements?limit=200'),
          fetch('/api/skill-levels?limit=50'),
          fetch('/api/masters/departments?limit=500'),
          fetch('/api/masters/designations?limit=500'),
          fetch('/api/masters/grades?limit=500'),
          fetch('/api/competencies?limit=500'),
          fetch('/api/skill-requirements'),
          fetch('/api/skills'),
        ]);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        const [rJson, lJson, dJson, gJson, grJson, allCJson] = await Promise.all([rRes.json(), lRes.json(), dRes.json(), gRes.json(), grRes.json(), allCRes.json()]);
        const srJson = srRes.ok ? await srRes.json() : { data: [] };
        const sJson = sRes.ok ? await sRes.json() : { data: [] };
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
        setRequirements(Array.isArray(rJson) ? rJson : rJson.data ?? []);
        setAllCompetencies(Array.isArray(allCJson) ? allCJson : allCJson.data ?? []);
        setSkillLevels(Array.isArray(lJson) ? lJson : lJson.data ?? []);
        setDepartments(Array.isArray(dJson) ? dJson : dJson.data ?? []);
        setDesignations(Array.isArray(gJson) ? gJson : gJson.data ?? []);
        setGrades(Array.isArray(grJson) ? grJson : grJson.data ?? []);
        setSkillReqs(Array.isArray(srJson) ? srJson : srJson.data ?? []);
        setSkills(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [page, pager.limit, search, categoryFilter, refresh]);

  // Active levels, lowest first — the bars of every mini scale and the legend.
  const scale = useMemo(
    () => skillLevels.filter((l) => l.isActive !== false).sort((a, b) => a.levelNumber - b.levelNumber),
    [skillLevels],
  );
  /** The level a rule points at, with its colour when the levels list has it. */
  const levelFor = (id: number, fallback?: { id: number; levelNumber: number; name: string }): LevelOpt | undefined =>
    skillLevels.find((l) => l.id === id) ?? fallback;

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true });
    setModalOpen(true);
  };

  const handleEdit = (row: Competency) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code ?? '',
      name: row.name,
      category: row.category,
      type: row.type ?? '',
      description: row.description ?? '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      type: values.type || null,
      description: values.description || null,
    };

    const url = editingId ? `/api/competencies/${editingId}` : '/api/competencies';
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }

    setRefresh((n) => n + 1);
    refetchStats();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/competencies/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
    refetchStats();
  };

  const reqFields: FieldDef[] = [
    { name: 'competencyId', label: 'Competency', type: 'select', required: true, options: allCompetencies.map((c) => ({ label: c.name, value: c.id })) },
    { name: 'departmentId', label: 'Department (blank = all)', type: 'select', options: departments.map((d) => ({ label: d.name, value: d.id })), info: 'Leave empty to apply to every department.' },
    { name: 'designationId', label: 'Designation (blank = all)', type: 'select', options: designations.map((d) => ({ label: d.name, value: d.id })), info: 'Leave empty to apply to every designation. A designation rule wins over a department-only rule.' },
    { name: 'gradeId', label: 'Grade (blank = all)', type: 'select', options: grades.map((g) => ({ label: g.name, value: g.id })), info: 'Optional. Leave empty unless the level differs by grade.' },
    // Job Role is no longer offered; an old rule that has one shows it read-only (and keeps it).
    { name: 'jobRole', label: 'Job title (old rule)', type: 'text', disabled: true, showIf: (v) => !!v.jobRole, helpText: 'Set on an older rule. Kept as it is.' },
    { name: 'requiredLevelId', label: 'Required Level', type: 'select', required: true, options: skillLevels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id })), info: 'The lowest level this job needs. Anyone below it shows as a gap.' },
  ];

  const submitRequirement = async (values: Record<string, string | number | boolean>) => {
    const url = editReqId ? `/api/competency-requirements/${editReqId}` : '/api/competency-requirements';
    const res = await fetch(url, {
      method: editReqId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const deleteRequirement = async (id: number) => {
    const res = await fetch(`/api/competency-requirements/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const categoryOptions = useMemo(
    () => [...new Set(allCompetencies.map((c) => c.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((c) => ({ value: c, label: c })),
    [allCompetencies],
  );

  const reqFilterDefs = useMemo<FilterDef<Requirement>[]>(
    () => [
      { key: 'department', label: 'Departments', get: (r) => departments.find((d) => d.id === r.departmentId)?.name, width: 'w-48' },
      { key: 'designation', label: 'Designations', get: (r) => designations.find((d) => d.id === r.designationId)?.name, width: 'w-48' },
      { key: 'grade', label: 'Grades', get: (r) => grades.find((g) => g.id === r.gradeId)?.name, width: 'w-40' },
    ],
    [departments, designations, grades],
  );
  const reqFilters = useTableFilters(requirements, reqFilterDefs);

  const reqColumns: Column<Requirement>[] = [
    { key: 'competencyId', label: 'Competency', className: 'font-medium', render: (r) => r.competency?.name ?? allCompetencies.find((c) => c.id === r.competencyId)?.name ?? `#${r.competencyId}` },
    { key: 'departmentId', label: 'Department', render: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? 'All' },
    { key: 'designationId', label: 'Designation', render: (r) => designations.find((d) => d.id === r.designationId)?.name ?? 'All' },
    { key: 'gradeId', label: 'Grade', render: (r) => grades.find((g) => g.id === r.gradeId)?.name ?? 'All' },
    ...(requirements.some((r) => r.jobRole) ? [{ key: 'jobRole', label: 'Job title (old)', render: (r: Requirement) => r.jobRole || '—' }] : []),
    { key: 'requiredLevelId', label: 'Required Level', render: (r) => <LevelPill level={levelFor(r.requiredLevelId, r.requiredLevel)} /> },
    { key: 'scale', label: 'Level scale', render: (r) => <MiniScale scale={scale} required={levelFor(r.requiredLevelId, r.requiredLevel)} /> },
  ];

  // ── Skill requirements ──
  const skillReqFields: FieldDef[] = [
    { name: 'skillId', label: 'Skill', type: 'select', required: true, options: skills.map((s) => ({ label: s.name, value: s.id })), info: 'The skill this job needs, from the Skills master.' },
    { name: 'requiredLevelId', label: 'Required level', type: 'select', required: true, options: skillLevels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id })), info: 'The lowest level this job needs. Anyone below it shows as a gap on the Skill Matrix.' },
    { name: 'departmentId', label: 'Department', type: 'select', options: [{ label: 'All departments', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))], info: 'Pick a department, or leave "All departments".' },
    { name: 'designationId', label: 'Designation', type: 'select', options: [{ label: 'All designations', value: 0 }, ...designations.map((d) => ({ label: d.name, value: d.id }))], info: 'Pick a designation for a sharper rule. A designation rule wins over a department-only rule for the same skill.' },
    { name: 'gradeId', label: 'Grade (optional)', type: 'select', options: [{ label: 'All grades', value: 0 }, ...grades.map((g) => ({ label: g.name, value: g.id }))], info: 'Only if the level differs by grade. Usually leave "All grades".' },
    { name: 'jobRole', label: 'Job title (old rule)', type: 'text', disabled: true, showIf: (v) => !!v.jobRole, helpText: 'Set on an older rule. Kept as it is.' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true, info: 'Untick to pause this rule without deleting it.' },
  ];

  const submitSkillRequirement = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      skillId: Number(values.skillId),
      requiredLevelId: Number(values.requiredLevelId),
      departmentId: idOrNull(values.departmentId),
      designationId: idOrNull(values.designationId),
      gradeId: idOrNull(values.gradeId),
      isActive: values.isActive !== false,
      // Job Role is not offered any more: new rules get none; an edit leaves an old one untouched.
      ...(editSkillReqId ? {} : { jobRole: null }),
    };
    const url = editSkillReqId ? `/api/skill-requirements/${editSkillReqId}` : '/api/skill-requirements';
    const res = await fetch(url, {
      method: editSkillReqId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const deleteSkillRequirement = async (id: number) => {
    const res = await fetch(`/api/skill-requirements/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  /** New skill rule; the role view passes the picked department / designation / grade as a starting value. */
  const openSkillReqAdd = (prefill: FormVals = {}) => {
    setEditSkillReqId(null);
    setSkillReqValues({ isActive: true, departmentId: 0, designationId: 0, gradeId: 0, ...prefill });
    setSkillReqModal(true);
  };

  const openSkillReqEdit = (r: SkillRequirementRow) => {
    setEditSkillReqId(r.id);
    setSkillReqValues({
      skillId: r.skillId,
      requiredLevelId: r.requiredLevelId,
      departmentId: r.departmentId ?? 0,
      designationId: r.designationId ?? 0,
      gradeId: r.gradeId ?? 0,
      jobRole: r.jobRole ?? undefined,
      isActive: r.isActive,
    });
    setSkillReqModal(true);
  };

  const skillReqFilterDefs = useMemo<FilterDef<SkillRequirementRow>[]>(
    () => [
      { key: 'skill', label: 'Skills', get: (r) => r.skill?.name, width: 'w-44' },
      { key: 'department', label: 'Departments', get: (r) => departments.find((d) => d.id === r.departmentId)?.name, width: 'w-48' },
      { key: 'designation', label: 'Designations', get: (r) => designations.find((d) => d.id === r.designationId)?.name, width: 'w-48' },
    ],
    [departments, designations],
  );
  const skillReqFilters = useTableFilters(skillReqs, skillReqFilterDefs);

  const skillReqColumns: Column<SkillRequirementRow>[] = [
    { key: 'skillId', label: 'Skill', className: 'font-medium', render: (r) => r.skill?.name ?? skills.find((s) => s.id === r.skillId)?.name ?? `#${r.skillId}` },
    { key: 'departmentId', label: 'Department', render: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? 'All' },
    { key: 'designationId', label: 'Designation', render: (r) => designations.find((d) => d.id === r.designationId)?.name ?? 'All' },
    ...(skillReqs.some((r) => r.gradeId) ? [{ key: 'gradeId', label: 'Grade', render: (r: SkillRequirementRow) => grades.find((g) => g.id === r.gradeId)?.name ?? 'All' }] : []),
    ...(skillReqs.some((r) => r.jobRole) ? [{ key: 'jobRole', label: 'Job title (old)', render: (r: SkillRequirementRow) => r.jobRole || '—' }] : []),
    { key: 'requiredLevelId', label: 'Required level', render: (r) => <LevelPill level={levelFor(r.requiredLevelId, r.requiredLevel)} /> },
    { key: 'scale', label: 'Level scale', render: (r) => <MiniScale scale={scale} required={levelFor(r.requiredLevelId, r.requiredLevel)} /> },
    {
      key: 'isActive',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.isActive ? 'success' : 'neutral'} dot>
          {r.isActive ? 'Active' : 'Paused'}
        </StatusBadge>
      ),
    },
  ];

  const columns: Column<Competency>[] = [
    { key: 'code', label: 'Code', render: (row) => <CodePill value={row.code} /> },
    { key: 'name', label: 'Name', sortable: true, className: 'font-medium' },
    { key: 'category', label: 'Category' },
    { key: 'type', label: 'Type', render: (row) => row.type ?? '—' },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.isActive ? 'success' : 'danger'} dot>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Competencies & Role Requirements"
        description="Which level each role needs, skill by skill. Employees in the role are checked against these levels in the Skill Matrix; anyone below shows as a gap."
        actions={
          <Button variant="primary" leftIcon={<Plus className="h-4 w-4" aria-hidden />} onClick={handleAdd}>
            Add Competency
          </Button>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard
        title={<span>Skill requirements by role<InfoTip text={SPECIFICITY_TIP} /></span>}
        description="Pick a department, designation or grade to see the skills it needs and the lowest level it accepts."
        count={loading ? undefined : skillReqView === 'list' ? skillReqFilters.filtered.length : skillReqs.length}
        flush
        actions={
          <>
            <Segmented
              options={[{ value: 'role', label: 'By role' }, { value: 'list', label: 'All rules' }]}
              value={skillReqView}
              onChange={setSkillReqView}
              label="Show skill requirements"
            />
            {skillReqView === 'list' && (
              <Button variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => openSkillReqAdd()}>
                Skill requirement
              </Button>
            )}
          </>
        }
      >
        {skillReqView === 'role' ? (
          <RoleRequirements
            rows={skillReqs}
            skills={skills}
            departments={departments}
            designations={designations}
            grades={grades}
            levels={skillLevels}
            scale={scale}
            loading={loading}
            onAdd={openSkillReqAdd}
            onEdit={openSkillReqEdit}
            onDelete={(r) => setDeleteSkillReqId(r.id)}
          />
        ) : (
          <DataTable
            variant="card"
            columns={skillReqColumns}
            data={skillReqFilters.filtered}
            loading={loading}
            filters={skillReqFilters.controls}
            actionStyle="icon"
            emptyMessage="No skill requirements yet. Add one to say which department or designation needs which skill level."
            onEdit={openSkillReqEdit}
            onDelete={(r) => setDeleteSkillReqId(r.id)}
          />
        )}
      </SectionCard>

      <SectionCard
        title="Competency requirements"
        description="Which department / designation needs which competency level. Anyone below it shows as a gap on the Skill Matrix."
        count={loading ? undefined : reqFilters.filtered.length}
        flush
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden />}
            onClick={() => { setEditReqId(null); setReqValues({}); setReqModal(true); }}
          >
            Competency requirement
          </Button>
        }
      >
        <DataTable
          variant="card"
          columns={reqColumns}
          data={reqFilters.filtered}
          loading={loading}
          filters={reqFilters.controls}
          actionStyle="icon"
          emptyMessage="No requirements yet — the Skill Matrix will be empty until you define which roles need which competencies."
          onEdit={(r) => {
            setEditReqId(r.id);
            setReqValues({
              competencyId: r.competencyId,
              departmentId: r.departmentId ?? undefined,
              designationId: r.designationId ?? undefined,
              gradeId: r.gradeId ?? undefined,
              jobRole: r.jobRole ?? undefined,
              requiredLevelId: r.requiredLevelId,
            });
            setReqModal(true);
          }}
          onDelete={(r) => setDeleteReqId(r.id)}
        />
      </SectionCard>

      <SectionCard
        title="Competencies"
        description="The list competency requirements pick from."
        count={loading ? undefined : pagination.total}
        flush
        actions={
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {stats.active ?? 0} active · {stats.inactive ?? 0} inactive
          </span>
        }
      >
        <DataTable
          variant="card"
          columns={columns}
          data={records}
          pagination={pagination}
          loading={loading}
          searchValue={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          onPageChange={setPage}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => {
            pager.setPageSize(n);
            setPage(1);
          }}
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          actionStyle="icon"
          searchPlaceholder="Search by name, code or category..."
          filters={
            <div className="w-48">
              <SearchableSelect
                value={categoryFilter}
                options={[{ value: '', label: 'All Categories' }, ...categoryOptions]}
                onChange={(v) => { setCategoryFilter(String(v)); setPage(1); }}
                placeholder="All Categories"
              />
            </div>
          }
        />
      </SectionCard>

      <FormModal
        title={editingId ? 'Edit Competency' : 'Add Competency'}
        fields={editingId ? [autoCodeField, ...fields] : [addCodeField, ...fields]}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Competency"
        message="Are you sure you want to soft-delete this competency?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />

      <FormModal
        title={editReqId ? 'Edit Requirement' : 'Add Role Requirement'}
        fields={reqFields}
        initialValues={reqValues}
        isOpen={reqModal}
        onClose={() => setReqModal(false)}
        onSubmit={submitRequirement}
        submitLabel={editReqId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Requirement"
        message="Remove this role requirement?"
        isOpen={deleteReqId !== null}
        onConfirm={() => deleteReqId && deleteRequirement(deleteReqId)}
        onClose={() => setDeleteReqId(null)}
      />

      <FormModal
        title={editSkillReqId ? 'Edit skill requirement' : 'Add skill requirement'}
        fields={skillReqFields}
        initialValues={skillReqValues}
        isOpen={skillReqModal}
        onClose={() => setSkillReqModal(false)}
        onSubmit={submitSkillRequirement}
        submitLabel={editSkillReqId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete skill requirement"
        message="Remove this skill requirement? Employees will no longer show a gap for it."
        isOpen={deleteSkillReqId !== null}
        onConfirm={() => deleteSkillReqId && deleteSkillRequirement(deleteSkillReqId)}
        onClose={() => setDeleteSkillReqId(null)}
      />
    </div>
  );
}
