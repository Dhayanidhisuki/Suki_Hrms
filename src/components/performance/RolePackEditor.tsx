'use client';

/**
 * Editor for a company KPI-library role pack: role, industry, template code,
 * then KRAs (code, name, category, weight) each with its KPIs (code, name, unit,
 * direction, target, weight, frequency, monthly roll-up, data source). Live
 * totals show when weights do not add up to 100. The server validates again.
 */

import { Plus, Trash2 } from 'lucide-react';
import { Button, SectionCard, StatusBadge } from '@/components/ui';

export interface EditorKpi {
  code: string; name: string; measurementType: string; unit: string; target: number | string;
  weightage: number | string; frequency: string; aggregation: string; dataSource?: string;
}
export interface EditorKra { code: string; name: string; category: string; weightage: number | string; kpis: EditorKpi[] }
export interface EditorPack { id?: number; industry: string; role: string; description: string; templateCode: string; kras: EditorKra[] }

const DIRECTIONS = [
  { value: 'HIGHER_IS_BETTER', label: 'Higher is better' },
  { value: 'LOWER_IS_BETTER', label: 'Lower is better' },
  { value: 'RATING_1_5', label: 'Rating 1-5' },
];
const FREQUENCIES = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];
const ROLLUPS = [
  { value: 'AVERAGE', label: 'Average of months' },
  { value: 'SUM', label: 'Total of months' },
  { value: 'LATEST', label: 'Latest month' },
];

export const emptyKpi = (): EditorKpi => ({ code: '', name: '', measurementType: 'HIGHER_IS_BETTER', unit: '%', target: 100, weightage: 100, frequency: 'MONTHLY', aggregation: 'AVERAGE', dataSource: '' });
export const emptyKra = (): EditorKra => ({ code: '', name: '', category: '', weightage: 100, kpis: [emptyKpi()] });
export const emptyPack = (): EditorPack => ({ industry: 'MANUFACTURING', role: '', description: '', templateCode: '', kras: [emptyKra()] });

const n = (v: number | string) => Number(v) || 0;

