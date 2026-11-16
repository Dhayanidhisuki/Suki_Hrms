'use client';

/**
 * An applicant's draft salary and its negotiation history
 * (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 2). Used from an
 * interview round (pass `interviewScheduleId` — editable only on rounds that
 * allow salary negotiation) and from the offer (re-negotiation).
 */

import { useCallback, useEffect, useState } from 'react';
import SalaryBreakdownEditor from './SalaryBreakdownEditor';

interface LogRow {
  id: number;
  createdAt: string;
  stage: string;
  action: string;
  grossBefore: number | null;
  grossAfter: number;
  annualCtcBefore: number | null;
  annualCtcAfter: number;
  before: { name: string; amount: number }[];
  after: { name: string; amount: number }[];
  remarks: string | null;
  changedBy: string | null;
}

const ACTION: Record<string, string> = {
  INITIAL: 'Copied from opening',
  RESPLIT: 'Gross re-split',
  ADJUST_OTHERS: 'Component — others adjusted',
  CHANGE_GROSS: 'Component — gross changed',
};
const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

/** "HRA 6,000 → 7,500 · Basic 12,000 → 11,250" — only the components that moved. */
function changes(r: LogRow): string {
  const before = new Map(r.before.map((b) => [b.name, b.amount]));
  return r.after
    .filter((a) => before.get(a.name) !== a.amount)
    .map((a) => `${a.name} ${before.has(a.name) ? inr(before.get(a.name)) : '—'} → ${inr(a.amount)}`)
    .join(' · ');
}

export function NegotiationHistory({ url, refreshKey = 0 }: { url: string; refreshKey?: number }) {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: LogRow[] }) => alive && setRows(j.data ?? []))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [url, refreshKey]);

  if (!rows) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading history…</p>;
  if (rows.length === 0) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No salary changes yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
      <table className="w-full text-xs">
        <thead style={{ backgroundColor: 'var(--surface-muted, var(--bg-secondary))' }}>
          <tr>
            {['When', 'Stage', 'Change', 'Gross', 'Annual CTC', 'By', 'Remarks'].map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t align-top" style={{ borderColor: 'var(--border-main)' }}>
              <td className="whitespace-nowrap px-3 py-2">{new Date(r.createdAt).toLocaleString()}</td>
              <td className="px-3 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{r.stage}</td>
              <td className="px-3 py-2">
                <span className="block" style={{ color: 'var(--text-primary)' }}>{ACTION[r.action] ?? r.action}</span>
                {r.action !== 'INITIAL' && <span className="block" style={{ color: 'var(--text-muted)' }}>{changes(r) || 'No component changed'}</span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.grossBefore != null && r.grossBefore !== r.grossAfter ? `${inr(r.grossBefore)} → ` : ''}{inr(r.grossAfter)}</td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.annualCtcBefore != null && r.annualCtcBefore !== r.annualCtcAfter ? `${inr(r.annualCtcBefore)} → ` : ''}{inr(r.annualCtcAfter)}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.changedBy ?? '—'}</td>
              <td className="px-3 py-2">{r.remarks ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CandidateSalaryPanel({ candidateId, interviewScheduleId }: { candidateId: number; interviewScheduleId?: number | null }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Draft salary</h3>
        <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          This applicant&apos;s own salary — changing it never changes the job opening. The offer goes out at this CTC.
        </p>
        <SalaryBreakdownEditor
          endpoint={`/api/recruitment/candidates/${candidateId}/salary`}
          query={interviewScheduleId ? `?interviewScheduleId=${interviewScheduleId}` : ''}
          askRemarks
          onChange={bump}
        />
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Negotiation history</h3>
        <NegotiationHistory url={`/api/recruitment/candidates/${candidateId}/salary/log${interviewScheduleId ? `?interviewScheduleId=${interviewScheduleId}` : ''}`} refreshKey={refreshKey} />
      </div>
    </div>
  );
}
