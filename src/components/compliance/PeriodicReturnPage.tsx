/**
 * Compliance periodic return — shared by Form 21 (half-yearly) and
 * Form 22 (annual). Figures come from GET /api/compliance/periodic-return
 * (headcount bounds, joins/exits, man-days, leave days, OT hours). The
 * official prescribed form layout still needs the state spec — this shows
 * the data each form asks for.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Alert, PageHeader, SectionCard, Spinner, useToast } from '@/components/ui';

interface ReturnData {
  period: { from: string; to: string };
  headStart: number;
  headEnd: number;
  joined: number;
  exited: number;
  manDaysWorked: number;
  leaveDaysAvailed: number;
  overtimeHours: number;
}

const YEAR = new Date().getUTCFullYear();

export default function PeriodicReturnPage({ halfYearly }: { halfYearly: boolean }) {
  const toast = useToast();
  const [from, setFrom] = useState(halfYearly ? `${YEAR}-04-01` : `${YEAR}-04-01`);
  const [to, setTo] = useState(halfYearly ? `${YEAR}-09-30` : `${YEAR + 1}-03-31`);
  const [data, setData] = useState<ReturnData | null>(null);
  const [loading, setLoading] = useState(false);

  const title = halfYearly ? 'Form 21 — Half-Yearly Return' : 'Form 22 — Annual Return';

  const load = useCallback(async (f: string, t: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/periodic-return?from=${f}&to=${t}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load return data');
      setData(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(from, to);
  }, [from, to, load]);

  const items = data
    ? [
        { label: 'Workers on roll — start', value: data.headStart },
        { label: 'Workers on roll — end', value: data.headEnd },
        { label: 'Joined in period', value: data.joined },
        { label: 'Exited in period', value: data.exited },
        { label: 'Man-days worked', value: data.manDaysWorked },
        { label: 'Leave days availed', value: data.leaveDaysAvailed },
        { label: 'Overtime hours', value: data.overtimeHours },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title={title}
        description={`Aggregate figures for the ${halfYearly ? 'half-yearly' : 'annual'} return over the chosen period.`}
      />

      <Alert tone="info">
        Data register — the prescribed Form {halfYearly ? '21' : '22'} layout (fields per the state's factory rules) is pending a format spec.
      </Alert>

      <SectionCard title="Period">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>From</div>
            <input type="date" className="form-control" value={from} onChange={(e: { target: { value: string } }) => setFrom(e.target.value)} />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>To</div>
            <input type="date" className="form-control" value={to} onChange={(e: { target: { value: string } }) => setTo(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            {(halfYearly
              ? [{ label: 'Apr–Sep', f: `${YEAR}-04-01`, t: `${YEAR}-09-30` }, { label: 'Oct–Mar', f: `${YEAR}-10-01`, t: `${YEAR + 1}-03-31` }]
              : [{ label: `FY ${YEAR}–${(YEAR + 1) % 100}`, f: `${YEAR}-04-01`, t: `${YEAR + 1}-03-31` }, { label: `CY ${YEAR}`, f: `${YEAR}-01-01`, t: `${YEAR}-12-31` }]
            ).map((p) => (
              <button
                key={p.label}
                className="rounded-full border px-3 py-1 text-xs font-medium"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
                onClick={() => { setFrom(p.f); setTo(p.t); }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard title={`Return Figures — ${data?.period.from ?? ''} → ${data?.period.to ?? ''}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !data ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No data for this period.</p>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((i) => (
              <div key={i.label} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>{i.label}</dt>
                <dd className="mt-1 text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{i.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </SectionCard>
    </div>
  );
}
