/**
 * "Assign employees" — pick several people, then set their cost centre and /
 * or project shares from one date. Saves through
 * /api/masters/cost-structure/assign in small batches; anyone who could not be
 * saved stays listed with the reason, everyone else is done.
 *
 * Mount it only while open: every opening starts from a clean form.
 */

'use client';

import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Checkbox, DateInput, EmptyState, OverlayModal, SearchableSelect, useToast } from '@/components/ui';
import { activePercent, type CostStructure, type StructureEmployee } from './types';

const BATCH = 20;

interface ProjectLine {
  projectId: number | '';
  percent: string;
}

interface Props {
  data: CostStructure;
  /** What the button was pressed on — pre-selects it. */
  preset?: { costCentreId?: number; projectId?: number };
  onClose: () => void;
  /** Fired after any employee was saved. */
  onSaved: () => void;
}

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Percent this employee already has on projects that overlap the chosen dates. */
const usedIn = (e: StructureEmployee, from: string, to: string) =>
  e.projects.filter((p) => (!to || p.from <= to) && (p.to === null || p.to >= from)).reduce((s, p) => s + p.percent, 0);

export default function AssignEmployeesModal({ data, preset, onClose, onSaved }: Props) {
  const toast = useToast();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [only, setOnly] = useState<'all' | 'noCc' | 'below100'>(preset?.costCentreId ? 'noCc' : 'all');
  const [costCentreId, setCostCentreId] = useState<number | ''>(preset?.costCentreId ?? '');
  const [lines, setLines] = useState<ProjectLine[]>(preset?.projectId ? [{ projectId: preset.projectId, percent: '100' }] : []);
  const [from, setFrom] = useState(isoToday);
  const [to, setTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(0);
  const [queued, setQueued] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ employeeId: number; message: string }[]>([]);

  const canCc = data.can.assignCostCentre;
  const byId = useMemo(() => new Map(data.employees.map((e) => [e.id, e])), [data.employees]);
  const ccName = useMemo(() => new Map(data.costCentres.map((c) => [c.id, c.name])), [data.costCentres]);
  const departments = useMemo(
    () => [...new Set(data.employees.map((e) => e.department).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b)),
    [data.employees]
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.employees.filter(
      (e) =>
        (!q || e.name.toLowerCase().includes(q) || e.empId.toLowerCase().includes(q)) &&
        (!department || e.department === department) &&
        (only !== 'noCc' || e.costCentreId === null) &&
        (only !== 'below100' || activePercent(e) < 99.995)
    );
  }, [data.employees, search, department, only]);

  const shownPicked = shown.filter((e) => picked.has(e.id)).length;
  const toggle = (id: number) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleShown = (on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      for (const e of shown) {
        if (on) next.add(e.id);
        else next.delete(e.id);
      }
      return next;
    });

  const filledLines = lines.filter((l) => l.projectId !== '');
  const linesTotal = filledLines.reduce((s, l) => s + (parseFloat(l.percent) || 0), 0);
  const overloaded = useMemo(
    () => (linesTotal > 0 ? [...picked].filter((id) => { const e = byId.get(id); return !!e && usedIn(e, from, to) + linesTotal > 100.005; }) : []),
    [picked, byId, from, to, linesTotal]
  );

  const save = async () => {
    setError(null);
    if (picked.size === 0) return setError('Select at least one employee.');
    if (costCentreId === '' && filledLines.length === 0) return setError('Choose a cost centre or add a project.');
    if (!from) return setError('Choose the date it starts from.');
    if (filledLines.some((l) => !(parseFloat(l.percent) > 0))) return setError('Enter a % for every project.');
    if (new Set(filledLines.map((l) => l.projectId)).size !== filledLines.length) return setError('The same project is listed twice.');
    if (linesTotal > 100.005) return setError('Projects cannot total more than 100%.');
    if (to && to < from) return setError('The project end date must be on or after the start date.');

    const ids = [...picked];
    const notSaved: { employeeId: number; message: string }[] = [];
    let saved = 0;
    setSaving(true);
    setFailed([]);
    setDone(0);
    setQueued(ids.length);
    for (let i = 0; i < ids.length; i += BATCH) {
      const chunk = ids.slice(i, i + BATCH);
      try {
        const res = await fetch('/api/masters/cost-structure/assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeIds: chunk,
            effectiveFrom: from,
            effectiveTo: to || null,
            costCentreId: costCentreId === '' ? null : costCentreId,
            projects: filledLines.map((l) => ({ projectId: Number(l.projectId), contributionPercent: parseFloat(l.percent) })),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string; results?: { employeeId: number; ok: boolean; message: string | null }[] };
        if (!res.ok || !json.results) throw new Error(json.error ?? 'Could not save');
        for (const r of json.results) {
          if (r.ok) saved += 1;
          else notSaved.push({ employeeId: r.employeeId, message: r.message ?? 'Could not save' });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save';
        for (const employeeId of chunk) notSaved.push({ employeeId, message });
      }
      setDone(Math.min(ids.length, i + BATCH));
    }
    setSaving(false);
    if (saved > 0) {
      toast.success(`${saved} employee${saved === 1 ? '' : 's'} assigned.`);
      onSaved();
    }
    if (notSaved.length === 0) {
      onClose();
      return;
    }
    // Keep only the ones still to do, so fixing the form and saving again never repeats a saved person.
    setFailed(notSaved);
    setPicked(new Set(notSaved.map((f) => f.employeeId)));
  };

  const label = 'mb-1 block text-xs font-semibold';
  const labelStyle = { color: 'var(--text-secondary)' };

  return (
    <OverlayModal
      open
      size="5xl"
      title="Assign employees"
      subtitle="Select employees, then set their cost centre, their projects, or both."
      onClose={saving ? () => {} : onClose}
      footer={
        <>
          <span className="mr-auto text-sm" style={{ color: 'var(--text-muted)' }}>
            {saving ? `Saving ${done} of ${queued}…` : `${picked.size} selected`}
          </span>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={saving}>Assign</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {failed.length > 0 && (
          <Alert tone="warning">
            <p className="font-medium">{failed.length} not saved. They are still selected below.</p>
            <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5">
              {failed.map((f) => (
                <li key={f.employeeId}>{byId.get(f.employeeId)?.name ?? `Employee ${f.employeeId}`}: {f.message}</li>
              ))}
            </ul>
          </Alert>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section aria-label="Employees" className="min-w-0 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input className="form-control" placeholder="Search name or ID" aria-label="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} />
              <SearchableSelect
                value={department}
                options={departments.map((d) => ({ label: d, value: d }))}
                onChange={(v) => setDepartment(String(v))}
                placeholder="All Departments"
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Checkbox label="No cost centre" checked={only === 'noCc'} onChange={(on) => setOnly(on ? 'noCc' : 'all')} />
              <Checkbox label="Project below 100%" checked={only === 'below100'} onChange={(on) => setOnly(on ? 'below100' : 'all')} />
            </div>
            <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
              <div className="border-b px-3 py-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <Checkbox
                  label={`Select all ${shown.length}`}
                  checked={shown.length > 0 && shownPicked === shown.length}
                  indeterminate={shownPicked > 0 && shownPicked < shown.length}
                  disabled={shown.length === 0}
                  onChange={toggleShown}
                />
              </div>
              <div className="max-h-[min(44vh,360px)] overflow-y-auto">
                {shown.length === 0 && <EmptyState compact title="No employees match" description="Clear the search or the filters." />}
                {shown.map((e) => {
                  const pct = activePercent(e);
                  return (
                    <label
                      key={e.id}
                      className="flex cursor-pointer items-center gap-3 border-b px-3 py-2 last:border-b-0 hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-main)' }}
                    >
                      <input type="checkbox" className="h-4 w-4 shrink-0" style={{ accentColor: 'var(--primary)' }} checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{e.name}</span>
                        <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{[e.empId, e.department].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <span className="block max-w-32 truncate">{e.costCentreId ? ccName.get(e.costCentreId) ?? '—' : 'No cost centre'}</span>
                        <span className="block tabular-nums" style={{ color: 'var(--text-muted)' }}>{pct > 0 ? `${Math.round(pct * 100) / 100}% on projects` : 'No project'}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          <section aria-label="Assignment" className="min-w-0 space-y-4">
            <div>
              <span className={label} style={labelStyle}>Cost centre</span>
              <SearchableSelect
                value={costCentreId}
                options={data.costCentres.filter((c) => c.isActive).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))}
                onChange={(v) => setCostCentreId(v === '' ? '' : Number(v))}
                placeholder="Keep as it is"
                disabled={!canCc}
              />
              {!canCc && <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Your role needs employee edit permission to change a cost centre.</p>}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold" style={labelStyle}>Projects to add</span>
                {filledLines.length > 0 && (
                  <span className="text-xs tabular-nums" style={{ color: linesTotal > 100.005 ? 'var(--color-danger-text)' : 'var(--text-muted)' }}>Total {Math.round(linesTotal * 100) / 100}%</span>
                )}
              </div>
              <div className="space-y-2">
                {lines.map((l, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <SearchableSelect
                        value={l.projectId}
                        options={data.projects.filter((p) => p.isActive).map((p) => ({ label: `${p.name} (${p.code})`, value: p.id }))}
                        onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, projectId: v === '' ? '' : Number(v) } : x)))}
                        placeholder="Select project"
                      />
                    </div>
                    <input
                      type="number" min={0.01} max={100} step="0.01" placeholder="%" aria-label="Contribution %"
                      className="form-control !w-24 tabular-nums"
                      value={l.percent}
                      onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))}
                    />
                    <button
                      type="button" aria-label="Remove project" title="Remove project"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
              <Button
                className="mt-2" size="sm" leftIcon={<Plus size={14} />}
                onClick={() => setLines((ls) => [...ls, { projectId: '', percent: String(Math.max(0, 100 - linesTotal) || '') }])}
              >
                Add project
              </Button>
              {overloaded.length > 0 && (
                <p className="mt-2 text-xs" style={{ color: 'var(--color-warning-text)' }}>
                  {overloaded.length} selected employee{overloaded.length === 1 ? ' does' : 's do'} not have {Math.round(linesTotal * 100) / 100}% free on these dates and will not be saved.
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className={label} style={labelStyle}>Starts from</span>
                <DateInput value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Starts from" />
              </div>
              {filledLines.length > 0 && (
                <div>
                  <span className={label} style={labelStyle}>Project ends on</span>
                  <DateInput value={to} onChange={(e) => setTo(e.target.value)} placeholder="No end date" aria-label="Project ends on" />
                </div>
              )}
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              A cost centre change is added to each employee&apos;s job history. Existing project assignments stay; change or end those from the project&apos;s Manage assignments.
            </p>
          </section>
        </div>
      </div>
    </OverlayModal>
  );
}
