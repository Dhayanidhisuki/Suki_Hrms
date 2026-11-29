'use client';

/**
 * Score Bands (Masters → Learning → Assessment Setup): which skill level a test
 * score reaches — e.g. 90% → level 4, 70% → level 3. One company default, and a
 * skill can have its own bands (safety skills often need 100%). Below the lowest
 * band the level does not change. A skill marked "needs practical sign-off" still
 * waits for the supervisor before the level moves.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Building2, Info, Layers, Plus, Target, Trash2, TriangleAlert, Undo2, Zap } from 'lucide-react';
import { Alert, Button, CardSkeleton, InfoTip, PageHeader, SearchableSelect } from '@/components/ui';
import { bandsFor, levelForScore } from '@/lib/learning/skillRules';

interface Level { id: number; levelNumber: number; name: string }
interface Row { minScore: number | ''; levelId: number | '' }
interface Data { levels: Level[]; skills: Array<{ id: number; name: string; category: string | null }>; bands: Array<{ skillId: number | null; minScore: number; levelId: number }> }
/** Colour and description from the Skill Levels master — display only, optional. */
type LevelLook = Record<number, { color: string | null; description: string | null }>;

/** Fallback level colours (by rank) when a level has no colour of its own. */
const RAMP = ['var(--text-muted)', 'var(--color-warning)', 'var(--color-success)', 'var(--color-info)', 'var(--primary)'];
const HEX = /^#[0-9a-f]{6}$/i;

