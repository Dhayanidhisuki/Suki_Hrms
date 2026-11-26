/**
 * Industry Setup — Performance for manufacturing and IT customers.
 *
 *  1. Cycle setup: pick the industry preset for a cycle, which fills the score
 *     blend (KPI % : competency %) and the competency / behaviour list rated at
 *     assessment, and optionally the approval chain. Everything stays editable.
 *  2. KPI library: import ready role packs (CNC operator, quality inspector …
 *     developer, QA, support …) as KRAs, KPIs and Active goal templates.
 *
 * Research behind the presets: docs/PERFORMANCE_INDUSTRY_ENHANCEMENT_2026-11-16.md.
 */

'use client';

import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Factory, Laptop, Plus, Trash2, Wrench } from 'lucide-react';
import RolePackEditor, { emptyPack, type EditorPack } from '@/components/performance/RolePackEditor';
import {
  Alert, Button, Checkbox, PageHeader, RowIconButton, SearchableSelect, SectionCard, Spinner, StatusBadge, useConfirm,
} from '@/components/ui';

type Industry = 'MANUFACTURING' | 'IT';
interface Competency { code: string; name: string; description?: string | null; weightage: number }
interface Preset {
  industry: Industry; label: string; summary: string; chainType: string; selfAssessmentDeadlineDays: number;
  kpiWeightPct: number; competencyWeightPct: number; competencies: Competency[]; distributionGuideline: Record<string, number> | null;
}
interface PackKpi { code: string; name: string; unit: string; target: number; measurementType: string; weightage: number; aggregation: string; frequency?: string; dataSource?: string }
interface PackKra { code: string; name: string; category?: string; weightage: number; kpis: PackKpi[] }
interface Pack {
  key: string; industry: string; role: string; description: string; templateCode: string; kras: PackKra[];
  imported: { id: number; code: string; status: string } | null;
  /** A pack this company added (editable), as opposed to a built-in one. */
  custom?: boolean;
  id?: number;
}
const INDUSTRY_NAME: Record<string, string> = { MANUFACTURING: 'Manufacturing', IT: 'IT / Software', OTHER: 'Other' };
interface Cycle { id: number; code: string; name: string; status: string }
interface CycleSetup {
  id: number; status: string; chainType: string; selfAssessmentDeadlineDays: number; industryPreset: Industry | null;
  kpiWeightPct: string | number; competencyWeightPct: string | number;
  competencies: Array<{ code: string; name: string; description: string | null; weightage: string | number }>;
}

const CHAIN_LABEL: Record<string, string> = {
  SELF_MANAGER: 'Self → Manager',
  SELF_MANAGER_HR: 'Self → Manager → HR',
  SELF_MANAGER_REVIEWER_HR: 'Self → Manager → Reviewer → HR',
};
const DIRECTION: Record<string, string> = { HIGHER_IS_BETTER: '↑', LOWER_IS_BETTER: '↓', RATING_1_5: '1-5' };
const INDUSTRY_ICON = { MANUFACTURING: Factory, IT: Laptop } as const;

