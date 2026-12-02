/**
 * Pure helpers for the Admin Revoke of approved Mis-punch / WFH / On-Duty
 * requests (src/lib/approvalRevoke.ts). No database access.
 *
 * Each approve route stamps the DailyAttendance rows it writes with a remark
 * that starts with the request's own prefix. A revoke only puts back a day
 * that still carries that stamp: a day rewritten since (a later HR edit, a
 * mis-punch correction on a WFH day, the device sync replacing the row) is no
 * longer the approval's doing, so there is nothing of the approval left on it
 * to undo — and putting it back would clobber the later decision.
 */

export type RevokeKind = 'mispunch' | 'wfh' | 'onDuty';

/** The start of the remark each approve route writes (see its upsert call). */
export function approvalRemarkPrefix(kind: RevokeKind, requestId: number): string {
  switch (kind) {
    case 'mispunch':
      return `Mispunch correction #${requestId}:`;
    case 'wfh':
      return `Work From Home request #${requestId}:`;
    case 'onDuty':
      return `On-Duty request #${requestId}:`;
  }
}

/** Whether the day still holds what this request's approval wrote. */
export function dayOwnedBy(row: { remarks: string | null } | null | undefined, kind: RevokeKind, requestId: number): boolean {
  return !!row?.remarks && row.remarks.startsWith(approvalRemarkPrefix(kind, requestId));
}

/** Remark for a day put back by a revoke (DailyAttendance.remarks is 500 characters). */
export function revokedDayRemark(label: string, requestId: number, reason: string): string {
  return `${label} #${requestId} revoked by Admin: ${reason}`.slice(0, 500);
}

/** Distinct calendar months of `dates`, as the WFH / On-Duty approve routes refresh them. */
export function calendarMonthsOf(dates: Date[]): { year: number; month: number }[] {
  const seen = new Set<string>();
  const out: { year: number; month: number }[] = [];
  for (const d of dates) {
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const key = `${year}-${month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ year, month });
  }
  return out;
}
