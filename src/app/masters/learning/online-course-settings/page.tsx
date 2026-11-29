'use client';

/**
 * Online Course Settings — the defaults every online course lesson test and
 * final test starts from (Online Learning BRD §3). Each lesson can change any
 * of them in the course builder.
 *
 * Rendered here rather than through SingleConfigPage (whose two-column field
 * grid can't give this page's grouped layout), with the same load / save:
 * GET and PUT /api/masters/online-course-settings, the whole value object sent
 * on save, DEFAULT_TEST_SETTINGS filling anything the API leaves out.
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CircleCheck, ClipboardCheck, Info, ListChecks, PlayCircle, RotateCcw, Shuffle, ShieldCheck } from 'lucide-react';
import { Button, CardSkeleton, InfoTip, PageHeader, useToast } from '@/components/ui';
import { DEFAULT_TEST_SETTINGS } from '@/lib/learning/courseTest';

type Value = string | number | boolean | null;
const DEFAULTS = { ...DEFAULT_TEST_SETTINGS } as Record<string, Value>;
const API = '/api/masters/online-course-settings';

const INFO = {
  requiredWatchPct: 'How much of the lesson video the employee must watch before its questions open. Example: 90 means a 10-minute safety video must be played for 9 minutes first.',
  questionsMode: 'All = every question of the test, every time. A random number = a fresh set picked from the lesson\'s questions on each attempt, so people retaking it see different questions.',
  randomCount: 'How many questions to pick. Example: 10 picked from a pool of 30. If the pool has fewer, all are asked.',
  shuffle: 'Ticked = questions and their answer options come in a different order for each person and attempt, so answers cannot be copied by position.',
  passMarkPct: 'The lowest score that counts as a pass. Example: 70 — scoring 14 out of 20 marks passes. The score also sets the skill level through Score Bands.',
  attemptsAllowed: 'How many tries an employee gets. Example: 3 — after three failed attempts the test is closed and HR has to follow up.',
  showAnswers: 'When the employee may see the right answers on the result screen. "After passing" keeps answers hidden while they still have attempts left to retry.',
  timeLimitMinutes: 'Total minutes for one attempt. Example: 15 for a 10-question test. Leave empty if people may take as long as they need.',
  screenExitLimit: 'Stops people looking up answers in another tab or app. Example: 3 — switching away a third time ends the attempt.',
};

const SHOW_ANSWERS = [
  { value: 'NEVER', label: 'Never', hint: 'The result screen shows the score only.' },
  { value: 'AFTER_PASS', label: 'After passing', hint: 'Answers stay hidden while the employee still has attempts left to retry.' },
  { value: 'AFTER_EACH', label: 'After each attempt', hint: 'Answers show on the result screen after every attempt, pass or fail.' },
];

const numberOf = (raw: string): number | '' => (raw === '' ? '' : Number(raw));

function Card({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <header className="mb-5 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{description}</p>
        </div>
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** A grey inset panel holding one setting. */
function Tile({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl p-4 ${className}`} style={{ backgroundColor: 'var(--bg-subtle)' }}>{children}</div>;
}

function Label({ htmlFor, children, info, required, aside }: { htmlFor?: string; children: ReactNode; info?: string; required?: boolean; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="flex items-center text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
        {children}
        {required && <span className="ml-0.5" style={{ color: 'var(--color-danger)' }}>*</span>}
        {info && <InfoTip text={info} />}
      </label>
      {aside}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>{children}</p>;
}

/** Number input with a unit word on the right ("%", "tries", "minutes"). */
function NumberBox({ id, value, onChange, unit, min, max, placeholder, className = '' }: {
  id: string; value: Value | undefined; onChange: (v: number | '') => void; unit: string; min?: number; max?: number; placeholder?: string; className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <input id={id} type="number" min={min} max={max} step="any" placeholder={placeholder}
        className="form-control pr-16 font-semibold tabular-nums" value={value == null ? '' : String(value)}
        onChange={(e) => onChange(numberOf(e.target.value))} />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{unit}</span>
    </div>
  );
}

function Toggle({ id, on, onChange }: { id: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
      style={{ backgroundColor: on ? 'var(--primary)' : 'var(--border-strong)' }}>
      <span className="inline-block h-5 w-5 rounded-full shadow transition-transform"
        style={{ backgroundColor: 'var(--bg-card)', transform: `translateX(${on ? 22 : 2}px)` }} />
    </button>
  );
}

export default function OnlineCourseSettingsPage() {
  const [values, setValues] = useState<Record<string, Value>>({});
  const [saved, setSaved] = useState<Record<string, Value>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(API);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      // API returns the confirmed defaults when nothing is saved yet.
      const next = { ...DEFAULTS, ...json };
      setValues(next);
      setSaved(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error ?? 'Failed to save');
      }
      const json = await res.json();
      const next = { ...DEFAULTS, ...json };
      setValues(next);
      setSaved(next);
      toast.success('Saved successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSaving(false);
    }
  };

  const set = (name: string, value: Value) => setValues((prev) => ({ ...prev, [name]: value }));
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);
  const atDefaults = Object.keys(DEFAULTS).every((k) => values[k] === DEFAULTS[k]);

  const watch = values.requiredWatchPct;
  const attempts = Number(values.attemptsAllowed);
  const random = values.questionsMode === 'RANDOM';
  const shown = SHOW_ANSWERS.find((o) => o.value === values.showAnswers);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Masters · Learning" title="Online Course Settings"
        description="Defaults for every online course lesson test and final test. A lesson can change any of these in the course builder."
        actions={!loading && (
          <Button variant="secondary" disabled={saving || atDefaults} leftIcon={<RotateCcw className="h-4 w-4" />}
            title="Fill the form with the system defaults — nothing changes until you save"
            onClick={() => setValues((prev) => ({ ...prev, ...DEFAULTS }))}>
            Use system defaults
          </Button>
        )} />

      {loading ? (
        <div className="space-y-4"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>
      ) : (
        <>
          <Card icon={<PlayCircle className="h-5 w-5" />} title="Video" description="How much of the lesson video must be played before its questions open.">
            <Tile>
              <Label htmlFor="requiredWatchPct" info={INFO.requiredWatchPct} required
                aside={<NumberBox id="requiredWatchPct" className="w-28" unit="%" min={1} max={100} value={watch} onChange={(v) => set('requiredWatchPct', v)} />}>
                Video watch required before questions
              </Label>
              <input type="range" min={1} max={100} step={1} aria-label="Video watch required before questions (%)"
                className="w-full cursor-pointer" style={{ accentColor: 'var(--primary)' }}
                value={watch === '' || watch == null || Number.isNaN(Number(watch)) ? 1 : Number(watch)}
                onChange={(e) => set('requiredWatchPct', Number(e.target.value))} />
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-info)' }} />
                <span>
                  {watch !== '' && watch != null && <>Employees must play at least <strong style={{ color: 'var(--text-primary)' }}>{String(watch)}%</strong> of the video before the questions open. </>}
                  Only the parts actually played count — skipping ahead does not.
                </span>
              </p>
            </Tile>
          </Card>

          <Card icon={<ClipboardCheck className="h-5 w-5" />} title="Questions & scoring" description="Which questions are asked, the pass mark, retries and when the right answers show.">
            <Tile>
              <Label info={INFO.questionsMode} required>Questions asked</Label>
              <div role="radiogroup" aria-label="Questions asked" className="grid gap-3 sm:grid-cols-2">
                {[
                  { value: 'ALL', title: 'All questions', hint: 'Every question of the test, every time.' },
                  { value: 'RANDOM', title: 'A random number', hint: 'A fresh set from the lesson\'s questions on each attempt.' },
                ].map((o) => {
                  const on = values.questionsMode === o.value;
                  return (
                    <label key={o.value} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors"
                      style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)' }}>
                      <input type="radio" name="questionsMode" className="mt-0.5" style={{ accentColor: 'var(--primary)' }}
                        checked={on} onChange={() => set('questionsMode', o.value)} />
                      <span>
                        <span className="block text-sm font-semibold" style={{ color: on ? 'var(--primary)' : 'var(--text-primary)' }}>{o.title}</span>
                        <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>{o.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {random && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg-card)' }}>
                  <div>
                    <label htmlFor="randomCount" className="flex items-center text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      How many at random<InfoTip text={INFO.randomCount} />
                    </label>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Picked again for every attempt.</span>
                  </div>
                  <NumberBox id="randomCount" className="w-36" unit="questions" min={1} value={values.randomCount} onChange={(v) => set('randomCount', v)} />
                </div>
              )}
            </Tile>

            <div className="grid gap-4 md:grid-cols-3">
              <Tile className="flex flex-col">
                <Label htmlFor="passMarkPct" info={INFO.passMarkPct} required>Pass mark</Label>
                <NumberBox id="passMarkPct" unit="%" min={1} max={100} value={values.passMarkPct} onChange={(v) => set('passMarkPct', v)} />
                <Hint>Score % = marks obtained ÷ total marks. Marks and negative marks come from each question.</Hint>
              </Tile>
              <Tile className="flex flex-col">
                <Label htmlFor="attemptsAllowed" info={INFO.attemptsAllowed} required
                  aside={Number.isInteger(attempts) && attempts >= 1 ? (
                    <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {attempts === 1 ? 'First try only' : `First try + ${attempts - 1} retr${attempts - 1 === 1 ? 'y' : 'ies'}`}
                    </span>
                  ) : undefined}>
                  Attempts allowed
                </Label>
                <NumberBox id="attemptsAllowed" unit="tries" min={1} max={20} value={values.attemptsAllowed} onChange={(v) => set('attemptsAllowed', v)} />
                <Hint>In total, including the first.</Hint>
              </Tile>
              <Tile className="flex flex-col">
                <Label htmlFor="timeLimitMinutes" info={INFO.timeLimitMinutes}
                  aside={(
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={values.timeLimitMinutes === '' || values.timeLimitMinutes == null
                        ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }
                        : { backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' }}>
                      {values.timeLimitMinutes === '' || values.timeLimitMinutes == null ? 'No limit' : 'Timed'}
                    </span>
                  )}>
                  Time limit
                </Label>
                <NumberBox id="timeLimitMinutes" unit="minutes" min={1} max={600} placeholder="None" value={values.timeLimitMinutes} onChange={(v) => set('timeLimitMinutes', v)} />
                <Hint>Blank = no time limit. The test submits itself when time runs out.</Hint>
              </Tile>
            </div>

            <Tile className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <Shuffle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <div className="min-w-0">
                  <label htmlFor="shuffle" className="flex items-center text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Shuffle questions and options<InfoTip text={INFO.shuffle} />
                  </label>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>&quot;All of the above&quot; always stays the last option.</p>
                </div>
              </div>
              <Toggle id="shuffle" on={Boolean(values.shuffle)} onChange={(v) => set('shuffle', v)} />
            </Tile>

            <Tile>
              <Label info={INFO.showAnswers} required
                aside={<ListChecks className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />}>
                Show correct answers
              </Label>
              <div role="radiogroup" aria-label="Show correct answers" className="grid grid-cols-1 gap-1 rounded-lg p-1 sm:grid-cols-3"
                style={{ backgroundColor: 'var(--bg-hover)' }}>
                {SHOW_ANSWERS.map((o) => {
                  const on = values.showAnswers === o.value;
                  return (
                    <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => set('showAnswers', o.value)}
                      className="rounded-md px-3 py-2 text-xs transition-colors"
                      style={on
                        ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)', fontWeight: 600, boxShadow: '0 1px 2px color-mix(in srgb, var(--text-primary) 12%, transparent)' }
                        : { color: 'var(--text-muted)', fontWeight: 500 }}>
                      {o.label}
                    </button>
                  );
                })}
              </div>
              {shown && <Hint>{shown.hint}</Hint>}
            </Tile>
          </Card>

          <Card icon={<ShieldCheck className="h-5 w-5" />} title="Test screen" description="What happens when the employee leaves the test while it is running.">
            <Tile>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label htmlFor="screenExitLimit" className="flex items-center text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Screen exits before auto-submit<span className="ml-0.5" style={{ color: 'var(--color-danger)' }}>*</span><InfoTip text={INFO.screenExitLimit} />
                </label>
                <NumberBox id="screenExitLimit" className="w-28" unit="exits" min={1} max={20} value={values.screenExitLimit} onChange={(v) => set('screenExitLimit', v)} />
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-info)' }} />
                Leaving the test screen this many times submits it and flags it for HR.
              </p>
            </Tile>
          </Card>

          {/* Sticky save bar */}
          <div className="sticky bottom-0 z-10 -mx-1 pb-1">
            <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 shadow-lg">
              <p className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                {dirty ? (
                  <>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} />
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Unsaved changes</span>
                    <span className="hidden sm:inline">· Nothing changes until you save</span>
                  </>
                ) : (
                  <>
                    <CircleCheck className="h-4 w-4" style={{ color: 'var(--color-success)' }} />
                    {typeof values.updatedAt === 'string' && values.updatedAt
                      ? `Last updated: ${new Date(values.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`
                      : 'No unsaved changes'}
                  </>
                )}
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={saving || !dirty} onClick={() => void fetchData()}>Discard</Button>
                <Button variant="primary" disabled={saving} onClick={() => void handleSave()}>{saving ? 'Saving…' : 'Save'}</Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
