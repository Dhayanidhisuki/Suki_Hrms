/**
 * Performance > Assessment > Give Feedback (2026-12-08) — 360 feedback the
 * signed-in employee has been asked to give on a colleague: rate each point
 * 1–5 (+ optional comment), or decline with a reason. The colleague never
 * sees who answered. Data: GET/POST /api/performance/my-feedback.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge, useConfirm, useToast } from '@/components/ui';
import { formatDate } from '@/lib/format-date';

interface Q { code: string; text: string }
interface Req {
  id: number; status: string; relation: string; dueDate: string | null; submittedAt: string | null;
  employee: string; cycle: string; open: boolean; questions: Q[];
  answers: Array<{ code: string; rating: number; comment: string | null }>; comment: string | null;
}
type Draft = Record<string, { rating: number; comment: string }>;

const SCALE = [
  { v: 1, label: 'Poor' }, { v: 2, label: 'Needs work' }, { v: 3, label: 'Good' }, { v: 4, label: 'Very good' }, { v: 5, label: 'Excellent' },
];

export default function GiveFeedbackPage() {
  const toast = useToast();
  const { prompt } = useConfirm();
  const [pending, setPending] = useState<Req[]>([]);
  const [done, setDone] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/performance/my-feedback');
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? 'Could not load your feedback requests');
      setPending(b.pending ?? []);
      setDone(b.done ?? []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const setRating = (id: number, code: string, rating: number) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [code]: { rating, comment: d[id]?.[code]?.comment ?? '' } } }));
  const setComment = (id: number, code: string, comment: string) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [code]: { rating: d[id]?.[code]?.rating ?? 0, comment } } }));

  const submit = async (req: Req) => {
    const d = drafts[req.id] ?? {};
    const missing = req.questions.find((q) => !d[q.code]?.rating);
    if (missing) { toast.error(`Rate "${missing.text}" first.`); return; }
    setBusy(req.id);
    try {
      const r = await fetch('/api/performance/my-feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: req.id, answers: req.questions.map((q) => ({ code: q.code, rating: d[q.code].rating, comment: d[q.code].comment })), comment: notes[req.id] ?? '' }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? 'Could not save your feedback');
      toast.success(`Thank you — your feedback on ${req.employee} is saved.`);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const decline = async (req: Req) => {
    const reason = await prompt({ title: 'Decline feedback request', message: `Why can't you give feedback on ${req.employee}? (e.g. we don't work together)`, required: true, confirmLabel: 'Decline' });
    if (reason == null) return;
    const r = await fetch('/api/performance/my-feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: req.id, decline: true, reason }),
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(b.error ?? 'Could not decline'); return; }
    toast.success('Request declined.');
    void load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Performance · Assessment"
        title="Give Feedback"
        description="Colleagues' appraisals you have been asked to give feedback on. Rate each point from 1 to 5 — the colleague will not see your name."
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : (
        <>
          {pending.length === 0 ? (
            <SectionCard title="Waiting for you">
              <EmptyState title="Nothing to answer" description="When a lead asks for your feedback on a colleague, it shows up here and you get a mail." />
            </SectionCard>
          ) : pending.map((req) => {
            const d = drafts[req.id] ?? {};
            return (
              <SectionCard
                key={req.id}
                title={req.employee}
                description={`${req.cycle} · you are their ${req.relation.toLowerCase()}${req.dueDate ? ` · answer by ${formatDate(req.dueDate)}` : ''}`}
                actions={<Button size="sm" variant="ghost" disabled={!req.open} onClick={() => void decline(req)}>Decline</Button>}
              >
                {!req.open && <Alert tone="warning">This appraisal is already final — the request can no longer be answered.</Alert>}
                <div className="space-y-3">
                  {req.questions.map((q) => (
                    <div key={q.code} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="mb-2 text-sm font-medium">{q.text}</div>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.text}>
                        {SCALE.map((s) => {
                          const on = d[q.code]?.rating === s.v;
                          return (
                            <button
                              key={s.v} type="button" role="radio" aria-checked={on} disabled={!req.open}
                              onClick={() => setRating(req.id, q.code, s.v)}
                              className="rounded-lg border px-3 py-1.5 text-sm transition-colors"
                              style={{
                                borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                                backgroundColor: on ? 'var(--primary)' : 'transparent',
                                color: on ? 'var(--text-on-primary, #fff)' : 'var(--text-main)',
                              }}
                            >
                              <span className="font-semibold">{s.v}</span> · {s.label}
                            </button>
                          );
                        })}
                      </div>
                      <input className="form-control mt-2" placeholder="Comment (optional)" maxLength={500} disabled={!req.open}
                        value={d[q.code]?.comment ?? ''} onChange={(e) => setComment(req.id, q.code, e.target.value)} />
                    </div>
                  ))}
                  <textarea className="form-control" rows={2} maxLength={1000} disabled={!req.open} placeholder="Anything else the lead should know (optional)"
                    value={notes[req.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [req.id]: e.target.value }))} />
                  <div className="flex justify-end">
                    <Button variant="primary" disabled={!req.open || busy === req.id} onClick={() => void submit(req)}>Submit feedback</Button>
                  </div>
                </div>
              </SectionCard>
            );
          })}

          {done.length > 0 && (
            <SectionCard title="Already answered">
              <ul className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
                {done.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{r.employee} <span style={{ color: 'var(--text-muted)' }}>· {r.cycle}</span></span>
                    <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {r.submittedAt ? formatDate(r.submittedAt) : ''}
                      <StatusBadge tone={r.status === 'SUBMITTED' ? 'success' : 'neutral'}>{r.status.toLowerCase()}</StatusBadge>
                    </span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
