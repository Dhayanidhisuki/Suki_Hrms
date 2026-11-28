'use client';

/**
 * Score Bands (Masters → Learning → Assessment Setup): which skill level a test
 * score reaches — e.g. 90% → level 4, 70% → level 3. One company default, and a
 * skill can have its own bands (safety skills often need 100%). Below the lowest
 * band the level does not change. A skill marked "needs practical sign-off" still
 * waits for the supervisor before the level moves.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, InfoTip, PageHeader, SearchableSelect, SectionCard } from '@/components/ui';
import { bandsFor, levelForScore } from '@/lib/learning/skillRules';

interface Level { id: number; levelNumber: number; name: string }
interface Row { minScore: number | ''; levelId: number | '' }
interface Data { levels: Level[]; skills: Array<{ id: number; name: string; category: string | null }>; bands: Array<{ skillId: number | null; minScore: number; levelId: number }> }

function BandEditor({ title, description, levels, initial, onSave, onRemove }: {
  title: string; description: string; levels: Level[]; initial: Row[]; onSave: (rows: Row[]) => Promise<void>; onRemove?: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>(initial);
  const [busy, setBusy] = useState(false);
  // Kept as text so the box can be cleared and retyped (a number state snapped back to 0).
  const [trial, setTrial] = useState('85');
  const valid = rows.filter((r) => r.minScore !== '' && r.levelId !== '') as Array<{ minScore: number; levelId: number }>;
  const reached = trial.trim() === '' || Number.isNaN(Number(trial)) ? null : levelForScore(valid, Number(trial));
  const lvl = (id: number | null) => levels.find((l) => l.id === id);
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <SectionCard title={title} description={description}>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_1.4fr_auto] gap-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span>Score from (%)<InfoTip label="About score from" text="The lowest test score for this band. Example: 70 means a score of 70% up to the next band. A score below the lowest band leaves the level as it is." /></span>
          <span>Reaches level<InfoTip label="About reaches level" text="The skill level the employee gets for a score in this band. A higher score must always give a higher level — e.g. 70% → Level 2, 90% → Level 3." /></span>
          <span />
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2">
            <input type="number" min={0} max={100} step="0.5" className="form-control" value={r.minScore}
              onChange={(e) => set(i, { minScore: e.target.value === '' ? '' : Number(e.target.value) })} aria-label="Score from" />
            <select className="form-control" value={r.levelId} onChange={(e) => set(i, { levelId: e.target.value ? Number(e.target.value) : '' })} aria-label="Level">
              <option value="">— Level —</option>
              {levels.map((l) => <option key={l.id} value={l.id}>{l.levelNumber} · {l.name}</option>)}
            </select>
            <Button size="xs" variant="ghost" aria-label="Remove row" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
        <Button size="xs" variant="secondary" onClick={() => setRows((rs) => [...rs, { minScore: '', levelId: '' }])}><Plus className="h-3.5 w-3.5" /> Add band</Button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl p-3 text-sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <span>Try a score:</span>
        <input type="number" min={0} max={100} className="form-control w-20" value={trial} placeholder="85" onChange={(e) => setTrial(e.target.value)} aria-label="Try a score" />
        <span>% →</span>
        <strong>{trial.trim() === '' ? 'type a score' : reached ? `Level ${lvl(reached)?.levelNumber} · ${lvl(reached)?.name}` : 'no level change'}</strong>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => { setBusy(true); void onSave(rows).finally(() => setBusy(false)); }}>{busy ? 'Saving…' : 'Save bands'}</Button>
        {onRemove && <Button variant="ghost" disabled={busy} onClick={() => { setBusy(true); void onRemove().finally(() => setBusy(false)); }}>Use the company default instead</Button>}
      </div>
    </SectionCard>
  );
}

export default function ScoreBandsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [skillId, setSkillId] = useState<number | ''>('');
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch('/api/learning-score-bands');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not load'); return; }
    setData(body);
    setVersion((v) => v + 1);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const save = async (scope: number | null, rows: Row[]) => {
    setError(null);
    const res = await fetch('/api/learning-score-bands', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: scope, bands: rows.filter((r) => r.minScore !== '' || r.levelId !== '') }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not save'); return; }
    setNotice(scope ? 'Skill bands saved.' : 'Company bands saved.');
    await load();
  };

  const rowsOf = (scope: number | null): Row[] => (data?.bands ?? []).filter((b) => b.skillId === scope).map((b) => ({ minScore: b.minScore, levelId: b.levelId }));
  const overridden = useMemo(() => new Set((data?.bands ?? []).filter((b) => b.skillId != null).map((b) => b.skillId!)), [data]);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Masters · Learning" title="Score Bands"
        description={<>Which skill level a test score reaches. Set one default for the company; a skill can have its own (for example, safety at 100%). Below the lowest band the level does not change.<InfoTip text="How this works: when an employee finishes a course test, the score is matched to these bands and their skill level is updated. If the skill needs practical sign-off, the new level waits until a supervisor ticks the checklist." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {!data ? null : data.levels.length === 0 ? (
        <Alert tone="warning">Set up the level scale first under Skills &amp; Levels → Skill Levels.</Alert>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <BandEditor key={`default-${version}`} title="Company default" description="Used for every skill that has no bands of its own."
            levels={data.levels} initial={rowsOf(null).length ? rowsOf(null) : [{ minScore: '', levelId: '' }]} onSave={(rows) => save(null, rows)} />
          <div className="space-y-4">
            <SectionCard title="A skill's own bands" description={overridden.size ? `${overridden.size} skill${overridden.size === 1 ? '' : 's'} use their own bands.` : 'No skill has its own bands yet.'}>
              <SearchableSelect value={skillId}
                options={data.skills.map((s) => ({ label: `${s.name}${overridden.has(s.id) ? ' · own bands' : ''}`, value: s.id }))}
                onChange={(v) => setSkillId(v === '' ? '' : Number(v))} placeholder="Choose a skill" />
            </SectionCard>
            {skillId !== '' && (
              <BandEditor key={`skill-${skillId}-${version}`} title={data.skills.find((s) => s.id === skillId)?.name ?? 'Skill'}
                description={overridden.has(skillId) ? 'These replace the company default for this skill.' : 'Starts from the company default — change it and save to give this skill its own bands.'}
                levels={data.levels}
                initial={rowsOf(skillId).length ? rowsOf(skillId) : bandsFor(data.bands, null).map((b) => ({ minScore: b.minScore, levelId: b.levelId }))}
                onSave={(rows) => save(skillId, rows)}
                onRemove={overridden.has(skillId) ? () => save(skillId, []) : undefined} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
