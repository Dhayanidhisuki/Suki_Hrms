/**
 * Goal Templates — catalogue of reusable KRA+KPI bundles (Performance).
 *
 * Weightage is Model A, live in WeightageBuilder and re-checked on save.
 * In-place edit is refused once the template has pending/accepted assignments;
 * Clone creates a new Draft instead.
 */

'use client';

import { Eye, Pencil } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, ConfirmDialog, DataTable, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs,
  type Column, type BadgeTone, RowAction,
} from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import WeightageBuilder, { type BuilderKra, type MasterKpi, type MasterKra } from '@/components/performance/WeightageBuilder';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { AUTO_CODE_PLACEHOLDER, AUTO_CODE_HELP } from '@/components/ui/codeField';

interface TemplateKpi {
  id: number;
  kpiId: number;
  target: string;
  weightage: string;
  minThreshold: string | null;
  maxTarget: string | null;
  measurementType?: string;
  unit?: string;
  kpi?: { id: number; code: string; name: string };
}
interface TemplateKra {
  id: number;
  kraId: number;
  weightage: string;
  kpis: TemplateKpi[];
  kra?: { id: number; code: string; name: string };
}
interface TemplateRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  departmentId: number | null;
  designationId: number | null;
  jobRole: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  lockedByAssignments?: number;
  kras: TemplateKra[];
  _count?: { kras: number };
}

interface Option { id: number; code: string; name: string }

const STATUS_TONE: Record<TemplateRow['status'], BadgeTone> = {
  DRAFT: 'neutral',
  ACTIVE: 'success',
  INACTIVE: 'danger',
};

const TEMPLATE_STATUSES = ['DRAFT', 'ACTIVE', 'INACTIVE'];
const getTemplateStatus = (t: TemplateRow) => t.status;

type Header = {
  name: string;
  description: string;
  departmentId: string;
  designationId: string;
  jobRole: string;
  status: TemplateRow['status'];
};

const BLANK: Header = { name: '', description: '', departmentId: '', designationId: '', jobRole: '', status: 'DRAFT' };

type Mode = 'list' | 'create' | 'edit' | 'view';

