/**
 * Project Allocations — the input grid behind Reports > Finance > Project
 * Cost (KUN "Final Project Wise General Costing" sheet). For each payroll
 * month every employee's gross is split across customer projects by
 * percentage, tagged PRODUCTION or FAI; each employee's rows must total 100%.
 * "Copy from previous month" reproduces the prior month so only changes need
 * editing — the same way KUN carries the sheet forward.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, DataTable, KPICard, KPIGrid, OverlayModal, PageHeader, SearchableSelect, StatusBadge, useConfirm, useToast, type Column } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface Project { id: number; code: string; name: string }
interface Option { id: number; name: string }
interface AllocationRow { projectId: number; percentage: number; category: 'PRODUCTION' | 'FAI' }
interface EmployeeRow {
  id?: number;
  employeeId: number;
  employeeCode: string;
  name: string;
  department: string | null;
  totalPct: number;
  allocations: AllocationRow[];
}
interface EditLine { projectId: number | ''; percentage: string; category: 'PRODUCTION' | 'FAI' }

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CATEGORIES: { label: string; value: 'PRODUCTION' | 'FAI' }[] = [
  { label: 'Production', value: 'PRODUCTION' },
  { label: 'FAI', value: 'FAI' },
];

function AllocationModal({
  employee,
  projects,
  year,
  month,
  onClose,
  onSaved,
}: {
  employee: EmployeeRow;
  projects: Project[];
  year: number;
  month: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [lines, setLines] = useState<EditLine[]>(
    employee.allocations.length
      ? employee.allocations.map((a) => ({ projectId: a.projectId, percentage: String(a.percentage), category: a.category }))
      : [{ projectId: '', percentage: '', category: 'PRODUCTION' }]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projectOptions = projects.map((p) => ({ label: `${p.name} (${p.code})`, value: p.id }));
  const total = lines.reduce((s, l) => s + (parseFloat(l.percentage) || 0), 0);

  const setLine = (i: number, patch: Partial<EditLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const save = async () => {
    const allocations = lines
      .filter((l) => l.projectId !== '' && l.percentage !== '')
      .map((l) => ({ projectId: Number(l.projectId), percentage: parseFloat(l.percentage), category: l.category }));
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/payroll/project-allocations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month, employeeId: employee.employeeId, allocations }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      toast.success(`Allocations saved for ${employee.name}`);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <OverlayModal
      open
      title={`Project allocation — ${employee.name}`}
      subtitle={`${employee.employeeCode} · ${MONTH_NAMES[month]} ${year} · total must equal 100%`}
      onClose={onClose}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save allocations'}</Button>
        </>
      }
    >
      {error && <Alert tone="danger">{error}</Alert>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[var(--text-muted)]">
            <th className="py-2 pr-2">Project</th>
            <th className="py-2 pr-2 w-32">Category</th>
            <th className="py-2 pr-2 w-28">%</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <SearchableSelect
                  options={projectOptions}
                  value={l.projectId === '' ? undefined : l.projectId}
                  onChange={(v) => setLine(i, { projectId: v === '' ? '' : Number(v) })}
                  placeholder="Select project"
                />
              </td>
              <td className="py-1 pr-2">
                <select
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
                  value={l.category}
                  onChange={(e) => setLine(i, { category: e.target.value as 'PRODUCTION' | 'FAI' })}
                >
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </td>
              <td className="py-1 pr-2">
                <input
                  type="number" min={0} max={100} step={0.01}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
                  value={l.percentage}
                  onChange={(e) => setLine(i, { percentage: e.target.value })}
                />
              </td>
              <td className="py-1">
                <button className="text-[var(--text-muted)] hover:text-[var(--danger)]" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove row">
                  <Trash2 size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex items-center justify-between">
        <Button variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, { projectId: '', percentage: '', category: 'PRODUCTION' }])}>
          <Plus size={14} /> Add project
        </Button>
        <span className={Math.abs(total - 100) <= 0.01 ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>
          Total: {total.toFixed(2)}% {Math.abs(total - 100) <= 0.01 ? '✓' : '(must be 100%)'}
        </span>
      </div>
    </OverlayModal>
  );
}

export default function ProjectAllocationsPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [month, setMonth] = usePersistedState('month', now.getMonth() + 1);
  const [page, setPage] = useState(1);
  const pager = usePageSize(50);
  const [search, setSearch] = usePersistedState('search', '');
  const [departmentId, setDepartmentId] = usePersistedState('departmentId', '');
  const [departments, setDepartments] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<EmployeeRow[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [copying, setCopying] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/org-options?table=Department')
      .then((r) => (r.ok ? r.json() : []))
      .then((o: Option[]) => setDepartments(o))
      .catch(() => setDepartments([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ year: String(year), month: String(month), page: String(page), limit: String(pager.limit), search });
      if (departmentId) params.set('departmentId', departmentId);
      const res = await fetch(`/api/payroll/project-allocations?${params}`);
      const json = (await res.json()) as { error?: string } & { data: EmployeeRow[]; projects: Project[]; pagination: { page: number; total: number; totalPages: number } };
      if (!res.ok) throw new Error(json.error ?? 'Load failed');
      setData(json.data);
      setProjects(json.projects);
      setPagination(json.pagination);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Load failed');
    } finally {
      setLoading(false);
    }
  }, [year, month, page, pager.limit, search, departmentId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const copyPrev = async () => {
    setCopying(true);
    try {
      const res = await fetch('/api/payroll/project-allocations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'copy', year, month }),
      });
      const json = (await res.json()) as { copied?: number; message?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Copy failed');
      toast.success(json.message ?? `Copied ${json.copied} allocation rows`);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Copy failed');
    } finally {
      setCopying(false);
    }
  };

  const fillFromAssignments = async () => {
    const ok = await confirm({
      title: `Fill ${MONTH_NAMES[month]} ${year} from assignments?`,
      message: 'Uses the project shares in Masters → Cost Centres & Projects. Employees who already have an allocation this month are not changed.',
      confirmLabel: 'Fill',
    });
    if (!ok) return;
    setFilling(true);
    try {
      const res = await fetch('/api/payroll/project-allocations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'from-assignments', year, month }),
      });
      const json = (await res.json()) as { filled?: number; keptExisting?: number; below100?: number; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Fill failed');
      const rest = [
        json.keptExisting ? `${json.keptExisting} already had one` : '',
        json.below100 ? `${json.below100} skipped, projects below 100%` : '',
      ].filter(Boolean).join('; ');
      toast.success(`${json.filled ?? 0} employee(s) filled.${rest ? ` ${rest}.` : ''}`);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Fill failed');
    } finally {
      setFilling(false);
    }
  };

  const allocatedCount = data.filter((r) => Math.abs(r.totalPct - 100) <= 0.01).length;
  const partialCount = data.filter((r) => r.totalPct > 0 && Math.abs(r.totalPct - 100) > 0.01).length;

  const columns: Column<EmployeeRow>[] = [
    { key: 'employeeCode', label: 'Employee', render: (r) => r.employeeCode },
    { key: 'name', label: 'Name', render: (r) => r.name },
    { key: 'department', label: 'Department', render: (r) => r.department ?? '—' },
    {
      key: 'allocations',
      label: 'Projects',
      render: (r) => (r.allocations.length ? `${r.allocations.length} project(s)` : '—'),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) =>
        Math.abs(r.totalPct - 100) <= 0.01 ? <StatusBadge tone="success">100%</StatusBadge>
          : r.totalPct > 0 ? <StatusBadge tone="warning">{r.totalPct.toFixed(2)}%</StatusBadge>
            : <StatusBadge tone="neutral">Not allocated</StatusBadge>,
    },
    {
      key: 'actions',
      label: '',
      render: (r) => <Button variant="secondary" size="sm" onClick={() => setEditing(r)}>Edit</Button>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Project Allocations"
        description="Split each employee's monthly salary cost across customer projects (Production / FAI). Feeds Reports → Finance → Project Cost."
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="block text-[var(--text-muted)]">Month</span>
          <select className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5" value={month} onChange={(e) => { setMonth(Number(e.target.value)); setPage(1); }}>
            {MONTH_NAMES.slice(1).map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-[var(--text-muted)]">Year</span>
          <input
            type="number" step="any" className="w-24 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
            value={year} onChange={(e) => { setYear(Number(e.target.value)); setPage(1); }}
          />
        </label>
        <input
          className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
          placeholder="Search employee…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <div className="min-w-[160px] text-sm">
          <span className="block text-[var(--text-muted)]">Department</span>
          <SearchableSelect
            value={departmentId ? Number(departmentId) : ''}
            options={departments.map((d) => ({ label: d.name, value: d.id }))}
            placeholder="All Departments"
            onChange={(v) => { setDepartmentId(v === '' ? '' : String(v)); setPage(1); }}
          />
        </div>
        {(search !== '' || departmentId !== '') && (
        <div className="flex items-end">
          <ResetFiltersButton count={[(search !== ''), (departmentId !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setDepartmentId(''); setPage(1); }} />
        </div>
        )}
        <Button variant="secondary" onClick={fillFromAssignments} disabled={filling || projects.length === 0}>
          {filling ? 'Filling…' : 'Fill from assignments'}
        </Button>
        <Button variant="secondary" onClick={copyPrev} disabled={copying}>
          {copying ? 'Copying…' : `Copy from ${MONTH_NAMES[month === 1 ? 12 : month - 1]} ${month === 1 ? year - 1 : year}`}
        </Button>
      </div>

      {projects.length === 0 && !loading && (
        <Alert tone="warning">No active projects for this company — create them in Masters → Cost Centres & Projects first.</Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      <KPIGrid>
        <KPICard label="Employees" value={pagination.total} />
        <KPICard label="Fully allocated (this page)" value={allocatedCount} tone="success" />
        <KPICard label="Partial (this page)" value={partialCount} tone="warning" />
      </KPIGrid>

      <DataTable
        columns={columns}
        data={data}
        rowKey={(r) => r.employeeId}
        loading={loading}
        emptyMessage={`No employees found for ${MONTH_NAMES[month]} ${year}`}
        pagination={{ page: pagination.page, limit: pager.limit, total: pagination.total, totalPages: pagination.totalPages }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
      />

      {editing && (
        <AllocationModal
          employee={editing}
          projects={projects}
          year={year}
          month={month}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}
