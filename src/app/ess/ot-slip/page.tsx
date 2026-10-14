/**
 * Employee Self Service — My OT (360 view). An employee sees only their own
 * overtime; a team lead sees their own and their direct reports'. Every day
 * shows OT start / end, OT Raw and OT Pay minutes and where it stands:
 * Approved (green), Hold (orange), Declined (red). Data and scoping come from
 * /api/reports/attendance/overtime — the same source the OT report uses.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { EmptyState, PageHeader, SearchableSelect, SectionCard, Spinner, useToast } from '@/components/ui';
import OtDetail360, { type OtPerson, type OtViewer } from '@/components/reports/OtDetail360';

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => {
  const y = new Date().getFullYear() - 2 + i;
  return { value: y, label: String(y) };
});

function monthLabel(year: number, month: number) {
  return `${new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })} ${year}`;
}

export default function OTSlipPage() {
  const [rows, setRows] = useState<OtPerson[]>([]);
  const [viewer, setViewer] = useState<OtViewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const toast = useToast();

  const fetchOT = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/overtime?year=${year}&month=${month}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load your overtime');
      }
      const json = await res.json();
      setRows(json.rows ?? []);
      setViewer(json.viewer ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load your overtime');
      setRows([]);
      setViewer(null);
    } finally {
      setLoading(false);
    }
  }, [month, year, toast]);

  useEffect(() => {
    void fetchOT();
  }, [fetchOT]);

  const hasAnyOt = rows.some((r) => r.dailyBreakdown.length > 0);
  const ownRow = rows.find((r) => r.id === viewer?.ownEmployeeId);
  const notEligible = viewer?.scope === 'self' && ownRow != null && !ownRow.overtimeAllowed;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My OT"
        description={
          viewer?.scope === 'team'
            ? 'Your overtime and your team members’ — OT worked, OT pay, and whether each day is approved, on hold or declined.'
            : 'Your overtime day by day — OT worked, OT pay, and whether each day is approved, on hold or declined.'
        }
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setMonth(Number(v));
                }}
                placeholder="Month"
              />
            </div>
            <div className="w-28">
              <SearchableSelect
                value={year}
                options={YEAR_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setYear(Number(v));
                }}
                placeholder="Year"
              />
            </div>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : !viewer || !hasAnyOt ? (
        <SectionCard>
          <EmptyState
            title={notEligible ? 'You are not eligible for OT.' : `No overtime for ${monthLabel(year, month)}.`}
            description={notEligible ? 'Overtime is not calculated for your role. Contact HR if this looks wrong.' : undefined}
          />
        </SectionCard>
      ) : (
        <OtDetail360 rows={rows} viewer={viewer} periodLabel={monthLabel(year, month)} />
      )}
    </div>
  );
}