export default function GoalTemplatesPage() {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [kras, setKras] = useState<MasterKra[]>([]);
  const [kpis, setKpis] = useState<MasterKpi[]>([]);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [designations, setDesignations] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = usePersistedState('search', '');
  const [filterDept, setFilterDept] = usePersistedState('filterDept', '');
  const [filterDesig, setFilterDesig] = usePersistedState('filterDesig', '');

  const [mode, setMode] = useState<Mode>('list');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [header, setHeader] = useState<Header>(BLANK);
  // Add only: a typed code, or blank for the next GT-#### (not editable after).
  const [newCode, setNewCode] = useState('');
  const [lines, setLines] = useState<BuilderKra[]>([]);
  const [saving, setSaving] = useState(false);
  const [deactivateId, setDeactivateId] = useState<number | null>(null);

  // Server-filtered by `status`, so no per-status counts; the hook just carries the selected tab.
  const tabs = useStatusTabs(templates, getTemplateStatus, { statuses: TEMPLATE_STATUSES, includeUnknown: false, hideCounts: true });
  const filterStatus = tabs.value.toUpperCase();

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        ...(search ? { search } : {}),
        ...(filterDept ? { departmentId: filterDept } : {}),
        ...(filterDesig ? { designationId: filterDesig } : {}),
        ...(filterStatus ? { status: filterStatus } : {}),
      });
      const res = await fetch(`/api/masters/goal-templates?${params}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load templates');
      setTemplates((await res.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [search, filterDept, filterDesig, filterStatus]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchTemplates(); }, [fetchTemplates]);

  useEffect(() => {
    void (async () => {
      const [k, p, d, g] = await Promise.all([
        // Only KRAs effective today — the save would be rejected otherwise
        // (BRD §8), so don't offer them in the picker.
        fetch(`/api/masters/kra?status=ACTIVE&all=true&effectiveOn=${new Date().toISOString().slice(0, 10)}`),
        fetch('/api/masters/kpi?status=ACTIVE&all=true'),
        fetch('/api/masters/departments?limit=500'),
        fetch('/api/masters/designations?limit=500'),
      ]);
      if (k.ok) setKras((await k.json()).data ?? []);
      if (p.ok) setKpis((await p.json()).data ?? []);
      if (d.ok) setDepartments((await d.json()).data ?? []);
      if (g.ok) setDesignations((await g.json()).data ?? []);
    })();
  }, []);

  const toLines = (t: TemplateRow): BuilderKra[] =>
    t.kras.map((k) => ({
      kraId: k.kraId,
      weightage: Number(k.weightage),
      kpis: k.kpis.map((p) => ({
        kpiId: p.kpiId,
        target: Number(p.target),
        weightage: Number(p.weightage),
        minThreshold: p.minThreshold != null ? Number(p.minThreshold) : undefined,
        maxTarget: p.maxTarget != null ? Number(p.maxTarget) : undefined,
      })),
    }));

  const startNew = () => {
    setEditingId(null);
    setHeader(BLANK);
    setNewCode('');
    setLines([]);
    setMode('create');
    setError(null);
  };

  const open = async (t: TemplateRow, next: 'edit' | 'view') => {
    setError(null);
    const res = await fetch(`/api/masters/goal-templates/${t.id}`);
    const body = res.ok ? await res.json() : t;
    setEditingId(t.id);
    setHeader({
      name: body.name,
      description: body.description ?? '',
      departmentId: body.departmentId != null ? String(body.departmentId) : '',
      designationId: body.designationId != null ? String(body.designationId) : '',
      jobRole: body.jobRole ?? '',
      status: body.status,
    });
    setLines(toLines(body));
    if (next === 'edit' && Number(body.lockedByAssignments) > 0) {
      setError('This template has active assignments. Clone it to revise; in-place edit is blocked.');
      setMode('view');
      return;
    }
    setMode(next);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...(editingId ? {} : { code: newCode.trim() || undefined }),
        name: header.name,
        description: header.description || null,
        departmentId: header.departmentId || null,
        designationId: header.designationId || null,
        jobRole: header.jobRole || null,
        status: header.status,
        kras: lines.map((k) => ({
          kraId: k.kraId,
          weightage: Number(k.weightage),
          kpis: k.kpis.map((p) => ({ kpiId: p.kpiId, target: Number(p.target), weightage: Number(p.weightage) })),
        })),
      };
      const res = await fetch(editingId ? `/api/masters/goal-templates/${editingId}` : '/api/masters/goal-templates', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error([body.error, ...(body.details ?? [])].filter(Boolean).join(' · '));
      setNotice(editingId ? 'Template updated.' : `Template ${body.code} created.`);
      setMode('list');
      await fetchTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const clone = async (t: TemplateRow) => {
    const res = await fetch(`/api/masters/goal-templates/${t.id}/clone`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error ?? 'Clone failed');
      return;
    }
    setNotice(`Cloned as ${body.code} (Draft).`);
    await fetchTemplates();
    await open(body, 'edit');
  };

  const scopeLabel = (t: TemplateRow) => {
    const parts = [
      departments.find((d) => d.id === t.departmentId)?.name,
      designations.find((d) => d.id === t.designationId)?.name,
      t.jobRole,
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Any';
  };

  const columns: Column<TemplateRow>[] = useMemo(() => [
    { key: 'code', label: 'Template Code', render: (r) => <span className="font-medium tabular-nums">{r.code}</span> },
    { key: 'name', label: 'Name' },
    { key: 'scope', label: 'Department / Designation', render: (r) => scopeLabel(r) },
    { key: 'kraCount', label: 'KRA count', render: (r) => r._count?.kras ?? r.kras.length },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status]} dot>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</StatusBadge>,
    },
  ], [departments, designations]);

  const building = mode !== 'list';
  const readOnly = mode === 'view';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="Goal Templates"
        description="Reusable KRA + KPI bundles. Type a code or leave it blank for the next in sequence (GT-0001). Clone a template to revise one that is already assigned."
        actions={
          building
            ? <Button variant="ghost" onClick={() => setMode('list')}>Back to list</Button>
            : <Button variant="primary" onClick={startNew} disabled={kras.length === 0}>Add Template</Button>
        }
      />

      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {kras.length === 0 && !loading && (
        <Alert tone="warning">Define active KRAs and KPIs before building a template.</Alert>
      )}

      {!building && <StatusFilterTabs tabs={tabs} />}

      {building ? (
        <SectionCard title={mode === 'create' ? 'New template' : mode === 'view' ? `View ${header.name}` : `Edit ${header.name}`}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mode === 'create' && (
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Template Code</label>
                <input className="form-control" value={newCode} maxLength={30} placeholder={AUTO_CODE_PLACEHOLDER}
                  onChange={(e) => setNewCode(e.target.value)} />
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{`e.g. GT-0001. ${AUTO_CODE_HELP}`}</p>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Name *</label>
              <input className="form-control" value={header.name} disabled={readOnly}
                onChange={(e) => setHeader({ ...header, name: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Status</label>
              <SearchableSelect
                value={header.status}
                options={[
                  { value: 'DRAFT', label: 'Draft' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'INACTIVE', label: 'Inactive' },
                ]}
                disabled={readOnly}
                onChange={(v) => { if (v !== '') setHeader({ ...header, status: v as Header['status'] }); }}
                placeholder="Status"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Department (optional default)</label>
              <SearchableSelect
                value={header.departmentId}
                options={departments.map((d) => ({ value: d.id, label: d.name }))}
                disabled={readOnly}
                onChange={(v) => setHeader({ ...header, departmentId: String(v) })}
                placeholder="Any department"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Designation (optional default)</label>
              <SearchableSelect
                value={header.designationId}
                options={designations.map((d) => ({ value: d.id, label: d.name }))}
                disabled={readOnly}
                onChange={(v) => setHeader({ ...header, designationId: String(v) })}
                placeholder="Any designation"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Job role (optional)</label>
              <input className="form-control" value={header.jobRole} disabled={readOnly} maxLength={100}
                onChange={(e) => setHeader({ ...header, jobRole: e.target.value })} />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Description</label>
              <textarea rows={2} className="form-control" value={header.description} disabled={readOnly}
                onChange={(e) => setHeader({ ...header, description: e.target.value })} />
            </div>
          </div>
          <div className="mt-4">
            <WeightageBuilder mode="template" masterKras={kras} masterKpis={kpis} value={lines} onChange={setLines} readOnly={readOnly} />
          </div>

          {!readOnly && (
            <div className="mt-4 flex gap-2">
              <Button variant="primary" onClick={save} disabled={saving || !header.name.trim()}>
                {saving ? 'Saving…' : editingId ? 'Update template' : 'Create template'}
              </Button>
              <Button variant="ghost" onClick={() => setMode('list')}>Cancel</Button>
            </div>
          )}
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <DataTable
          variant="card"
          columns={columns}
          data={templates}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search code or name"
          onSearchChange={setSearch}
          emptyMessage={tabs.value ? `No ${tabs.value} templates` : 'No templates yet. Add one to reuse a KRA/KPI set across employees.'}
          filters={
            <>
              <div className="w-44">
                <SearchableSelect
                  value={filterDept}
                  options={departments.map((d) => ({ value: d.id, label: d.name }))}
                  onChange={(v) => setFilterDept(String(v))}
                  placeholder="All departments"
                />
              </div>
              <div className="w-44">
                <SearchableSelect
                  value={filterDesig}
                  options={designations.map((d) => ({ value: d.id, label: d.name }))}
                  onChange={(v) => setFilterDesig(String(v))}
                  placeholder="All designations"
                />
              </div>
              {(search !== '' || filterDept !== '' || filterDesig !== '') && (
                <ResetFiltersButton count={[(search !== ''), (filterDept !== ''), (filterDesig !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setFilterDept(''); setFilterDesig(''); }} />
              )}
            </>
          }
          renderRowActions={(row) => (
            <div className="flex flex-wrap gap-1">
              <RowAction label="View" onClick={() => void open(row, 'view')}>
                <Eye className="h-3.5 w-3.5" />
              </RowAction>
              <RowAction label="Edit" onClick={() => void open(row, 'edit')}>
                <Pencil className="h-3.5 w-3.5" />
              </RowAction>
              <Button variant="ghost" size="xs" onClick={() => void clone(row)}>Clone</Button>
              {row.status !== 'INACTIVE' && (
                <Button variant="ghost" size="xs" onClick={() => setDeactivateId(row.id)}>Deactivate</Button>
              )}
            </div>
          )}
        />
      )}

      <ConfirmDialog
        isOpen={deactivateId != null}
        title="Deactivate template"
        message="Assigned goal sets keep their own snapshot. The template will no longer appear in the assignment picker."
        onConfirm={async () => {
          if (deactivateId != null) {
            const res = await fetch(`/api/masters/goal-templates/${deactivateId}/status`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'INACTIVE' }),
            });
            if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Deactivate failed');
            else await fetchTemplates();
          }
          setDeactivateId(null);
        }}
        onClose={() => setDeactivateId(null)}
      />
    </div>
  );
}