export default function RolePackEditor({ pack, onChange, onSave, onCancel, busy }: {
  pack: EditorPack;
  onChange: (p: EditorPack) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const kraTotal = pack.kras.reduce((s, k) => s + n(k.weightage), 0);
  const setKra = (i: number, patch: Partial<EditorKra>) => onChange({ ...pack, kras: pack.kras.map((k, j) => (j === i ? { ...k, ...patch } : k)) });
  const setKpi = (i: number, pi: number, patch: Partial<EditorKpi>) =>
    setKra(i, { kpis: pack.kras[i].kpis.map((p, j) => (j === pi ? { ...p, ...patch } : p)) });
  const autoCode = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

  return (
    <SectionCard
      title={pack.id ? `Edit role pack — ${pack.role || 'untitled'}` : 'New role pack'}
      description="Your own role for the KPI library. KRA weights must total 100, and the KPI weights inside each KRA must total 100."
      actions={<Button variant="ghost" onClick={onCancel}>Cancel</Button>}
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block text-xs sm:col-span-2">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Role name *</span>
          <input className="form-control" placeholder="e.g. Welding Operator" value={pack.role}
            onChange={(e) => onChange({ ...pack, role: e.target.value, templateCode: pack.templateCode || '' })} />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Industry *</span>
          <select className="form-control" value={pack.industry} onChange={(e) => onChange({ ...pack, industry: e.target.value })}>
            <option value="MANUFACTURING">Manufacturing</option>
            <option value="IT">IT / Software</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="block text-xs">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Template code *</span>
          <input className="form-control" placeholder={pack.role ? `GT-${autoCode(pack.role)}`.slice(0, 30) : 'e.g. GT-WELD'} value={pack.templateCode}
            onChange={(e) => onChange({ ...pack, templateCode: e.target.value.toUpperCase() })}
            onFocus={() => { if (!pack.templateCode && pack.role) onChange({ ...pack, templateCode: `GT-${autoCode(pack.role)}`.slice(0, 30) }); }} />
        </label>
        <label className="block text-xs sm:col-span-4">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Description</span>
          <input className="form-control" placeholder="Who this role is and what it is measured on" value={pack.description}
            onChange={(e) => onChange({ ...pack, description: e.target.value })} />
        </label>
      </div>

      <div className="mt-4 space-y-3">
        {pack.kras.map((k, i) => {
          const kpiTotal = k.kpis.reduce((s, p) => s + n(p.weightage), 0);
          return (
            <div key={i} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
              <div className="grid gap-2 border-b p-2.5 sm:grid-cols-12 sm:items-end" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <div className="text-xs font-semibold sm:col-span-1" style={{ color: 'var(--text-muted)' }}>KRA {i + 1}</div>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Code</span>
                  <input className="form-control" placeholder="e.g. WLD-QUAL" value={k.code} onChange={(e) => setKra(i, { code: e.target.value.toUpperCase() })} />
                </label>
                <label className="block text-xs sm:col-span-4">
                  <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>KRA name</span>
                  <input className="form-control" placeholder="e.g. Weld Quality" value={k.name} onChange={(e) => setKra(i, { name: e.target.value })} />
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Category</span>
                  <input className="form-control" placeholder="Quality" value={k.category} onChange={(e) => setKra(i, { category: e.target.value })} />
                </label>
                <label className="block text-xs sm:col-span-2">
                  <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Weight %</span>
                  <input type="number" min={1} max={100} className="form-control" value={k.weightage} onChange={(e) => setKra(i, { weightage: e.target.value })} />
                </label>
                <div className="flex justify-end sm:col-span-1">
                  <Button size="xs" variant="ghost" aria-label="Remove KRA" onClick={() => onChange({ ...pack, kras: pack.kras.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto p-2.5">
                <table className="w-full min-w-[56rem] text-xs">
                  <thead>
                    <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                      <th className="px-1 py-1 font-medium">KPI code</th>
                      <th className="px-1 py-1 font-medium">KPI name</th>
                      <th className="px-1 py-1 font-medium">Direction</th>
                      <th className="px-1 py-1 font-medium">Unit</th>
                      <th className="px-1 py-1 font-medium">Target</th>
                      <th className="px-1 py-1 font-medium">Weight %</th>
                      <th className="px-1 py-1 font-medium">Frequency</th>
                      <th className="px-1 py-1 font-medium">Monthly roll-up</th>
                      <th className="px-1 py-1 font-medium">Data source</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {k.kpis.map((p, pi) => (
                      <tr key={pi}>
                        <td className="px-1 py-1"><input className="form-control w-28" placeholder="WLD-DEF" value={p.code} onChange={(e) => setKpi(i, pi, { code: e.target.value.toUpperCase() })} /></td>
                        <td className="px-1 py-1"><input className="form-control w-44" placeholder="Weld defect rate" value={p.name} onChange={(e) => setKpi(i, pi, { name: e.target.value })} /></td>
                        <td className="px-1 py-1">
                          <select className="form-control w-36" value={p.measurementType} onChange={(e) => setKpi(i, pi, { measurementType: e.target.value, ...(e.target.value === 'RATING_1_5' ? { unit: 'Rating', target: 4 } : {}) })}>
                            {DIRECTIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-1"><input className="form-control w-20" value={p.unit} disabled={p.measurementType === 'RATING_1_5'} onChange={(e) => setKpi(i, pi, { unit: e.target.value })} /></td>
                        <td className="px-1 py-1"><input type="number" step="any" className="form-control w-20" value={p.target} onChange={(e) => setKpi(i, pi, { target: e.target.value })} /></td>
                        <td className="px-1 py-1"><input type="number" min={1} max={100} className="form-control w-16" value={p.weightage} onChange={(e) => setKpi(i, pi, { weightage: e.target.value })} /></td>
                        <td className="px-1 py-1">
                          <select className="form-control w-28" value={p.frequency} onChange={(e) => setKpi(i, pi, { frequency: e.target.value })}>
                            {FREQUENCIES.map((f) => <option key={f} value={f}>{f.charAt(0) + f.slice(1).toLowerCase().replace('_', '-')}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-1">
                          <select className="form-control w-36" value={p.aggregation} onChange={(e) => setKpi(i, pi, { aggregation: e.target.value })}>
                            {ROLLUPS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-1"><input className="form-control w-32" placeholder="e.g. QC register" value={p.dataSource ?? ''} onChange={(e) => setKpi(i, pi, { dataSource: e.target.value })} /></td>
                        <td className="px-1 py-1">
                          <Button size="xs" variant="ghost" aria-label="Remove KPI" onClick={() => setKra(i, { kpis: k.kpis.filter((_, j) => j !== pi) })}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-2 flex items-center justify-between">
                  <Button size="xs" variant="secondary" onClick={() => setKra(i, { kpis: [...k.kpis, { ...emptyKpi(), weightage: 0 }] })}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> Add KPI
                  </Button>
                  <StatusBadge tone={Math.abs(kpiTotal - 100) < 0.01 ? 'success' : 'danger'}>KPI weights {kpiTotal} / 100</StatusBadge>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => onChange({ ...pack, kras: [...pack.kras, { ...emptyKra(), weightage: 0 }] })}>
          <Plus className="mr-1 h-4 w-4" /> Add KRA
        </Button>
        <StatusBadge tone={Math.abs(kraTotal - 100) < 0.01 ? 'success' : 'danger'}>KRA weights {kraTotal} / 100</StatusBadge>
        <Button variant="primary" className="ml-auto" disabled={busy} onClick={onSave}>{busy ? 'Saving…' : 'Save to library'}</Button>
      </div>
    </SectionCard>
  );
}
