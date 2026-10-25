/**
 * HR Overview → Attrition (was /dashboard/attrition)
 *
 * Reads the attrition slice of GET /api/dashboard/overview rather than
 * counting employees client-side, so the rate here and the rate on the home
 * dashboard are the same number computed once on the server. That slice is a
 * fixed trailing-12-month window (so the month focus stays a local control);
 * the org filters are passed through, so exits and headcount cover only the
 * matching employees.
 */

'use client';

import { chartDrill } from '@/components/dashboard/drill/DrillDialog';
import { HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useState } from 'react';
import { CalendarX, TrendingDown, UserMinus, Users } from 'lucide-react';
import { Alert, EmptyState, SearchableSelect, SectionCard, Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import { orgQuery } from '@/components/dashboard/filters/useDashboardFilters';
import { ReportBarChart, ReportLineChart } from '@/components/ui/ReportCharts';

interface AttritionPayload {
  headcount: { total: number };
  attrition: {
    months: Array<{ label: string; exits: number }>;
    totalExits12m: number;
    rate: number;
    /** Added later — absent on an older payload. */
    joins12m?: number;
    openingHeadcount?: number;
    averageHeadcount?: number;
  };
}

const DANGER = '#f43f5e';
const MUTED = '#cbd5e1';

export function AttritionSection({ filters }: DashboardSectionProps) {
  const [data, setData] = useState<AttritionPayload | null>(null);
  // Month-wise filter: '' = all trailing-12 months, else one of their labels.
  const [selMonth, setSelMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const oq = orgQuery(filters);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/overview${oq ? `?${oq}` : ''}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load attrition');
    } finally {
      setLoading(false);
    }
  }, [oq]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const { attrition, headcount } = data ?? { attrition: { months: [], totalExits12m: 0, rate: 0 }, headcount: { total: 0 } };
  const hasExits = attrition.months.some((m) => m.exits > 0);
  const worst = [...attrition.months].sort((a, b) => b.exits - a.exits)[0];
  const avgPerMonth = attrition.totalExits12m / 12;
  // The selected month inside the trailing-12 window — exits for it come
  // straight from the same series the charts draw.
  const sel = attrition.months.find((m) => m.label === selMonth) ?? null;
  const selShare = sel && attrition.totalExits12m > 0 ? Math.round((sel.exits / attrition.totalExits12m) * 100) : 0;

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={['unit', 'department', 'shift', 'employee']} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {sel ? `Exit records for ${sel.label}` : 'Exit records over the last 12 months (rolling window, as of today)'}
        </p>
        <div className="w-44">
          <SearchableSelect
            value={selMonth}
            options={attrition.months.map((m) => ({ value: m.label, label: m.label }))}
            onChange={(v) => setSelMonth(v === '' ? '' : String(v))}
            placeholder="All months"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error || !data ? (
        <Alert tone="danger">{error ?? 'No data returned.'}</Alert>
      ) : (
        <>

      <HideableKpiRow
        drill={chartDrill('', attrition.months, [{ key: 'label', label: 'Month' }, { key: 'exits', label: 'Exits', align: 'right' }], { fullPageHref: '/employees/separation/exit-interview', fullPageLabel: 'Open Exit Interviews' })}
        className="mb-0"
        items={[
          {
            id: 'rate',
            label: 'Attrition Rate (12 mo)',
            value: hasExits ? `${attrition.rate}%` : '—',
            icon: TrendingDown,
            subtext:
              attrition.averageHeadcount != null
                ? `Exits ÷ avg headcount (${attrition.averageHeadcount})`
                : 'Exits vs headcount today',
          },
          {
            id: 'exits',
            label: sel ? `Exits — ${sel.label}` : 'Total Exits',
            value: sel ? sel.exits : attrition.totalExits12m,
            icon: UserMinus,
            subtext: sel
              ? `${selShare}% of the trailing 12-month exits`
              : 'Last 12 months',
          },
          {
            id: 'avg',
            label: 'Average per Month',
            value: hasExits ? avgPerMonth.toFixed(1) : '—',
            icon: CalendarX,
            subtext: sel
              ? `${sel.exits} in ${sel.label} vs ${avgPerMonth.toFixed(1)}/mo average`
              : hasExits ? 'Total exits ÷ 12 months' : 'No exits recorded',
          },
          {
            id: 'headcount',
            label: 'Current Headcount',
            value: headcount.total,
            icon: Users,
            subtext:
              attrition.openingHeadcount != null
                ? `Active today · ${attrition.openingHeadcount} a year ago (est.)`
                : 'Denominator for the rate',
          },
        ]}
      />

      {!hasExits ? (
        <SectionCard>
          <EmptyState
            title="No exit records in the last 12 months"
            description="Charts appear once exit interviews are recorded."
          />
        </SectionCard>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <HideableChartCard
            title="Exit Trend"
            subtitle="Exits per month · last 12 months"
            className="mb-0"
          >
            <ReportLineChart
              data={attrition.months}
              xKey="label"
              yKey="exits"
              color={DANGER}
              seriesName="Exits"
            />
          </HideableChartCard>

          <HideableChartCard
            title="Exits by Month"
            subtitle={
              sel
                ? `${sel.label} highlighted — click a bar to change month, click it again to clear`
                : `${worst ? `Peak: ${worst.label} (${worst.exits}) · ` : ''}click a bar to filter that month`
            }
            className="mb-0"
          >
            <ReportBarChart
              data={attrition.months.map((m) => ({
                ...m,
                _c: selMonth === '' || m.label === selMonth ? DANGER : MUTED,
              }))}
              xKey="label"
              yKey="exits"
              color={DANGER}
              colorKey="_c"
              seriesName="Exits"
              onBarClick={(row) => {
                const label = String((row as { label?: unknown }).label ?? '');
                setSelMonth(label === selMonth ? '' : label);
              }}
            />
          </HideableChartCard>
        </div>
      )}
        </>
      )}
    </div>
  );
}
