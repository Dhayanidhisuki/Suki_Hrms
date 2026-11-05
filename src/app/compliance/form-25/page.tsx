/**
 * Compliance > Form 25 — Muster Roll. Per-employee daily register grid for
 * a month over /api/compliance/form-25 — day cells carry status + hours
 * worked (incl. approved OT), plus shift window and day/hour totals per
 * the statutory register layout. Print-friendly; CSV export available.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { usePersistedState } from '@/hooks/usePersistedState';

interface DayCell { status: string; hours: number; startTime: string | null; endTime: string | null; restMinutes: number | null }
interface MusterRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  workCommences: string | null;
  restIntervalMinutes: number | null;
  workEnds: string | null;
  days: Record<number, DayCell | null>;
  totals: { daysWorked: number; hoursWorked: number; present: number; absent: number; leave: number };
}

const now = new Date();

const STATUS_SHORT: Record<string, string> = {
  present: 'P', onduty: 'P', absent: 'A', leave: 'L', holiday: 'H', weeklyoff: 'W', halfday: '½P', lop: 'LOP',
};

export default function Form25Page() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', now.getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', now.getUTCMonth() + 1);
  const [rows, setRows] = useState<MusterRow[]>([]);
  const [dayCount, setDayCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (y: number, m: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/form-25?year=${y}&month=${m}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load muster roll');
      setRows(j.rows ?? []);
      setDayCount(j.dayCount ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => void load(year, month));
  }, [year, month, load]);

  const monthOptions = useMemo(
    () => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((n, i) => ({ label: n, value: i + 1 })),
    []
  );
  const yearOptions = useMemo(() => [now.getUTCFullYear(), now.getUTCFullYear() - 1].map((y) => ({ label: `${y}`, value: y })), []);

  const border = { borderColor: 'var(--border-main)' };
  const headBg = { ...border, backgroundColor: 'var(--bg-subtle)' };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 25 — Muster Roll"
        description="Daily attendance register per employee — status + hours worked (incl. OT) per day, shift window, totals. P = present/on-duty, A = absent, L = leave, H/W = holiday/week-off."
      />

      <SectionCard title="Month" actions={
        <>
          <PreviewButton source={`/api/compliance/form-25?year=${year}&month=${month}&format=csv`} title={`Form 25 — Muster Roll · ${month}/${year}`} fileName={`form-25-${year}-${month}.csv`} />
          <Button variant="secondary" size="sm" onClick={() => downloadUrl(`/api/compliance/form-25?year=${year}&month=${month}&format=csv`)} leftIcon={<Icon name="export" size={14} />}>
            Export CSV
          </Button>
        </>
      }>
        <div className="flex flex-wrap gap-3 print:hidden">
          <div className="w-40"><SearchableSelect options={monthOptions} value={month} onChange={(v) => setMonth(Number(v))} /></div>
          <div className="w-40"><SearchableSelect options={yearOptions} value={year} onChange={(v) => setYear(Number(v))} /></div>
        </div>
      </SectionCard>

      <SectionCard title={`Muster Roll — ${monthOptions[month - 1]?.label} ${year}`} flush>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No attendance for this month.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 border px-2 py-1 text-left" style={headBg}>Employee</th>
                  <th className="border px-1 py-1 text-center whitespace-nowrap" style={headBg}>Shift In</th>
                  <th className="border px-1 py-1 text-center whitespace-nowrap" style={headBg}>Shift Out</th>
                  {[...Array(dayCount)].map((_, i) => (
                    <th key={i} className="border px-1 py-1 text-center" style={headBg}>{i + 1}</th>
                  ))}
                  <th className="border px-2 py-1 text-center whitespace-nowrap" style={headBg}>Days</th>
                  <th className="border px-2 py-1 text-center whitespace-nowrap" style={headBg}>Hours</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="sticky left-0 border px-2 py-1" style={{ ...border, backgroundColor: 'var(--bg-card)' }}>
                      <span className="font-mono text-[10px]">{r.employeeCode}</span> {r.employeeName}
                    </td>
                    <td className="border px-1 py-1 text-center whitespace-nowrap" style={border}>{r.workCommences ?? '—'}</td>
                    <td className="border px-1 py-1 text-center whitespace-nowrap" style={border}>{r.workEnds ?? '—'}</td>
                    {[...Array(dayCount)].map((_, i) => {
                      const c = r.days[i + 1];
                      return (
                        <td key={i} className="border px-1 py-1 text-center" style={{ ...border, color: 'var(--text-secondary)' }}>
                          <div>{c ? STATUS_SHORT[c.status] ?? '·' : ''}</div>
                          {c && c.hours > 0 && <div className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{c.hours}h</div>}
                        </td>
                      );
                    })}
                    <td className="border px-2 py-1 text-center font-semibold" style={border}>{r.totals.daysWorked}</td>
                    <td className="border px-2 py-1 text-center font-semibold" style={border}>{r.totals.hoursWorked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
