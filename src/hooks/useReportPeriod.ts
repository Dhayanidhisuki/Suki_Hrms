'use client';

/**
 * Holds a report page's Monthly / Weekly / Day choice, remembered per page for
 * the browser tab (same as the month used to be), plus the derived query
 * string and label.
 *
 *   const { period, setPeriod, query, label, isRange } = useReportPeriod();
 *   fetch(`/api/reports/x?${query}`)
 *   <PeriodFilter value={period} onChange={setPeriod} />
 */

import { useMemo } from 'react';
import { usePersistedState } from './usePersistedState';
import {
  defaultPeriod,
  isReportPeriod,
  periodFileTag,
  periodLabel,
  periodQuery,
  periodRange,
  type PeriodMode,
  type ReportPeriod,
} from '@/lib/reportPeriod';

export function useReportPeriod(initialMode: PeriodMode = 'month', allowed?: PeriodMode[]) {
  const [stored, setPeriod] = usePersistedState<ReportPeriod>('period', defaultPeriod(initialMode));
  // An old or hand-edited sessionStorage value, or a mode this page doesn't allow, falls back to the default.
  const period = isReportPeriod(stored) && (!allowed || allowed.includes(stored.mode)) ? stored : defaultPeriod(initialMode);
  return useMemo(() => {
    const { from, to } = periodRange(period);
    return {
      period,
      setPeriod,
      query: periodQuery(period),
      label: periodLabel(period),
      fileTag: periodFileTag(period),
      isRange: period.mode !== 'month',
      from,
      to,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.mode, period.year, period.month, period.date, setPeriod]);
}
