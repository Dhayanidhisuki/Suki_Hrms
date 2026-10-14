'use client';

import { StatusPillTabs } from './StatusPillTabs';
import type { StatusTabsState } from '@/hooks/useStatusTabs';

/**
 * The pill row for useStatusTabs() — one tab per status the table actually
 * has, with counts. Keeps every status-filtered table's tabs looking and
 * behaving the same.
 */
export function StatusFilterTabs({ tabs, className = 'mb-3', idPrefix }: { tabs: StatusTabsState; className?: string; idPrefix?: string }) {
  return <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} className={className} idPrefix={idPrefix} />;
}
