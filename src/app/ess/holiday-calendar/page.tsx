/**
 * Employee Self Service — Holiday Calendar. Read-only, company-wide,
 * non-sensitive: any authenticated employee may view it.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { KPICard, KPIGrid, PageHeader, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone } from '@/components/ui';

interface Holiday {
  id: number;
  date: string;
  name: string;
  holidayType: string;
  description: string | null;
}

interface YearlyLeaveEntry {
  id: number;
  date: string;
  name: string;
  description: string | null;
}

const TYPE_TONE: Record<string, BadgeTone> = {
  COMPANY: 'info',
  FESTIVAL: 'warning',
  GOVERNMENT: 'success',
  OTHER: 'neutral',
};

function weekday(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
}

function fullDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export default function EssHolidayCalendarPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [yearlyLeave, setYearlyLeave] = useState<YearlyLeaveEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/my-holidays?year=${year}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load holidays');
      }
      const json = await res.json();
      setHolidays(json.holidays ?? []);
      setYearlyLeave(json.yearlyLeave ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load holidays');
    } finally {
      setLoading(false);
    }
  }, [year, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const upcomingCount = holidays.filter((h) => new Date(h.date) >= new Date(new Date().toISOString().slice(0, 10))).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="Holiday Calendar"
        description="Company-declared holidays and the yearly leave calendar."
        actions={
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="form-control w-24"
            aria-label="Year"
          />
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <>
          <KPIGrid columns={2}>
            <KPICard label={`Total Holidays (${year})`} value={holidays.length} tone="accent" />
            <KPICard label="Upcoming" value={upcomingCount} tone="info" />
          </KPIGrid>

          <SectionCard title="Declared Holidays" count={holidays.length} flush>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Day</th>
                  <th className="px-4 py-2">Occasion</th>
                  <th className="px-4 py-2">Type</th>
                </tr>
              </thead>
              <tbody>
                {holidays.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No holidays declared for {year}.</td></tr>
                )}
                {holidays.map((h, i) => (
                  <tr key={h.id} className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <td className="px-4 py-2 font-medium">{fullDate(h.date)}</td>
                    <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{weekday(h.date)}</td>
                    <td className="px-4 py-2">{h.name}</td>
                    <td className="px-4 py-2">
                      <StatusBadge tone={TYPE_TONE[h.holidayType] ?? 'neutral'}>{h.holidayType}</StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>

          {yearlyLeave.length > 0 && (
            <SectionCard title="Yearly Leave Calendar" count={yearlyLeave.length} flush>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2">Day</th>
                    <th className="px-4 py-2">Leave</th>
                  </tr>
                </thead>
                <tbody>
                  {yearlyLeave.map((y, i) => (
                    <tr key={y.id} className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2 font-medium">{fullDate(y.date)}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{weekday(y.date)}</td>
                      <td className="px-4 py-2">{y.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
