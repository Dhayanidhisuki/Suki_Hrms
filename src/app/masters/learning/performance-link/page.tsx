'use client';

/**
 * Masters → Learning → Performance Link (Phase 7): which skill level supports each
 * appraisal KPI or competency. When HR finalises an appraisal, a weak result on a
 * linked item (competency 2/5 or lower, KPI under 60% of target) for someone below
 * that level becomes a skill gap — a training need with the best program, and the
 * matching online course assigned when auto-assign is on.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, EmptyState, InfoTip, PageHeader, SearchableSelect, SectionCard, Spinner } from '@/components/ui';

type Source = 'KPI' | 'COMPETENCY';
interface Row { key: number; sourceType: Source; sourceCode: string; skillId: number | ''; levelId: number | '' }
interface Data {
  links: Array<{ sourceType: Source; sourceCode: string; skillId: number; levelId: number }>;
  kpis: Array<{ code: string; name: string; kra: string | null }>;
  competencies: Array<{ code: string; name: string }>;
  skills: Array<{ id: number; name: string }>;
  levels: Array<{ id: number; levelNumber: number; name: string }>;
}

let nextKey = 1;

export default function PerformanceLinkPage() {
  const [data, setData] = useState<Data | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    fetch('/api/learning-performance-links')
      .then(async (res) => { const body = await res.json().catch(() => ({})); if (!res.ok) throw new Error(body.error ?? 'Could not load the links'); return body as Data; })
      .then((body) => { if (!live) return; setData(body); setRows(body.links.map((l) => ({ key: nextKey++, ...l }))); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [version]);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  const kpiOptions = useMemo(() => (data?.kpis ?? []).map((k) => ({ label: `${k.code} — ${k.name}${k.kra ? ` (${k.kra})` : ''}`, value: k.code })), [data]);
  const compOptions = useMemo(() => (data?.competencies ?? []).map((c) => ({ label: `${c.code} — ${c.name}`, value: c.code })), [data]);
  const skillOptions = useMemo(() => (data?.skills ?? []).map((s) => ({ label: s.name, value: s.id })), [data]);
  const levelOptions = useMemo(() => (data?.levels ?? []).map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id })), [data]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    setSaving(true); setError(null); setNotice(null);
    try {
      const res = await fetch('/api/learning-performance-links', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ links: rows.map(({ sourceType, sourceCode, skillId, levelId }) => ({ sourceType, sourceCode, skillId, levelId })) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error ?? 'Could not save'); return; }
      setNotice(`Saved ${rows.length} link${rows.length === 1 ? '' : 's'}.`);
      load();
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Performance Link"
        description="Link an appraisal KPI or competency to the skill level behind it. A weak appraisal result on it then becomes a skill gap with the right training — not just a note."
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      <ol className="grid gap-2 text-sm sm:grid-cols-3">
        {[
          ['Weak result', 'HR finalises an appraisal: a competency rated 2/5 or lower, or a KPI under 60% of target.'],
          ['Skill gap', 'If that item is linked here and the employee is below the level, a training need is raised for the skill with the best program.'],
          ['Training', 'With Auto-assign on, the matching online course is assigned straight away. Unlinked items still raise a plain need for HR.'],
        ].map(([t, d], i) => (
          <li key={t} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] text-white" style={{ backgroundColor: 'var(--primary)' }}>{i + 1}</span>
              {t}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{d}</p>
          </li>
        ))}
      </ol>

      <SectionCard title="Links" description="One row per KPI or competency.">

        {!data ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : (
          <div className="space-y-3">
            {rows.length === 0 ? (
              <EmptyState compact title="No links yet" description="Add a row: pick a KPI or competency, the skill that supports it, and the level the employee should hold." />
            ) : (
              <div className="space-y-2">
                <div className="hidden grid-cols-[9rem_1fr_1fr_11rem_2.5rem] gap-2 px-1 text-xs font-medium md:grid" style={{ color: 'var(--text-muted)' }}>
                  <span>Type</span>
                  <span>KPI / competency</span>
                  <span>Skill<InfoTip text="The skill that, when improved, should lift this result. Example: KPI 'Defect Rate' → skill 'CNC Machine Operation'." /></span>
                  <span>Level needed<InfoTip text="The level the employee should hold for this KPI or competency. Someone already at or above it gets no skill training from this link." /></span>
                  <span />
                </div>
                {rows.map((r) => (
                  <div key={r.key} className="grid gap-2 rounded-lg border p-2 md:grid-cols-[9rem_1fr_1fr_11rem_2.5rem] md:border-0 md:p-0" style={{ borderColor: 'var(--border-main)' }}>
                    <SearchableSelect
                      value={r.sourceType}
                      options={[{ label: 'KPI', value: 'KPI' }, { label: 'Competency', value: 'COMPETENCY' }]}
                      onChange={(v) => update(r.key, { sourceType: (v || 'KPI') as Source, sourceCode: '' })}
                    />
                    <SearchableSelect
                      value={r.sourceCode}
                      options={r.sourceType === 'KPI' ? kpiOptions : compOptions}
                      placeholder={r.sourceType === 'KPI' ? 'Choose the KPI' : 'Choose the competency'}
                      onChange={(v) => update(r.key, { sourceCode: String(v) })}
                    />
                    <SearchableSelect value={r.skillId} options={skillOptions} placeholder="Choose the skill" onChange={(v) => update(r.key, { skillId: v === '' ? '' : Number(v) })} />
                    <SearchableSelect value={r.levelId} options={levelOptions} placeholder="Level" onChange={(v) => update(r.key, { levelId: v === '' ? '' : Number(v) })} />
                    <Button variant="ghost" aria-label="Remove this link" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {data.kpis.length === 0 && data.competencies.length === 0 && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No KPIs or appraisal competencies set up yet — add them in Performance first.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setRows((rs) => [...rs, { key: nextKey++, sourceType: 'KPI', sourceCode: '', skillId: '', levelId: '' }])}>
                <Plus className="h-4 w-4" aria-hidden /> Add link
              </Button>
              <Button variant="primary" loading={saving} onClick={() => void save()}>Save</Button>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
