'use client';

/**
 * Individual Development Plans (BRD §48/§53) — employee career-development
 * goals tied to competency/skill gaps, target levels, recommended programs
 * and mentors.
 */

import { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PeriodFilter, PreviewButton, StatusBadge, StatusFilterTabs, RowIconButton } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import { todayIso, type ReportPeriod } from '@/lib/reportPeriod';
import { empId } from '@/lib/employeeId';

interface Idp {
  id: number;
  employeeId: number;
  title: string;
  goal: string | null;
  targetDate: string | null;
  status: string;
  approvedByUserId: number | null;
  mentorEmployeeId: number | null;
  competencyId: number | null;
  skillId: number | null;
  currentLevelId: number | null;
  targetLevelId: number | null;
  trainingProgramId: number | null;
  startDate: string | null;
}

interface Lookup { value: number; label: string }

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee', type: 'select', required: true, typeToSearch: true, placeholder: 'Choose an employee',
    info: 'The person this development plan is for.' },
  { name: 'title', label: 'Development Goal Title', type: 'text', required: true, placeholder: 'e.g. Become a certified machine setter',
    info: 'A short name for the goal, in plain words.' },
  { name: 'goal', label: 'Goal / Outcome', type: 'textarea',
    info: 'What the person should be able to do at the end. Example: set up Machine 4 alone, with no rejects.' },
  { name: 'competencyId', label: 'Competency', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'A wider ability this goal builds, such as Quality Awareness. Leave empty if the goal is about one skill only.' },
  { name: 'skillId', label: 'Skill', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The exact skill to grow, such as Machine Setting. Leave empty if the goal is not about one skill.' },
  { name: 'currentLevelId', label: 'Current Level', type: 'select', placeholder: 'Optional',
    info: 'How good the person is at this skill today. Example: 1 · Beginner.' },
  { name: 'targetLevelId', label: 'Target Level', type: 'select', placeholder: 'Optional',
    info: 'The level the person should reach by the target date. Example: 3 · Advanced.' },
  { name: 'trainingProgramId', label: 'Recommended Program', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'A course that will help reach the goal. Leave empty if learning will happen on the job.' },
  { name: 'mentorEmployeeId', label: 'Mentor', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'A senior colleague who will guide and check progress. Leave empty if no mentor is assigned.' },
  { name: 'startDate', label: 'Start Date', type: 'date', info: 'When work on this plan begins.' },
  { name: 'targetDate', label: 'Target Date', type: 'date', info: 'The date by which the goal should be reached.' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  ACTIVE: 'info',
  COMPLETED: 'success',
  ON_HOLD: 'warning',
  CANCELLED: 'neutral',
};

const IDP_STATUSES = ['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
const IDP_TONES = { active: 'default', cancelled: 'neutral' } as const;
const getIdpStatus = (r: Idp) => r.status;

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

// useSearchParams needs a Suspense boundary for the static prerender.
export default function IdpPage() {
  return (
    <Suspense fallback={null}>
      <IdpContent />
    </Suspense>
  );
}

/** Pre-fill keys accepted in the URL (?employeeId=&skillId=&targetLevelId=). */
const PREFILL_PARAMS = ['employeeId', 'skillId', 'targetLevelId'];

function IdpContent() {
  const searchParams = useSearchParams();
  const [rows, setRows] = useState<Idp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Idp | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [preset, setPreset] = useState<Record<string, number>>({});
  const [skills, setSkills] = useState<Lookup[]>([]);
  const [competencies, setCompetencies] = useState<Lookup[]>([]);
  const [levels, setLevels] = useState<Lookup[]>([]);
  const [programs, setPrograms] = useState<Lookup[]>([]);

  // Period by target date. Chain: period → org dropdowns → status tabs, so the
  // KPIs and tab counts follow the period and dropdowns.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => rows.filter((r) => inPeriod(r.targetDate)), [rows, inPeriod]);
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Idp>[]>(() => employeeOrgFilters<Idp>(dir, (r) => dir.byId.get(r.employeeId)), [dir]);
  const f = useTableFilters(periodRows, filterDefs);
  const tabs = useStatusTabs(f.filtered, getIdpStatus, { statuses: IDP_STATUSES, tones: IDP_TONES, initial: 'ACTIVE' });

  const employeeText = (id: number | null) => {
    if (id == null) return '';
    const e = dir.byId.get(id);
    return e ? `${e.name} (${empId(e)})` : dir.loading ? '…' : `#${id}`;
  };
  const lookupText = (list: Lookup[], id: number | null) => (id == null ? '' : list.find((o) => o.value === id)?.label ?? `#${id}`);
  const skillText = (r: Idp) => {
    const name = r.skillId != null ? lookupText(skills, r.skillId) : lookupText(competencies, r.competencyId);
    const target = lookupText(levels, r.targetLevelId);
    return name && target ? `${name} → ${target}` : name || (target ? `→ ${target}` : '');
  };

  // Pickers by name. Active employees only, plus whoever is already on the plan being edited.
  const formFields: FieldDef[] = useMemo(() => {
    const keep = new Set([editing?.employeeId, editing?.mentorEmployeeId].filter((n): n is number => n != null));
    const people = [...dir.byId.values()]
      .filter((e) => e.isActive || keep.has(e.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: e.id, label: `${e.name} (${empId(e)})` }));
    const options: Record<string, Lookup[]> = {
      employeeId: people,
      mentorEmployeeId: people,
      competencyId: competencies,
      skillId: skills,
      currentLevelId: levels,
      targetLevelId: levels,
      trainingProgramId: programs,
    };
    return fields.map((fd) => (options[fd.name] ? { ...fd, options: options[fd.name] } : fd));
  }, [dir.byId, editing, competencies, skills, levels, programs]);

  useEffect(() => {
    const load = (url: string, map: (r: Record<string, unknown>) => Lookup, set: (l: Lookup[]) => void) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : []))
        .then((j: unknown) => {
          const list = Array.isArray(j) ? j : (j as { data?: unknown[] }).data;
          set(Array.isArray(list) ? (list as Record<string, unknown>[]).map(map) : []);
        })
        .catch(() => set([]));
    const byName = (r: Record<string, unknown>) => ({ value: Number(r.id), label: String(r.name) });
    void load('/api/skills?limit=500', byName, setSkills);
    void load('/api/competencies?limit=500', byName, setCompetencies);
    void load('/api/skill-levels?limit=500', (r) => ({ value: Number(r.id), label: `${r.levelNumber} · ${r.name}` }), setLevels);
    void load('/api/training-programs?limit=500', byName, setPrograms);
  }, []);

  // Opened from the skill matrix or a profile: start a new plan with those values filled.
  // Done while rendering (not in an effect) so the form opens on the first paint.
  const query = searchParams.toString();
  const [handledQuery, setHandledQuery] = useState<string | null>(null);
  if (query !== handledQuery) {
    setHandledQuery(query);
    const next: Record<string, number> = {};
    for (const p of PREFILL_PARAMS) {
      const n = Number(searchParams.get(p));
      if (n > 0) next[p] = n;
    }
    if (Object.keys(next).length) {
      setEditing(null);
      setPreset(next);
      setModalOpen(true);
    }
  }

  useEffect(() => {
    let mounted = true;
    fetch('/api/idp')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed');
        return r.json();
      })
      .then((j) => { if (mounted) setRows(j.data); })
      .catch((e) => { if (mounted) setError(e.message); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [refresh]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editing ? `/api/idp/${editing.id}` : '/api/idp', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setEditing(null);
    setRefresh((n) => n + 1);
  };

  const approve = async (id: number) => {
    const res = await fetch(`/api/idp/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'APPROVE' }) });
    if (!res.ok) { setError((await res.json()).error ?? 'Approve failed'); return; }
    setRefresh((n) => n + 1);
  };

  const [notice, setNotice] = useState<string | null>(null);
  /** The plan's goal goes to Training Needs, where it is approved like any other. */
  const raiseNeed = async (id: number) => {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/idp/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'RAISE_NEED' }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not raise the training need'); return; }
    setNotice('Training need raised — it is waiting for approval under Training Needs.');
  };

  const columns: Column<Idp>[] = [
    { key: 'employeeId', label: 'Employee', sortable: true, render: (r) => <span className="font-medium">{employeeText(r.employeeId)}</span>, sortValue: (r) => employeeText(r.employeeId) },
    { key: 'title', label: 'Goal', sortable: true },
    { key: 'skillId', label: 'Skill / Target', render: (r) => skillText(r) || '—', sortValue: (r) => skillText(r) },
    { key: 'trainingProgramId', label: 'Program', render: (r) => lookupText(programs, r.trainingProgramId) || '—', sortValue: (r) => lookupText(programs, r.trainingProgramId) },
    { key: 'mentorEmployeeId', label: 'Mentor', render: (r) => employeeText(r.mentorEmployeeId) || '—', sortValue: (r) => employeeText(r.mentorEmployeeId) },
    { key: 'targetDate', label: 'Target', render: (r) => r.targetDate?.slice(0, 10) ?? '—' },
    {
      key: 'status', label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'info'}>{r.status.replace('_', ' ')}</StatusBadge>,
    },
    {
      key: 'need', label: 'Training',
      render: (r) => (r.status === 'COMPLETED' || r.status === 'CANCELLED'
        ? '—'
        : <Button size="xs" variant="secondary" onClick={(e) => { e.stopPropagation(); void raiseNeed(r.id); }}>Raise need</Button>),
    },
    {
      key: 'actions', label: 'Approval',
      render: (r) => r.approvedByUserId
        ? <span className="text-xs" style={{ color: 'var(--color-success)' }}>Approved</span>
        : <RowIconButton kind="approve" onClick={() => approve(r.id)} />,
    },
  ];

  const shown = f.filtered;
  const today = todayIso();
  const overdue = shown.filter((r) => (r.status === 'ACTIVE' || r.status === 'ON_HOLD') && !!r.targetDate && dayKey(r.targetDate) < today).length;
  const approvedCount = shown.filter((r) => r.approvedByUserId).length;

  const exportRows = () => tabs.filtered.map((r) => ({ Employee: employeeText(r.employeeId), Title: r.title, Goal: r.goal ?? '', Skill: skillText(r), Program: lookupText(programs, r.trainingProgramId), Mentor: employeeText(r.mentorEmployeeId), Target: r.targetDate?.slice(0, 10) ?? '', Status: r.status, Approved: r.approvedByUserId ? 'Yes' : 'No' }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Individual Development Plans"
        description="Career-development goals tied to competency gaps, target levels and mentors."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'IDP')} disabled={!tabs.filtered.length}
              title="Individual Development Plans"
              fileName="idp.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('idp.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('idp.xlsx', exportRows(), 'IDP')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Individual Development Plans', [
                { label: 'Employee', value: (r: Idp) => employeeText(r.employeeId) },
                { label: 'Title', value: (r: { title: string }) => r.title },
                { label: 'Goal', value: (r: { goal: string | null }) => r.goal },
                { label: 'Skill / Target', value: (r: Idp) => skillText(r) },
                { label: 'Mentor', value: (r: Idp) => employeeText(r.mentorEmployeeId) },
                { label: 'Target', value: (r: { targetDate: string | null }) => r.targetDate?.slice(0, 10) },
                { label: 'Status', value: (r: { status: string }) => r.status },
                { label: 'Approved', value: (r: { approvedByUserId: number | null }) => (r.approvedByUserId ? 'Yes' : 'No') },
              ], tabs.filtered)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setPreset({}); setModalOpen(true); }}>
              + New IDP
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Plans" value={shown.length} tone="info" subtitle={`${approvedCount} approved`} />
        <KPICard label="Active" value={shown.filter((r) => r.status === 'ACTIVE').length} tone="accent" />
        <KPICard label="Completed" value={shown.filter((r) => r.status === 'COMPLETED').length} tone="success" />
        <KPICard label="Overdue" value={overdue} tone="danger" subtitle="Open and past the target date" highlight={overdue > 0} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        <PeriodControl basis="Target date" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={tabs.filtered}
        loading={loading}
        filters={f.controls}
        onEdit={(r) => { setEditing(r); setModalOpen(true); }}
        onDelete={(r) => setDeleteId(r.id)}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} development plans.` : 'No development plans yet.'}
      />

      <FormModal
        title={editing ? 'Edit IDP' : 'New Individual Development Plan'}
        fields={formFields}
        initialValues={editing ? { ...editing, startDate: editing.startDate?.slice(0, 10), targetDate: editing.targetDate?.slice(0, 10) } as Record<string, string | number | boolean> : preset}
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        onSubmit={handleSubmit}
        submitLabel={editing ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete IDP"
        message="Delete this development plan?"
        isOpen={deleteId !== null}
        onConfirm={async () => {
          if (deleteId) await fetch(`/api/idp/${deleteId}`, { method: 'DELETE' });
          setDeleteId(null);
          setRefresh((n) => n + 1);
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