export default function PerformanceLibraryPage() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [cycleId, setCycleId] = useState('');
  const [setup, setSetup] = useState<CycleSetup | null>(null);
  const [industry, setIndustry] = useState<Industry | ''>('');
  const [kpiW, setKpiW] = useState('100');
  const [compW, setCompW] = useState('0');
  const [comps, setComps] = useState<Competency[]>([]);
  const [applyChain, setApplyChain] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editingPack, setEditingPack] = useState<EditorPack | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm } = useConfirm();

  const loadLibrary = useCallback(async () => {
    const res = await fetch('/api/performance/industry-library');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Failed to load the library');
    setPresets(body.presets ?? []);
    setPacks(body.packs ?? []);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [, c] = await Promise.all([loadLibrary(), fetch('/api/masters/performance-cycles')]);
        if (c.ok) {
          const list: Cycle[] = (await c.json()).data ?? [];
          setCycles(list);
          const active = list.find((x) => x.status === 'ACTIVE') ?? list[0];
          if (active) setCycleId(String(active.id));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadLibrary]);

  // Load the chosen cycle's current setup into the editor.
  useEffect(() => {
    if (!cycleId) return;
    void (async () => {
      const res = await fetch(`/api/performance/cycles/${cycleId}/setup`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error ?? 'Failed to load cycle setup'); return; }
      setSetup(body);
      setIndustry(body.industryPreset ?? '');
      setKpiW(String(Number(body.kpiWeightPct)));
      setCompW(String(Number(body.competencyWeightPct)));
      setComps((body.competencies ?? []).map((c: CycleSetup['competencies'][number]) => ({ ...c, weightage: Number(c.weightage) })));
    })();
  }, [cycleId]);

  const loadPreset = (ind: Industry) => {
    const p = presets.find((x) => x.industry === ind);
    if (!p) return;
    setIndustry(ind);
    setKpiW(String(p.kpiWeightPct));
    setCompW(String(p.competencyWeightPct));
    setComps(p.competencies.map((c) => ({ ...c })));
    setNotice(`${p.label} defaults loaded — review and click Save cycle setup.`);
  };

  const compTotal = useMemo(() => comps.reduce((s, c) => s + (Number(c.weightage) || 0), 0), [comps]);
  const blendTotal = (Number(kpiW) || 0) + (Number(compW) || 0);
  const readOnly = setup?.status === 'CLOSED';

  const saveSetup = async () => {
    if (!cycleId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/performance/cycles/${cycleId}/setup`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          industryPreset: industry || null,
          kpiWeightPct: Number(kpiW),
          competencyWeightPct: Number(compW),
          competencies: comps,
          applyChain: applyChain && !!industry,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Save failed');
      setSetup((s) => (s ? { ...s, ...body } : s));
      setNotice(`Cycle setup saved. Approval chain: ${CHAIN_LABEL[body.chainType] ?? body.chainType}, self-assessment ${body.selfAssessmentDeadlineDays} days. It applies to assessments started from now on.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const importPacks = async () => {
    if (selected.length === 0) return;
    const ok = await confirm({
      title: 'Import role packs',
      message: `Create the KRAs, KPIs and an Active goal template for ${selected.length} role${selected.length === 1 ? '' : 's'}? Anything whose code already exists is kept as it is.`,
      confirmLabel: 'Import',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/performance/industry-library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packKeys: selected }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Import failed');
      setNotice(
        `Imported ${body.packs} role pack(s): ${body.krasCreated} KRAs, ${body.kpisCreated} KPIs and ${body.templatesCreated} goal templates created.` +
        (body.skipped?.length ? ` Skipped: ${body.skipped.join('; ')}.` : '') +
        ' The templates are Active — assign them from Performance → Goal Assignment.',
      );
      setSelected([]);
      await loadLibrary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  // ── Company role packs (editable library entries) ───────────────────────────
  const toEditor = (p: Pack, copy: boolean): EditorPack => {
    const c = (code: string) => (copy ? `C-${code}`.slice(0, 30) : code);
    return {
      id: copy ? undefined : p.id,
      industry: p.industry,
      role: copy ? `${p.role} (copy)`.slice(0, 150) : p.role,
      description: p.description ?? '',
      templateCode: c(p.templateCode),
      kras: p.kras.map((k) => ({
        code: c(k.code), name: k.name, category: k.category ?? '', weightage: k.weightage,
        kpis: k.kpis.map((x) => ({
          code: c(x.code), name: x.name, measurementType: x.measurementType, unit: x.unit, target: x.target,
          weightage: x.weightage, frequency: x.frequency ?? 'MONTHLY', aggregation: x.aggregation, dataSource: x.dataSource ?? '',
        })),
      })),
    };
  };

  const savePack = async () => {
    if (!editingPack) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(editingPack.id ? `/api/performance/kpi-library-packs/${editingPack.id}` : '/api/performance/kpi-library-packs', {
        method: editingPack.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingPack),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Save failed');
      setNotice(`"${editingPack.role}" saved to your KPI library. Tick it under "Your company's packs" and click Import selected to create its KRAs, KPIs and goal template.`);
      setEditingPack(null);
      await loadLibrary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const deletePack = async (p: Pack) => {
    const ok = await confirm({
      title: 'Remove role pack',
      message: `Remove "${p.role}" from your KPI library? KRAs, KPIs and templates already imported from it are not touched.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (!ok || !p.id) return;
    const res = await fetch(`/api/performance/kpi-library-packs/${p.id}`, { method: 'DELETE' });
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Remove failed'); return; }
    setSelected((cur) => cur.filter((k) => k !== p.key));
    setNotice(`"${p.role}" removed from the library.`);
    await loadLibrary();
  };

  const renderPacks = (ind: Industry | 'CUSTOM') => {
    const list = ind === 'CUSTOM' ? packs.filter((p) => p.custom) : packs.filter((p) => p.industry === ind && !p.custom);
    const Icon = ind === 'CUSTOM' ? Wrench : INDUSTRY_ICON[ind];
    const preset = ind === 'CUSTOM' ? null : presets.find((p) => p.industry === ind);
    return (
      <SectionCard
        key={ind}
        title={<span className="inline-flex items-center gap-2"><Icon className="h-4 w-4" /> {ind === 'CUSTOM' ? "Your company's packs" : preset?.label ?? ind}</span>}
        description={ind === 'CUSTOM' ? 'Role packs your company added — edit or remove them any time. Use "+ Add role pack", or Copy a built-in pack and change it.' : preset?.summary}
      >
        {ind === 'CUSTOM' && list.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>None yet. Click <strong>+ Add role pack</strong> above, or <strong>Copy</strong> on any built-in role.</p>
        )}
        <div className="space-y-2">
          {list.map((p) => {
            const isOpen = expanded === p.key;
            return (
              <div key={p.key} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <div className="flex flex-wrap items-center gap-3 p-2.5">
                  <Checkbox
                    checked={selected.includes(p.key)}
                    disabled={!!p.imported}
                    onChange={(c) => setSelected((cur) => (c ? [...cur, p.key] : cur.filter((k) => k !== p.key)))}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{p.role}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {p.kras.length} KRAs · {p.kras.reduce((s, k) => s + k.kpis.length, 0)} KPIs · template {p.templateCode}
                    </div>
                  </div>
                  {p.custom && <StatusBadge tone="accent">{INDUSTRY_NAME[p.industry] ?? p.industry}</StatusBadge>}
                  {p.imported
                    ? <StatusBadge tone="success" dot>Imported</StatusBadge>
                    : <StatusBadge tone="neutral">Not imported</StatusBadge>}
                  <Button variant="ghost" size="sm" onClick={() => setExpanded(isOpen ? null : p.key)}>{isOpen ? 'Hide' : 'Preview'}</Button>
                  {p.custom ? (
                    <>
                      <RowIconButton kind="edit" label="Edit pack" onClick={() => setEditingPack(toEditor(p, false))} />
                      <RowIconButton kind="delete" label="Remove pack" onClick={() => void deletePack(p)} />
                    </>
                  ) : (
                    <Button variant="ghost" size="sm" title="Make an editable copy in your company's packs" onClick={() => setEditingPack(toEditor(p, true))}>Copy</Button>
                  )}
                </div>
                {isOpen && (
                  <div className="border-t p-2.5 text-xs" style={{ borderColor: 'var(--border-main)' }}>
                    <p className="mb-2" style={{ color: 'var(--text-muted)' }}>{p.description}</p>
                    {p.kras.map((kra) => (
                      <div key={kra.code} className="mb-2">
                        <div className="font-medium">{kra.name} <span style={{ color: 'var(--text-muted)' }}>({kra.weightage}%)</span></div>
                        <ul className="mt-0.5 space-y-0.5 pl-3">
                          {kra.kpis.map((k) => (
                            <li key={k.code} className="flex justify-between gap-2">
                              <span>{DIRECTION[k.measurementType] ?? ''} {k.name}</span>
                              <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                target {k.target} {k.unit} · {k.weightage}% · {k.aggregation.toLowerCase()}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>
    );
  };

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Performance" />
      <PageHeader
        eyebrow="Performance Masters"
        title="Industry Setup"
        description="Ready KPI libraries and cycle presets for Manufacturing and IT. Import what fits, then edit targets in the KPI Master."
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <>
          <SectionCard
            title="1. Cycle setup"
            description="Score blend and the competencies / behaviours rated alongside KPIs. Applies to assessments started after you save."
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs">
                <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Cycle</span>
                <SearchableSelect
                  value={cycleId}
                  options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.name} (${c.status})` }))}
                  onChange={(v) => setCycleId(String(v))}
                  placeholder="Choose a cycle…"
                />
              </label>
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Load industry defaults</span>
                <div className="flex flex-wrap gap-2">
                  <Button variant={industry === 'MANUFACTURING' ? 'primary' : 'secondary'} disabled={readOnly} onClick={() => loadPreset('MANUFACTURING')}>
                    <Factory className="mr-1.5 h-4 w-4" /> Manufacturing
                  </Button>
                  <Button variant={industry === 'IT' ? 'primary' : 'secondary'} disabled={readOnly} onClick={() => loadPreset('IT')}>
                    <Laptop className="mr-1.5 h-4 w-4" /> IT / Software
                  </Button>
                </div>
              </div>
            </div>

            {setup && (
              <>
                {readOnly && <div className="mt-3"><Alert tone="warning">This cycle is closed and read-only.</Alert></div>}
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <label className="block text-xs">
                    <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>KPI weight %</span>
                    <input type="number" min={0} max={100} className="form-control" value={kpiW} disabled={readOnly}
                      onChange={(e) => { setKpiW(e.target.value); setCompW(String(100 - (Number(e.target.value) || 0))); }} />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Competency weight %</span>
                    <input type="number" min={0} max={100} className="form-control" value={compW} disabled={readOnly}
                      onChange={(e) => { setCompW(e.target.value); setKpiW(String(100 - (Number(e.target.value) || 0))); }} />
                  </label>
                  <div className="text-xs sm:col-span-2">
                    <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Current approval chain</span>
                    <div className="py-2">{CHAIN_LABEL[setup.chainType] ?? setup.chainType} · self-assessment {setup.selfAssessmentDeadlineDays} days</div>
                  </div>
                </div>
                {blendTotal !== 100 && <div className="mt-2"><Alert tone="warning">KPI and competency weights must add up to 100 (now {blendTotal}).</Alert></div>}

                <div className="mt-4 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                        <th className="px-2.5 py-2 font-medium">Competency / behaviour</th>
                        <th className="px-2.5 py-2 font-medium">What good looks like</th>
                        <th className="w-28 px-2.5 py-2 font-medium">Weight %</th>
                        <th className="w-10 px-2.5 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {comps.length === 0 && (
                        <tr><td colSpan={4} className="px-2.5 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                          No competencies — the score is KPIs only. Load industry defaults or add one.
                        </td></tr>
                      )}
                      {comps.map((c, i) => (
                        <tr key={i} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-2.5 py-1.5">
                            <input className="form-control" value={c.name} disabled={readOnly} placeholder="e.g. Safety & 5S"
                              onChange={(e) => setComps((cur) => cur.map((x, j) => (j === i ? { ...x, name: e.target.value, code: x.code || e.target.value.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 30) } : x)))} />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input className="form-control" value={c.description ?? ''} disabled={readOnly}
                              onChange={(e) => setComps((cur) => cur.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input type="number" min={1} max={100} className="form-control" value={c.weightage} disabled={readOnly}
                              onChange={(e) => setComps((cur) => cur.map((x, j) => (j === i ? { ...x, weightage: Number(e.target.value) } : x)))} />
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            {!readOnly && (
                              <button type="button" aria-label="Remove" className="cursor-pointer p-1" style={{ color: 'var(--color-danger)' }}
                                onClick={() => setComps((cur) => cur.filter((_, j) => j !== i))}>
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {comps.length > 0 && (
                      <tfoot>
                        <tr className="border-t text-xs" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-2.5 py-2" colSpan={2} style={{ color: 'var(--text-muted)' }}>Total (must be 100)</td>
                          <td className="px-2.5 py-2 font-semibold tabular-nums" style={{ color: compTotal === 100 ? 'var(--color-success)' : 'var(--color-danger)' }}>{compTotal}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {!readOnly && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button variant="ghost" onClick={() => setComps((cur) => [...cur, { code: '', name: '', description: '', weightage: 0 }])}>
                      <Plus className="mr-1 h-4 w-4" /> Add competency
                    </Button>
                    {industry && (
                      <label className="flex items-center gap-2 text-xs">
                        <Checkbox checked={applyChain} onChange={(c) => setApplyChain(c)} />
                        Also set the {presets.find((p) => p.industry === industry)?.label} approval chain and self-assessment days
                      </label>
                    )}
                    <Button variant="primary" className="ml-auto" disabled={busy || blendTotal !== 100 || (comps.length > 0 && compTotal !== 100)} onClick={() => void saveSetup()}>
                      {busy ? 'Saving…' : 'Save cycle setup'}
                    </Button>
                  </div>
                )}
              </>
            )}
          </SectionCard>

          {editingPack ? (
            <RolePackEditor
              pack={editingPack}
              onChange={setEditingPack}
              onSave={() => void savePack()}
              onCancel={() => setEditingPack(null)}
              busy={busy}
            />
          ) : (
            <SectionCard
              title="2. KPI library"
              description="Tick the roles you employ and import. Each creates its KRAs and KPIs (with units, direction and starting targets) plus an Active goal template ready to assign. Add your own roles with + Add role pack."
              actions={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setEditingPack(emptyPack())}>
                    <Plus className="mr-1 h-4 w-4" /> Add role pack
                  </Button>
                  <Button variant="primary" disabled={busy || selected.length === 0} onClick={() => void importPacks()}>
                    {busy ? 'Importing…' : `Import selected (${selected.length})`}
                  </Button>
                </div>
              }
            >
              <div className="space-y-4">
                {renderPacks('CUSTOM')}
                <div className="grid gap-4 lg:grid-cols-2">
                  {renderPacks('MANUFACTURING')}
                  {renderPacks('IT')}
                </div>
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
