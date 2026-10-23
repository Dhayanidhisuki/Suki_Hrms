/**
 * Comp-Off leave applications keep the day that was worked in their reason as
 * "Worked on YYYY-MM-DD" (see essLeavePayload.ts). HR leave tables use this to
 * show that day beside the From/To dates of the leave being taken.
 */

import type { Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { workedDateFromReason } from '@/lib/essLeavePayload';

type CompOffRow = { reason: string | null; leaveMaster: { code: string } };

/** The worked day (YYYY-MM-DD) for a Comp-Off application, else null. */
export function compOffWorkedOn(row: CompOffRow): string | null {
  return row.leaveMaster.code === 'COMPOFF' ? workedDateFromReason(row.reason) : null;
}

/**
 * A "Worked On" column, or [] when none of the rows is a Comp-Off with a worked
 * day — most queues have none, and an all-dash column is noise. Spread it into a
 * columns array: `...workedOnColumns(rows)`.
 */
export function workedOnColumns<T extends CompOffRow>(rows: T[]): Column<T>[] {
  if (!rows.some((r) => compOffWorkedOn(r))) return [];
  return [
    {
      key: 'workedOn',
      label: 'Worked On',
      render: (r: T) => {
        const worked = compOffWorkedOn(r);
        return worked ? formatDate(worked) : '—';
      },
    },
  ];
}
