/**
 * Cost Centres & Projects — one page for both.
 *
 * A cost centre says where an employee's salary belongs (one at a time); a
 * project says which customer work they did (several, by %). They stay two
 * masters and meet at the employee: pick either on the left to see its people
 * on the right, with the cost centre × project salary table underneath.
 *
 * Layout is the user's: show one or both lists, drag the divider or stack the
 * two panes, fold the cost table. Layout choices are remembered in this browser.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Rows2 } from 'lucide-react';
import {
  Alert,
  Button,
  ConfirmDialog,
  FormModal,
  KPICard,
  PageHeader,
  PreviewButton,
  SearchableSelect,
  SectionCard,
  Spinner,
  StatusPillTabs,
  useToast,
  type FieldDef,
  type FieldOption,
  type FieldValue,
} from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import Icon from '@/components/layout/NavIcons';
import ProjectAssignmentsPanel, { formatPercent } from '@/components/masters/ProjectAssignmentsPanel';
import AssignEmployeesModal from '@/components/masters/cost-structure/AssignEmployeesModal';
import CostMatrix from '@/components/masters/cost-structure/CostMatrix';
import StructureDetail, { isBelowFull } from '@/components/masters/cost-structure/StructureDetail';
import StructureList, { type StructureItem } from '@/components/masters/cost-structure/StructureList';
import { activePercent, activeProjects, runLabel, type CostStructure, type Kind, type ProjectRow, type Selection } from '@/components/masters/cost-structure/types';
import { useLayoutPref } from '@/hooks/useLayoutPref';
import { usePersistedState } from '@/hooks/usePersistedState';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { exportBlob, handleExport, type ExportOptions } from '@/lib/export-utils';

type View = 'both' | Kind;
type StatusFilter = 'all' | 'active' | 'inactive';

const PANE = { min: 260, max: 620, initial: 360 };
const clampPane = (w: number) => Math.min(PANE.max, Math.max(PANE.min, Math.round(w)));
const NOUN: Record<Kind, string> = { cc: 'Cost Centre', project: 'Project' };
const TITLE = 'Cost Centres & Projects';
const EXPORT_FILE = 'cost-centres-and-projects';

export default function CostCentresAndProjectsPage() {
  const toast = useToast();
  const [data, setData] = useState<CostStructure | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runId, setRunId] = useState<number | null>(null);
  const [departmentOptions, setDepartmentOptions] = useState<FieldOption[]>([]);

  const [view, setView] = usePersistedState<View>('view', 'both');
  const [status, setStatus] = usePersistedState<StatusFilter>('status', 'all');
  const [search, setSearch] = usePersistedState('search', '');
  const [stacked, setStacked] = useLayoutPref('cost-structure:stacked', false);
  const [paneWidth, setPaneWidth] = useLayoutPref('cost-structure:pane', PANE.initial);
  const [costOpen, setCostOpen] = useLayoutPref('cost-structure:cost-open', true);
  const [selected, setSelected] = useState<Selection | null>(null);

  const [form, setForm] = useState<{ kind: Kind; id: number | null; values: Record<string, FieldValue | undefined> } | null>(null);
  const [deleting, setDeleting] = useState<{ target: Selection; name: string } | null>(null);
  const [assigning, setAssigning] = useState<{ costCentreId?: number; projectId?: number } | null>(null);
  // The row itself, not its id: a new object on every reload would make the panel load twice.
  const [managing, setManaging] = useState<ProjectRow | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/masters/cost-structure${runId ? `?runId=${runId}` : ''}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load cost centres and projects');
      setData(json as CostStructure);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load cost centres and projects');
    }
  }, [runId]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  useEffect(() => {
    // Old /masters/projects links land here with ?view=project.
    if (new URLSearchParams(window.location.search).get('view') === 'project') queueMicrotask(() => setView('project'));
  }, [setView]);

  useEffect(() => {
    fetch('/api/masters/departments?limit=500')
      .then(async (r) => (r.ok ? ((await r.json()) as { data: { id: number; code: string; name: string }[] }).data : []))
      .then((rows) => setDepartmentOptions(rows.map((d) => ({ label: `${d.name} (${d.code})`, value: d.id }))))
      .catch(() => setDepartmentOptions([]));
  }, []);

  const employees = useMemo(() => data?.employees ?? [], [data]);
  const noCostCentre = employees.filter((e) => e.costCentreId === null).length;
  const noProject = employees.filter((e) => activeProjects(e).length === 0).length;
  const belowFull = employees.filter(isBelowFull).length;
  const run = data?.cost?.run ?? null;

  const lists = useMemo<Record<Kind, StructureItem[]>>(() => {
    const ccCount = new Map<number, number>();
    const projectCount = new Map<number, number>();
    for (const e of employees) {
      if (e.costCentreId) ccCount.set(e.costCentreId, (ccCount.get(e.costCentreId) ?? 0) + 1);
      for (const id of new Set(activeProjects(e).map((p) => p.projectId))) projectCount.set(id, (projectCount.get(id) ?? 0) + 1);
    }
    const q = search.trim().toLowerCase();
    const match = (item: StructureItem) =>
      (status === 'all' || item.isActive === (status === 'active')) &&
      (!q || [item.code, item.name, item.sub].some((v) => v?.toLowerCase().includes(q)));
    return {
      cc: (data?.costCentres ?? [])
        .map((c) => ({ id: c.id, code: c.code, name: c.name, sub: c.departmentName, isActive: c.isActive, count: ccCount.get(c.id) ?? 0 }))
        .filter(match),
      project: (data?.projects ?? [])
        .map((p) => ({ id: p.id, code: p.code, name: p.name, sub: p.clientName, isActive: p.isActive, count: projectCount.get(p.id) ?? 0 }))
        .filter(match),
    };
  }, [data, employees, search, status]);

  const pick = useCallback((kind: Kind, id: number) => {
    setSelected({ kind, id });
    // Below the split breakpoint the details sit under the lists.
    if (window.innerWidth < 1024) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, []);

  const openEdit = ({ kind, id }: Selection) => {
    if (kind === 'cc') {
      const c = data?.costCentres.find((x) => x.id === id);
      if (!c) return;
      setForm({
        kind,
        id,
        values: {
          code: c.code,
          name: c.name,
          departmentId: c.departmentId ?? '',
          ownerEmpId: c.ownerEmpId ?? '',
          glCode: c.glCode ?? '',
          glName: c.glName ?? '',
          description: c.description ?? '',
          isActive: c.isActive,
        },
      });
      return;
    }
    const p = data?.projects.find((x) => x.id === id);
    if (p) setForm({ kind, id, values: { code: p.code, name: p.name, clientName: p.clientName ?? '', isActive: p.isActive } });
  };

  const formFields = useMemo<FieldDef[]>(() => {
    if (!form) return [];
    const noun = NOUN[form.kind];
    const fixedCode = form.kind === 'project';
    const code: FieldDef =
      form.id === null
        ? codeField({ label: `${noun} Code` })
        : { name: 'code', label: `${noun} Code`, type: 'text', required: true, disabled: fixedCode, helpText: fixedCode ? 'Fixed once created' : undefined };
    const name: FieldDef = { name: 'name', label: `${noun} Name`, type: 'text', required: true, maxLength: form.kind === 'cc' ? 100 : 150 };
    const active: FieldDef = { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true };
    if (form.kind === 'project') {
      return [code, name, { name: 'clientName', label: 'Client Name', type: 'text', placeholder: 'e.g. Lockheed Martin Corporation' }, active];
    }
    return [
      code,
      name,
      { name: 'departmentId', label: 'Owning Department', type: 'select', options: departmentOptions, helpText: 'Candidates joining this department get this cost centre' },
      { name: 'ownerEmpId', label: 'Budget Owner', type: 'select', options: employees.map((e) => ({ label: `${e.name} (${e.empId})`, value: e.id })), helpText: 'Optional' },
      { name: 'glCode', label: 'GL Code', type: 'text', placeholder: 'e.g. 502010101001', helpText: 'Optional, from Finance' },
      { name: 'glName', label: 'GL Description', type: 'text', placeholder: 'e.g. INDIRECT PROD. OVERHEAD SALARY' },
      { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
      active,
    ];
  }, [form, departmentOptions, employees]);

  const submitForm = async (values: Record<string, string | number | boolean>) => {
    if (!form) return;
    const adding = form.id === null;
    // Spelled out, not looked up: scripts/gen-page-api-writes.mjs reads the paths a page writes to.
    const base = form.kind === 'cc' ? '/api/masters/cost-centres' : '/api/masters/projects';
    const res = await fetch(adding ? base : `${base}/${form.id}`, {
      method: adding ? 'POST' : 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, description: values.description || null }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Save failed');
    toast.success(`${NOUN[form.kind]} ${adding ? 'created' : 'updated'}.`);
    if (adding && typeof json.id === 'number') setSelected({ kind: form.kind, id: json.id });
    await load();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { kind, id } = deleting.target;
    const base = kind === 'cc' ? '/api/masters/cost-centres' : '/api/masters/projects';
    const res = await fetch(`${base}/${id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Delete failed');
      return;
    }
    toast.success(`${NOUN[kind]} deleted.`);
    setSelected(null);
    await load();
  };

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = paneWidth;
    const move = (ev: PointerEvent) => setPaneWidth(clampPane(startWidth + ev.clientX - startX));
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  if (!data) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Masters · Organization" title={TITLE} />
        {loadError ? <Alert tone="danger">{loadError}</Alert> : <div className="flex justify-center py-16"><Spinner /></div>}
      </div>
    );
  }

  // One row per employee: the whole structure in one sheet.
  const exportOptions = (): ExportOptions => {
    const ccNames = new Map(data.costCentres.map((c) => [c.id, c.name]));
    const projectNames = new Map(data.projects.map((p) => [p.id, p.name]));
    return {
      filename: EXPORT_FILE,
      title: TITLE,
      format: 'csv',
      data: employees.map((e) => ({
        [EMP_ID_LABEL]: e.empId,
        Name: e.name,
        Department: e.department ?? '',
        'Cost Centre': e.costCentreId ? (ccNames.get(e.costCentreId) ?? '') : '',
        Projects: activeProjects(e).map((p) => `${projectNames.get(p.projectId) ?? p.projectId} ${formatPercent(p.percent)}`).join('; '),
        'Project Total %': Math.round(activePercent(e) * 100) / 100,
      })),
    };
  };

  const canEdit = data.can.editMaster;
  const kinds: Kind[] = view === 'both' ? ['cc', 'project'] : [view];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Organization"
        title={TITLE}
        description="Cost centre: where an employee's salary belongs. Project: the customer work it is shared across."
        actions={
          <>
            <PreviewButton
              source={() => exportBlob(exportOptions()).then((f) => f.blob)}
              title={`${TITLE} — export`}
              fileName={`${EXPORT_FILE}.csv`}
              size="md"
              disabled={employees.length === 0}
            />
            <Button leftIcon={<Icon name="download" />} onClick={() => handleExport(exportOptions())} disabled={employees.length === 0}>Export</Button>
            {canEdit && <Button variant="primary" leftIcon={<Icon name="employee" />} onClick={() => setAssigning({})}>Assign Employees</Button>}
          </>
        }
      />

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KPICard label="Cost Centres" value={data.costCentres.filter((c) => c.isActive).length} subtitle="Active" tone="info" icon={<Icon name="department" />} />
        <KPICard label="Projects" value={data.projects.filter((p) => p.isActive).length} subtitle="Active" tone="accent" icon={<Icon name="project" />} />
        <KPICard
          label="No Cost Centre"
          value={noCostCentre}
          subtitle="Employees"
          tone={noCostCentre ? 'warning' : 'success'}
          icon={<Icon name="alert-circle" />}
          action={noCostCentre ? { label: 'View', onClick: () => pick('cc', 0) } : undefined}
        />
        <KPICard
          label="Project Below 100%"
          value={belowFull}
          subtitle="Employees"
          tone={belowFull ? 'warning' : 'success'}
          icon={<Icon name="project" />}
          action={belowFull ? { label: 'View', onClick: () => pick('project', -1) } : undefined}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <StatusPillTabs<View>
          items={[
            { value: 'both', label: 'Both' },
            { value: 'cc', label: 'Cost Centres', count: data.costCentres.length },
            { value: 'project', label: 'Projects', count: data.projects.length },
          ]}
          value={view}
          onChange={setView}
          idPrefix="cost-view"
        />
        <div className="w-36">
          <SearchableSelect
            value={status === 'all' ? '' : status}
            options={[{ label: 'Active', value: 'active' }, { label: 'Inactive', value: 'inactive' }]}
            onChange={(v) => setStatus(v === '' ? 'all' : (v as StatusFilter))}
            placeholder="All Status"
          />
        </div>
        <div className="min-w-48 flex-1 sm:max-w-xs">
          <input
            className="form-control"
            placeholder="Search code, name, client…"
            aria-label="Search cost centres and projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="ml-auto hidden lg:block">
          <Button size="sm" leftIcon={stacked ? <Columns2 size={14} /> : <Rows2 size={14} />} onClick={() => setStacked((s) => !s)}>
            {stacked ? 'Side by side' : 'Stacked'}
          </Button>
        </div>
      </div>

      <div
        className={`grid grid-cols-1 gap-4 ${stacked ? '' : 'lg:grid-cols-[var(--pane)_10px_minmax(0,1fr)] lg:gap-2'}`}
        style={{ '--pane': `${paneWidth}px` } as React.CSSProperties}
      >
        <div className={`min-w-0 ${stacked ? 'grid items-start gap-4 md:grid-cols-[repeat(auto-fit,minmax(320px,1fr))]' : 'space-y-4'}`}>
          {kinds.map((kind) => (
            <StructureList
              key={kind}
              title={kind === 'cc' ? 'Cost Centres' : 'Projects'}
              addLabel={`Add ${NOUN[kind]}`}
              items={lists[kind]}
              noneLabel={kind === 'cc' ? 'No cost centre' : 'No project'}
              noneCount={kind === 'cc' ? noCostCentre : noProject}
              filtered={search.trim() !== '' || status !== 'all'}
              selectedId={selected?.kind === kind ? selected.id : null}
              onPick={(id) => pick(kind, id)}
              onAdd={canEdit ? () => setForm({ kind, id: null, values: { isActive: true } }) : undefined}
            />
          ))}
        </div>

        {!stacked && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the list"
            aria-valuenow={paneWidth}
            aria-valuemin={PANE.min}
            aria-valuemax={PANE.max}
            tabIndex={0}
            title="Drag to resize, double-click to reset"
            onPointerDown={startDrag}
            onDoubleClick={() => setPaneWidth(PANE.initial)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setPaneWidth((w) => clampPane(w - 20));
              if (e.key === 'ArrowRight') setPaneWidth((w) => clampPane(w + 20));
            }}
            className="group hidden cursor-col-resize touch-none justify-center lg:flex"
          >
            <span className="w-1 rounded-full bg-[var(--border-main)] transition-colors group-hover:bg-[var(--primary)] group-focus-visible:bg-[var(--primary)]" />
          </div>
        )}

        <div ref={detailRef} className="min-w-0 scroll-mt-24">
          <StructureDetail
            data={data}
            selected={selected}
            onEdit={openEdit}
            onDelete={(target, name) => setDeleting({ target, name })}
            onAssign={(s) => setAssigning(s.id <= 0 ? {} : s.kind === 'cc' ? { costCentreId: s.id } : { projectId: s.id })}
            onManage={(id) => setManaging(data.projects.find((p) => p.id === id) ?? null)}
          />
        </div>
      </div>

      {data.cost && (
        <SectionCard
          flush
          title="Salary by cost centre and project"
          description={run ? `${runLabel(run)} gross. Project shares come from Payroll → Project Allocations.` : 'No payroll has been calculated yet.'}
          actions={
            run && (
              <>
                <div className="w-40">
                  <SearchableSelect
                    value={run.id}
                    options={data.cost.runs.map((r) => ({ label: runLabel(r), value: r.id }))}
                    onChange={(v) => setRunId(v === '' ? null : Number(v))}
                    placeholder="Payroll month"
                  />
                </div>
                <Button size="sm" onClick={() => setCostOpen((o) => !o)} aria-expanded={costOpen}>{costOpen ? 'Hide' : 'Show'}</Button>
              </>
            )
          }
        >
          {run && costOpen && <CostMatrix costCentres={data.costCentres} projects={data.projects} lines={data.cost.lines} onPick={pick} />}
        </SectionCard>
      )}

      <FormModal
        title={form ? `${form.id === null ? 'Add' : 'Edit'} ${NOUN[form.kind]}` : ''}
        fields={formFields}
        initialValues={form?.values}
        isOpen={form !== null}
        onClose={() => setForm(null)}
        onSubmit={submitForm}
        submitLabel={form?.id === null ? 'Create' : 'Update'}
        layout="two-column"
      />

      <ConfirmDialog
        title={deleting ? `Delete ${deleting.name}?` : 'Delete'}
        message="It is removed from the list and its code is not used again. Employees still assigned to it block the delete."
        confirmLabel="Delete"
        isOpen={deleting !== null}
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      />

      {assigning && <AssignEmployeesModal data={data} preset={assigning} onClose={() => setAssigning(null)} onSaved={() => void load()} />}

      <ProjectAssignmentsPanel
        project={managing}
        canEdit={canEdit}
        onClose={() => setManaging(null)}
        onChanged={() => void load()}
      />
    </div>
  );
}
