'use client';

/**
 * Masters → Learning → Performance Link (Phase 7): which skill level supports each
 * appraisal KPI or competency. When HR finalises an appraisal, a weak result on a
 * linked item (competency 2/5 or lower, KPI under 60% of target) for someone below
 * that level becomes a skill gap — a training need with the best program, and the
 * matching online course assigned when auto-assign is on.
 *
 * Shown as a table of links (read-only rows, pencil to edit a row in place); Save
 * still sends the whole list in one PUT, as before.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Award, ChevronRight, ClipboardList, Gauge, GraduationCap, Plus, Save, Target, TrendingDown } from 'lucide-react';
import {
  Alert, Button, CodePill, EmptyState, InfoTip, MasterSearchInput, PageHeader, RowIconButton,
  SearchableSelect, SectionCard, Spinner, StatusBadge, StatusPillTabs,
} from '@/components/ui';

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

const FLOW: Array<{ icon: typeof Gauge; title: string; text: string }> = [
  { icon: ClipboardList, title: 'Appraisal', text: 'HR finalises an employee’s appraisal.' },
  { icon: TrendingDown, title: 'Weak result', text: 'A competency rated 2/5 or lower, or a KPI under 60% of target.' },
  { icon: Target, title: 'Training need', text: 'If the item is linked here and the employee is below the level, a need is raised for that skill and level.' },
  { icon: GraduationCap, title: 'Matching training', text: 'The best program for the skill. With Auto-assign on, the matching online course is assigned straight away.' },
];

type LinkLike = { sourceType: Source; sourceCode: string; skillId: number | ''; levelId: number | '' };
const linkKey = (l: LinkLike) => `${l.sourceType}|${l.sourceCode}|${l.skillId}|${l.levelId}`;
const isComplete = (r: Row) => r.sourceCode !== '' && r.skillId !== '' && r.levelId !== '';

const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider';

function SourcePill({ type }: { type: Source }) {
  return type === 'KPI'
    ? <StatusBadge tone="info"><Gauge className="h-3 w-3" aria-hidden />KPI</StatusBadge>
    : <StatusBadge tone="accent"><Award className="h-3 w-3" aria-hidden />Competency</StatusBadge>;
}

export default function PerformanceLinkPage() {
  const [data, setData] = useState<Data | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // UI only: rows open for editing, and the table's search / source filter.
  const [editing, setEditing] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | Source>('ALL');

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

  // Display lookups (codes compared case-insensitively, as the API dedupes competencies that way).
  const lookups = useMemo(() => ({
    kpi: new Map((data?.kpis ?? []).map((k) => [k.code.toLowerCase(), k])),
    comp: new Map((data?.competencies ?? []).map((c) => [c.code.toLowerCase(), c])),
    skill: new Map((data?.skills ?? []).map((s) => [s.id, s])),
    level: new Map((data?.levels ?? []).map((l) => [l.id, l])),
  }), [data]);
  const itemOf = (r: Row): { name: string; kra?: string | null } | undefined =>
    (r.sourceType === 'KPI' ? lookups.kpi : lookups.comp).get(r.sourceCode.toLowerCase());

  const savedKeys = useMemo(() => new Set((data?.links ?? []).map(linkKey)), [data]);
  const dirty = !!data && rows.map(linkKey).sort().join(',') !== data.links.map(linkKey).sort().join(',');

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => {
    // A row being edited (or still missing a part) never hides behind the filter.
    if (editing.includes(r.key) || !isComplete(r)) return true;
    if (sourceFilter !== 'ALL' && r.sourceType !== sourceFilter) return false;
    if (!q) return true;
    const item = itemOf(r);
    const level = r.levelId === '' ? undefined : lookups.level.get(r.levelId);
    const hay = [r.sourceCode, item?.name, item?.kra, r.skillId === '' ? '' : lookups.skill.get(r.skillId)?.name, level?.name].join(' ').toLowerCase();
    return hay.includes(q);
  });

  const addRow = () => setRows((rs) => [...rs, { key: nextKey++, sourceType: 'KPI', sourceCode: '', skillId: '', levelId: '' }]);
  const removeRow = (key: number) => {
    setRows((rs) => rs.filter((x) => x.key !== key));
    setEditing((ks) => ks.filter((k) => k !== key));
  };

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

  const kpiCount = rows.filter((r) => r.sourceType === 'KPI').length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Performance Link"
        description="A weak appraisal result becomes a skill gap: a competency rated 2/5 or less, or a KPI under 60% of target. Link each KPI or competency to the skill level behind it, so the gap comes with the right training — not just a note."
        actions={<>
          {dirty && <StatusBadge tone="warning" dot>Unsaved changes</StatusBadge>}
          <Button variant="primary" leftIcon={<Save className="h-4 w-4" aria-hidden />} loading={saving} disabled={!data} onClick={() => void save()}>Save</Button>
        </>}
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      {/* How a link is used — the flow, left to right. */}
      <section className="card p-4" aria-label="How a weak result becomes training">
        <ol className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
          {FLOW.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="flex flex-1 flex-col gap-2 lg:flex-row lg:items-center">
              <div className="flex h-full flex-1 items-start gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: i === 2 ? 'var(--primary-light)' : 'var(--bg-subtle)' }}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: i === 2 ? 'var(--primary)' : 'var(--bg-card)', color: i === 2 ? 'var(--primary-foreground)' : 'var(--primary)' }} aria-hidden>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider tabular-nums" style={{ color: 'var(--text-muted)' }}>Step {i + 1}</div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{text}</p>
                </div>
              </div>
              {i < FLOW.length - 1 && (
                <ChevronRight className="mx-auto h-4 w-4 shrink-0 rotate-90 lg:rotate-0" style={{ color: 'var(--text-subtle)' }} aria-hidden />
              )}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>Unlinked items still raise a plain training need for HR to sort out.</p>
      </section>

      <SectionCard
        flush
        title="Links"
        count={data ? rows.length : undefined}
        description="One row per KPI or competency."
        actions={<Button variant="secondary" leftIcon={<Plus className="h-4 w-4" aria-hidden />} disabled={!data} onClick={addRow}>Add link</Button>}
      >
        {!data ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
                <StatusPillTabs<'ALL' | Source>
                  idPrefix="perf-link-source"
                  value={sourceFilter}
                  onChange={setSourceFilter}
                  items={[
                    { value: 'ALL', label: 'All', count: rows.length },
                    { value: 'KPI', label: 'KPI', count: kpiCount },
                    { value: 'COMPETENCY', label: 'Competency', count: rows.length - kpiCount },
                  ]}
                />
                <MasterSearchInput value={query} onChange={setQuery} placeholder="Search code, name or skill" widthClass="w-full sm:w-60" />
              </div>
            )}

            {rows.length === 0 ? (
              <div className="p-4">
                <EmptyState compact title="No links yet" description="Add a row: pick a KPI or competency, the skill that supports it, and the level the employee should hold." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                      <th className={`${th} w-36 pl-4`}>Source</th>
                      <th className={th}>KPI / competency</th>
                      <th className={th}><span className="inline-flex items-center">Skill<InfoTip text="The skill that, when improved, should lift this result. Example: KPI 'Defect Rate' → skill 'CNC Machine Operation'." /></span></th>
                      <th className={`${th} w-44`}><span className="inline-flex items-center">Level needed<InfoTip text="The level the employee should hold for this KPI or competency. Someone already at or above it gets no skill training from this link." /></span></th>
                      <th className={`${th} w-28`}>Status</th>
                      <th className={`${th} w-20 pr-4 text-right`}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>No link matches this search or filter.</td></tr>
                    )}
                    {visible.map((r) => {
                      const complete = isComplete(r);
                      const isEditing = editing.includes(r.key) || !complete;
                      const status = !complete
                        ? <StatusBadge tone="warning" dot title="Pick the item, the skill and the level — Save needs all three">Incomplete</StatusBadge>
                        : !savedKeys.has(linkKey(r))
                          ? <StatusBadge tone="info" dot title="Saved when you press Save">Unsaved</StatusBadge>
                          : <StatusBadge tone="success" dot>Linked</StatusBadge>;

                      if (isEditing) {
                        return (
                          <tr key={r.key} className="border-t align-top" style={{ borderColor: 'var(--border-main)', backgroundColor: 'color-mix(in srgb, var(--primary-light) 45%, transparent)' }}>
                            <td className="py-2.5 pl-4 pr-3">
                              <SearchableSelect
                                value={r.sourceType}
                                options={[{ label: 'KPI', value: 'KPI' }, { label: 'Competency', value: 'COMPETENCY' }]}
                                onChange={(v) => update(r.key, { sourceType: (v || 'KPI') as Source, sourceCode: '' })}
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <SearchableSelect
                                value={r.sourceCode}
                                options={r.sourceType === 'KPI' ? kpiOptions : compOptions}
                                placeholder={r.sourceType === 'KPI' ? 'Choose the KPI' : 'Choose the competency'}
                                onChange={(v) => update(r.key, { sourceCode: String(v) })}
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <SearchableSelect value={r.skillId} options={skillOptions} placeholder="Choose the skill" onChange={(v) => update(r.key, { skillId: v === '' ? '' : Number(v) })} />
                            </td>
                            <td className="px-3 py-2.5">
                              <SearchableSelect value={r.levelId} options={levelOptions} placeholder="Level" onChange={(v) => update(r.key, { levelId: v === '' ? '' : Number(v) })} />
                            </td>
                            <td className="px-3 py-3">{status}</td>
                            <td className="py-2.5 pr-4 text-right">
                              <span className="inline-flex items-center gap-1">
                                <RowIconButton kind="approve" label={complete ? 'Done editing' : 'Pick all three first'} disabled={!complete}
                                  onClick={() => setEditing((ks) => ks.filter((k) => k !== r.key))} />
                                <RowIconButton kind="delete" label="Remove this link" onClick={() => removeRow(r.key)} />
                              </span>
                            </td>
                          </tr>
                        );
                      }

                      const item = itemOf(r);
                      const skill = r.skillId === '' ? undefined : lookups.skill.get(r.skillId);
                      const level = r.levelId === '' ? undefined : lookups.level.get(r.levelId);
                      return (
                        <tr key={r.key} className="border-t transition-colors hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="py-3 pl-4 pr-3"><SourcePill type={r.sourceType} /></td>
                          <td className="px-3 py-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <CodePill value={r.sourceCode} />
                              {item
                                ? <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{item.name}</span>
                                : <span className="text-xs" style={{ color: 'var(--color-warning-text)' }}>Not found in Performance</span>}
                            </div>
                            {item?.kra && <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>KRA: {item.kra}</div>}
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex min-w-0 items-center gap-2">
                              <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} aria-hidden />
                              {skill
                                ? <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{skill.name}</span>
                                : <span className="text-xs" style={{ color: 'var(--color-warning-text)' }}>Inactive skill</span>}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            {level
                              ? (
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold"
                                  style={{ borderColor: 'color-mix(in srgb, var(--primary) 30%, transparent)', backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
                                  <span className="tabular-nums">L{level.levelNumber}</span>
                                  <span className="font-medium">· {level.name}</span>
                                </span>
                              )
                              : <span className="text-xs" style={{ color: 'var(--color-warning-text)' }}>Inactive level</span>}
                          </td>
                          <td className="px-3 py-3">{status}</td>
                          <td className="py-3 pr-4 text-right">
                            <span className="inline-flex items-center gap-1">
                              <RowIconButton kind="edit" label="Edit this link" onClick={() => setEditing((ks) => [...ks, r.key])} />
                              <RowIconButton kind="delete" label="Remove this link" onClick={() => removeRow(r.key)} />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {data.kpis.length === 0 && data.competencies.length === 0 && (
              <p className="border-t px-4 py-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>No KPIs or appraisal competencies set up yet — add them in Performance first.</p>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
