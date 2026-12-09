/**
 * The one OD line shown under an employee's Daily Attendance row when they
 * took a live On-Duty that day (src/lib/liveOnDuty.ts). Employees without OD
 * get no line at all.
 */
import { Briefcase } from 'lucide-react';
import { LIVE_OD_ENDED_LABEL, LIVE_OD_STATE_LABEL, liveOdState, liveOdStripStyle, odDuration, odHm } from '@/lib/liveOdDisplay';

export type LiveOdRow = {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  date: string;
  odOutAt: string | null;
  odInAt: string | null;
  endedBy: string | null;
  onNow: boolean;
  status: string;
  location: string;
  purpose: string;
  isOthers: boolean;
  // Location proof (Today's OD API) — see LiveOdProof.
  siteName?: string | null;
  startLat?: number | null;
  startLng?: number | null;
  endLat?: number | null;
  endLng?: number | null;
  startGeo?: string | null;
  startDistanceM?: number | null;
  endGeo?: string | null;
  endDistanceM?: number | null;
};

/** Live ODs of one date, keyed by employee. */
export function groupLiveOds(rows: LiveOdRow[]): Map<number, LiveOdRow[]> {
  const map = new Map<number, LiveOdRow[]>();
  for (const r of rows) {
    const list = map.get(r.employeeId) ?? [];
    list.push(r);
    map.set(r.employeeId, list);
  }
  return map;
}

export function LiveOdLines({ ods }: { ods: LiveOdRow[] }) {
  return (
    <div className="space-y-1">
      {ods.map((od) => {
        const st = liveOdState(od.status);
        const timeStyle = st === 'rejected' ? { textDecoration: 'line-through' } : undefined;
        return (
          <div
            key={od.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-3 py-1.5 text-xs"
            style={liveOdStripStyle(st)}
          >
            <Briefcase size={14} aria-hidden="true" />
            <span>OD out <strong style={timeStyle}>{odHm(od.odOutAt)}</strong></span>
            <span>OD in <strong style={timeStyle}>{od.onNow ? '—' : odHm(od.odInAt)}</strong></span>
            <span>{od.location}{od.isOthers ? ' (any location)' : ''}</span>
            <span style={{ opacity: 0.85 }}>{od.purpose}</span>
            <span className="ml-auto font-semibold">
              {od.onNow ? 'On OD now · ' : ''}
              {LIVE_OD_STATE_LABEL[st]}
              {st === 'approved' && od.odInAt ? ` · ${odDuration(od.odOutAt, od.odInAt)}` : ''}
              {!od.onNow && od.endedBy && od.endedBy !== 'employee' ? ` · ${LIVE_OD_ENDED_LABEL[od.endedBy] ?? ''}` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}
