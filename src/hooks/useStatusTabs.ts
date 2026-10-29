'use client';

import { useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { StatusPillItem } from '@/components/ui/StatusPillTabs';
import { statusTone } from '@/components/ui/StatusBadge';

type PillTone = NonNullable<StatusPillItem['tone']>;

export interface StatusTabsOptions {
  /**
   * The entity's known statuses in lifecycle order. Listed even at count 0, so
   * the tab set doesn't jump around as data changes and an empty queue still
   * shows what states exist.
   */
  statuses?: string[];
  /** Display label per status; anything missing is humanised ("pending_hr" -> "Pending HR"). */
  labels?: Record<string, string>;
  /** Pill tone per status; anything missing follows statusTone(), the same mapping StatusBadge uses. */
  tones?: Record<string, PillTone>;
  /** Label of the catch-all tab. */
  allLabel?: string;
  /** Statuses present in the data but missing from `statuses` still get a tab (default true). */
  includeUnknown?: boolean;
  /** Initially selected status; '' = All. */
  initial?: string;
  /** Drop the catch-all tab (for queues that are only ever viewed per state). */
  hideAll?: boolean;
  /** Omit the count badges — for a server-paged table where per-status counts aren't available. */
  hideCounts?: boolean;
  /**
   * Counts that came from the server, for a table too large to load in one
   * fetch. When set, the hook does NOT filter `rows` itself — the caller sends
   * `value` to the API as `status` and renders what comes back.
   */
  serverCounts?: Record<string, number>;
}

const UPPER = new Set(['hr', 'rm', 'ot', 'od', 'wfh', 'pf', 'esi', 'pt', 'tds', 'lwf', 'lop', 'lom', 'jd', 'ess', 'gst', 'id', 'kyc', 'fnf', 'pms', 'ctc']);

/** "pending_hr" / "PENDING-HR" -> "Pending HR", "written_off" -> "Written Off". */
export function humanizeStatus(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => (UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

function pillTone(status: string, tones?: Record<string, PillTone>): PillTone {
  const explicit = tones?.[status];
  if (explicit) return explicit;
  const t = statusTone(status);
  return t === 'success' ? 'success' : t === 'warning' ? 'warning' : t === 'danger' ? 'danger' : t === 'neutral' ? 'neutral' : 'default';
}

/**
 * Status filter tabs that match what the table really contains: one tab per
 * status (with a live count), an "All" tab, and the rows filtered to the
 * selected one. Pair with <StatusFilterTabs tabs={…} />.
 *
 *   const tabs = useStatusTabs(rows, (r) => r.status, { statuses: ['pending', 'approved', 'rejected'] });
 *   <StatusFilterTabs tabs={tabs} />
 *   <DataTable data={tabs.filtered} … />
 *
 * Matching is case-insensitive ('PENDING' and 'pending' are one tab).
 */
export function useStatusTabs<T>(rows: T[], getStatus: (row: T) => string | null | undefined, options: StatusTabsOptions = {}) {
  const { statuses = [], labels, tones, allLabel = 'All', includeUnknown = true, initial = '', hideAll = false, hideCounts = false, serverCounts } = options;
  // Remembered across navigation; keyed by the tab set + initial so a deep link with a different initial gets its own slot.
  const [value, setValue] = usePersistedState('tabs:' + statuses.join('|') + ':' + initial, norm(initial));

  const counts = useMemo(() => {
    if (serverCounts) return Object.fromEntries(Object.entries(serverCounts).map(([k, v]) => [norm(k), v]));
    const c: Record<string, number> = {};
    for (const r of rows) {
      const s = norm(getStatus(r));
      if (s) c[s] = (c[s] ?? 0) + 1;
    }
    return c;
  }, [rows, getStatus, serverCounts]);

  const items = useMemo<StatusPillItem[]>(() => {
    const known = statuses.map(norm);
    const extra = includeUnknown ? Object.keys(counts).filter((s) => !known.includes(s)) : [];
    const total = serverCounts
      ? Object.values(counts).reduce((a, b) => a + b, 0)
      : rows.length;
    const originalCase = (s: string) => statuses.find((x) => norm(x) === s) ?? s;
    const tabs: StatusPillItem[] = [...known, ...extra].map((s) => ({
      value: s,
      label: labels?.[s] ?? labels?.[originalCase(s)] ?? humanizeStatus(s),
      count: hideCounts ? undefined : counts[s] ?? 0,
      tone: pillTone(s, tones),
    }));
    return hideAll ? tabs : [{ value: '', label: allLabel, count: hideCounts ? undefined : total }, ...tabs];
  }, [statuses, includeUnknown, counts, serverCounts, rows.length, labels, tones, allLabel, hideAll, hideCounts]);

  const filtered = useMemo(
    () => (serverCounts || !value ? rows : rows.filter((r) => norm(getStatus(r)) === value)),
    [rows, value, getStatus, serverCounts],
  );

  const set = useCallback((v: string) => setValue(norm(v)), []);

  return { items, value, setValue: set, filtered, counts };
}

export type StatusTabsState = ReturnType<typeof useStatusTabs>;