const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, var(--bg-card))`;
const fmtPct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** Small card shell used by both columns (icon tile, title, optional chip). */
function Panel({ icon, title, description, chip, children }: { icon: ReactNode; title: string; description?: ReactNode; chip?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
            {description && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{description}</p>}
          </div>
        </div>
        {chip}
      </header>
      {children}
    </section>
  );
}

function Chip({ tone, children }: { tone: 'neutral' | 'warning' | 'success'; children: ReactNode }) {
  const style = tone === 'neutral'
    ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }
    : { backgroundColor: `var(--color-${tone}-bg)`, color: `var(--color-${tone}-text)` };
  return <span className="shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wide" style={style}>{children}</span>;
}

/** The 0–100% bar: one segment per band, coloured by the level it reaches. */
function Spectrum({ bands, levelOf, colorOf }: { bands: Array<{ minScore: number; levelId: number }>; levelOf: (id: number) => Level | undefined; colorOf: (id: number) => string }) {
  const asc = [...bands].filter((b) => b.minScore >= 0 && b.minScore <= 100).sort((a, b) => a.minScore - b.minScore);
  const segs: Array<{ from: number; to: number; levelId: number | null }> = [];
  if (!asc.length || asc[0]!.minScore > 0) segs.push({ from: 0, to: asc[0]?.minScore ?? 100, levelId: null });
  asc.forEach((b, i) => segs.push({ from: b.minScore, to: asc[i + 1]?.minScore ?? 100, levelId: b.levelId }));
  const ticks = [...new Set([0, ...asc.map((b) => b.minScore), 100])];
  return (
    <div className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Score range 0% – 100%</span>
        {asc.length > 0 && asc[0]!.minScore > 0 && (
          <span style={{ color: 'var(--text-muted)' }}>Below {fmtPct(asc[0]!.minScore)} the level does not change</span>
        )}
      </div>
      <div className="flex h-10 w-full overflow-hidden rounded-lg" style={{ backgroundColor: 'var(--bg-card)' }}>
        {segs.filter((s) => s.to > s.from).map((s, i) => {
          const lvl = s.levelId != null ? levelOf(s.levelId) : undefined;
          const c = s.levelId != null ? colorOf(s.levelId) : 'var(--border-strong)';
          const range = `${fmtPct(s.from)} to ${s.to === 100 ? '100%' : `below ${fmtPct(s.to)}`}`;
          const label = s.levelId == null ? 'No change' : lvl ? `L${lvl.levelNumber} · ${lvl.name}` : 'Level?';
          return (
            <div key={i} title={`${label}: ${range}`}
              className="flex min-w-0 items-center justify-center px-1.5 text-[11px] font-semibold"
              style={{
                width: `${s.to - s.from}%`,
                backgroundColor: s.levelId == null ? 'transparent' : tint(c, 26),
                boxShadow: `inset 0 -4px 0 ${c}`,
                color: s.levelId == null ? 'var(--text-muted)' : 'var(--text-primary)',
                borderLeft: i ? '2px solid var(--bg-card)' : undefined,
              }}>
              <span className="truncate">{label}</span>
            </div>
          );
        })}
      </div>
      <div className="relative mt-1.5 h-4 text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {ticks.map((t) => (
          <span key={t} className="absolute" style={{ left: `${t}%`, transform: t === 0 ? 'none' : t === 100 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{fmtPct(t)}</span>
        ))}
      </div>
    </div>
  );
}

function BandEditor({ levels, look, initial, onSave, onRemove, saveLabel = 'Save bands' }: {
  levels: Level[]; look: LevelLook; initial: Row[]; onSave: (rows: Row[]) => Promise<void>; onRemove?: () => Promise<void>; saveLabel?: string;
}) {
  const [rows, setRows] = useState<Row[]>(initial);
  const [busy, setBusy] = useState(false);
  // Kept as text so the box can be cleared and retyped (a number state snapped back to 0).
  const [trial, setTrial] = useState('85');
  const valid = rows.filter((r) => r.minScore !== '' && r.levelId !== '') as Array<{ minScore: number; levelId: number }>;
  const reached = trial.trim() === '' || Number.isNaN(Number(trial)) ? null : levelForScore(valid, Number(trial));
  const lvl = (id: number | null) => levels.find((l) => l.id === id);
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const colorOf = (id: number) => {
    const own = look[id]?.color;
    if (own && HEX.test(own)) return own;
    const rank = [...levels].sort((a, b) => a.levelNumber - b.levelNumber).findIndex((l) => l.id === id);
    return RAMP[Math.max(0, rank) % RAMP.length]!;
  };
  const showDefinition = levels.some((l) => look[l.id]?.description);
  // Same rule the server applies on save; shown early, never blocks the Save button.
  const asc = [...valid].sort((a, b) => a.minScore - b.minScore);
  const outOfOrder = asc.some((b, i) => i > 0 && (lvl(b.levelId)?.levelNumber ?? 0) <= (lvl(asc[i - 1]!.levelId)?.levelNumber ?? 0));
  const reachedLevel = reached ? lvl(reached) : undefined;
  const cols = showDefinition ? 'sm:grid-cols-[7.5rem_minmax(0,1.2fr)_minmax(0,1fr)_auto]' : 'sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]';

  return (
    <div className="space-y-4">
      <Spectrum bands={valid} levelOf={lvl} colorOf={colorOf} />

      <div className="space-y-2">
        <div className={`hidden gap-3 px-3 text-[11px] font-semibold uppercase tracking-wide sm:grid ${cols}`} style={{ color: 'var(--text-muted)' }}>
          <span>Score from<InfoTip label="About score from" text="The lowest test score for this band. Example: 70 means a score of 70% up to the next band. A score below the lowest band leaves the level as it is." /></span>
          <span>Reaches level<InfoTip label="About reaches level" text="The skill level the employee gets for a score in this band. A higher score must always give a higher level — e.g. 70% → Level 2, 90% → Level 3." /></span>
          {showDefinition && <span>What the level means</span>}
          <span className="sr-only">Remove</span>
        </div>
        {rows.map((r, i) => {
          const chosen = r.levelId === '' ? undefined : lvl(r.levelId);
          return (
            <div key={i} className={`grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border p-2.5 ${cols}`}
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <div className="relative">
                <input type="number" min={0} max={100} step="0.5" className="form-control pr-7 font-semibold tabular-nums" value={r.minScore}
                  onChange={(e) => set(i, { minScore: e.target.value === '' ? '' : Number(e.target.value) })} aria-label="Score from" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: 'var(--text-muted)' }}>%</span>
              </div>
              <div className="relative min-w-0">
                <span className="pointer-events-none absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full"
                  style={{ backgroundColor: chosen ? colorOf(chosen.id) : 'var(--border-strong)' }} />
                <select className="form-control font-medium" style={{ paddingLeft: '1.75rem' }} value={r.levelId}
                  onChange={(e) => set(i, { levelId: e.target.value ? Number(e.target.value) : '' })} aria-label="Level">
                  <option value="">— Level —</option>
                  {levels.map((l) => <option key={l.id} value={l.id}>L{l.levelNumber} · {l.name}</option>)}
                </select>
              </div>
              {showDefinition && (
                <p className="hidden truncate text-xs sm:block" style={{ color: 'var(--text-muted)' }} title={chosen ? look[chosen.id]?.description ?? '' : ''}>
                  {chosen ? look[chosen.id]?.description || '—' : '—'}
                </p>
              )}
              <button type="button" aria-label="Remove row" title="Remove band"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--color-danger-bg)]"
                style={{ color: 'var(--color-danger)' }}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
        <button type="button" onClick={() => setRows((rs) => [...rs, { minScore: '', levelId: '' }])}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--primary)' }}>
          <Plus className="h-4 w-4" /> Add band
        </button>
        {outOfOrder && (
          <p className="flex items-start gap-1.5 text-xs font-medium" style={{ color: 'var(--color-warning-text)' }}>
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            A higher score must give a higher level — check the order before saving.
          </p>
        )}
      </div>

      {/* Try a score: live result from the rows above, before saving. */}
      <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: tint('var(--primary)', 6) }}>
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)' }}>
            <Zap className="h-3.5 w-3.5" />
          </span>
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Try a score</span>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>— uses the rows above, saved or not</span>
        </div>
        <div className="grid items-center gap-3 sm:grid-cols-[9rem_1fr]">
          <div className="relative">
            <input type="number" min={0} max={100} className="form-control h-12 pr-8 text-xl font-bold tabular-nums" value={trial} placeholder="85"
              onChange={(e) => setTrial(e.target.value)} aria-label="Try a score" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>%</span>
          </div>
          <div className="rounded-lg px-3 py-2.5 text-sm" style={{ backgroundColor: 'var(--bg-card)' }} aria-live="polite">
            {trial.trim() === '' ? (
              <span style={{ color: 'var(--text-muted)' }}>Type a score to see the level it reaches.</span>
            ) : reachedLevel ? (
              <span className="flex flex-wrap items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                {trial}% reaches
                <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold"
                  style={{ backgroundColor: tint(colorOf(reachedLevel.id), 22), color: 'var(--text-primary)' }}>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorOf(reachedLevel.id) }} />
                  Level {reachedLevel.levelNumber} · {reachedLevel.name}
                </span>
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}><strong style={{ color: 'var(--text-primary)' }}>No level change</strong> — below the lowest band.</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy} onClick={() => { setBusy(true); void onSave(rows).finally(() => setBusy(false)); }}>{busy ? 'Saving…' : saveLabel}</Button>
        {onRemove && (
          <Button variant="ghost" disabled={busy} leftIcon={<Undo2 className="h-4 w-4" />} onClick={() => { setBusy(true); void onRemove().finally(() => setBusy(false)); }}>
            Use the company default instead
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div className="rounded-xl px-3 py-3 text-center" style={{ backgroundColor: 'var(--bg-subtle)' }}>
      <div className="text-xl font-bold tabular-nums" style={{ color }}>{value}</div>
      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{label}</div>
    </div>
  );
}

export default function ScoreBandsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [look, setLook] = useState<LevelLook>({});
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

  // Level colours / descriptions for the band bar — optional; the page works without them.
  useEffect(() => {
    let alive = true;
    void fetch('/api/skill-levels?limit=100')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: Array<{ id: number; color: string | null; description: string | null }> } | null) => {
        if (!alive || !Array.isArray(j?.data)) return;
        setLook(Object.fromEntries(j.data.map((l) => [l.id, { color: l.color, description: l.description }])));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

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
  const withOwn = (data?.skills ?? []).filter((s) => overridden.has(s.id)).length;
  const chosenSkill = skillId === '' ? undefined : data?.skills.find((s) => s.id === skillId);
  const ownCount = skillId === '' ? 0 : rowsOf(skillId).length;

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Masters · Learning" title="Score Bands"
        description={<>Which skill level a test score reaches. Set one default for the company; a skill can have its own (for example, safety at 100%). Below the lowest band the level does not change.<InfoTip text="How this works: when an employee finishes a course test, the score is matched to these bands and their skill level is updated. If the skill needs practical sign-off, the new level waits until a supervisor ticks the checklist." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      {!data ? (
        error ? null : (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7"><CardSkeleton /></div>
            <div className="lg:col-span-5"><CardSkeleton /></div>
          </div>
        )
      ) : data.levels.length === 0 ? (
        <Alert tone="warning">Set up the level scale first under Skills &amp; Levels → Skill Levels.</Alert>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Panel icon={<Building2 className="h-4 w-4" />} title="Company default"
              description="Used for every skill that has no bands of its own."
              chip={<Chip tone="neutral">Default</Chip>}>
              <BandEditor key={`default-${version}`} levels={data.levels} look={look}
                initial={rowsOf(null).length ? rowsOf(null) : [{ minScore: '', levelId: '' }]} onSave={(rows) => save(null, rows)} />
            </Panel>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <Panel icon={<Target className="h-4 w-4" />} title="A skill's own bands"
              description={overridden.size ? `${overridden.size} skill${overridden.size === 1 ? '' : 's'} use their own bands.` : 'No skill has its own bands yet.'}
              chip={overridden.size ? <Chip tone="warning">{overridden.size} own</Chip> : undefined}>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Skill</label>
              <SearchableSelect value={skillId}
                options={data.skills.map((s) => ({ label: `${s.name}${overridden.has(s.id) ? ' · own bands' : ''}`, value: s.id }))}
                onChange={(v) => setSkillId(v === '' ? '' : Number(v))} placeholder="Choose a skill" />
              {skillId !== '' && (
                <>
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: overridden.has(skillId) ? 'var(--color-warning-text)' : 'var(--text-muted)' }}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: overridden.has(skillId) ? 'var(--color-warning)' : 'var(--border-strong)' }} />
                    {overridden.has(skillId)
                      ? `Own bands active (${ownCount} band${ownCount === 1 ? '' : 's'}) — these replace the company default for this skill.`
                      : 'Starts from the company default — change it and save to give this skill its own bands.'}
                  </p>
                  <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <Layers className="h-4 w-4" style={{ color: 'var(--primary)' }} />
                      {chosenSkill?.name ?? 'Skill'}
                    </h3>
                    <BandEditor key={`skill-${skillId}-${version}`} levels={data.levels} look={look}
                      initial={rowsOf(skillId).length ? rowsOf(skillId) : bandsFor(data.bands, null).map((b) => ({ minScore: b.minScore, levelId: b.levelId }))}
                      onSave={(rows) => save(skillId, rows)}
                      onRemove={overridden.has(skillId) ? () => save(skillId, []) : undefined} />
                  </div>
                </>
              )}
            </Panel>

            <div className="flex gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--color-info-bg)' }}>
              <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--color-info)' }} />
              <div className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                <p className="mb-0.5 text-sm font-semibold" style={{ color: 'var(--color-info-text)' }}>A higher score must give a higher level</p>
                Each band needs its own score and its own level, and the levels must go up as the score goes up — e.g. 60% → L2, 80% → L3, 90% → L4. A list that breaks this is not saved.
              </div>
            </div>

            {data.skills.length > 0 && (
              <div className="card p-4">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Skills</p>
                <div className="grid grid-cols-3 gap-2">
                  <Stat value={data.skills.length} label="Active skills" color="var(--text-primary)" />
                  <Stat value={withOwn} label="Own bands" color="var(--color-warning-text)" />
                  <Stat value={data.skills.length - withOwn} label="Use default" color="var(--color-success-text)" />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
