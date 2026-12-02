/**
 * LOM of one saved day as payroll will take it: the approved minutes once
 * decided (rejected = none), else the calculated figure. The same rule as the
 * Daily Attendance table; used by Monthly Attendance and the bulk upload.
 */

import { computeLomMinutes } from '@/lib/attendanceCalc';
import { isLomWaived } from '@/lib/lomStatus';

type Shift = Parameters<typeof computeLomMinutes>[2];
type Config = Parameters<typeof computeLomMinutes>[3];

export interface LomDay {
  lateMinutes: number;
  earlyOutMinutes: number;
  workingMinutes: number;
  lomApprovalStatus: string | null;
  lomApprovedMinutes: number | null;
}

export function dayLomMinutes(
  d: LomDay,
  shift: Shift,
  config: Config,
  permissionMinutes: number,
  /** The day's approved permission times; one inside the late window means no grace. */
  permissionWindows: Array<{ from: number; to: number }> | null = null,
): number {
  if (isLomWaived(d.lomApprovalStatus)) return 0; // rejected, or approval revoked by an Admin
  const calculated = computeLomMinutes(d.lateMinutes, d.earlyOutMinutes, shift, config, permissionMinutes, d.workingMinutes, permissionWindows);
  return d.lomApprovalStatus === 'approved' ? d.lomApprovedMinutes ?? calculated : calculated;
}
