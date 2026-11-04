'use client';

/**
 * Bits shared by the two petrol-claim screens — the employee's own list on
 * ESS > My Benefits and HR's queue on Workforce > Benefits — so a claim and
 * its days read the same on both sides.
 */

import { Paperclip } from 'lucide-react';
import { PreviewButton, StatusBadge, type BadgeTone } from '@/components/ui';
import Checkbox from '@/components/ui/Checkbox';

export interface PetrolClaimDay {
  id: number;
  travelDate: string;
  km: number;
  eligibleAmount: number;
  approvedAmount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejectionReason: string | null;
}

export interface PetrolClaim {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  employeeName: string;
  vehicleType: 'BIKE' | 'CAR' | string;
  ratePerKm: number;
  dayCount: number;
  totalKm: number;
  eligibleAmount: number;
  approvedAmount: number;
  status: 'PENDING' | 'APPROVED' | 'PARTIAL' | 'REJECTED' | string;
  remarks: string | null;
  attachment: { url: string; name: string | null; type: string | null; size: number | null } | null;
  decidedAt: string | null;
  createdAt: string;
  fromDate: string | null;
  toDate: string | null;
  days: PetrolClaimDay[];
}

export const CLAIM_STATUS_TONE: Record<string, BadgeTone> = {
  PENDING: 'warning',
  APPROVED: 'success',
  PARTIAL: 'info',
  REJECTED: 'danger',
};
export const CLAIM_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  PARTIAL: 'Partly approved',
  REJECTED: 'Rejected',
};

export const money = (v: number) => v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
export const vehicleLabel = (v: string) => (v === 'CAR' ? 'Car' : v === 'BIKE' ? 'Bike' : v);

/** "05 Oct – 09 Oct 2026 · 5 days" — the one-line summary of what a claim covers. */
export function claimRangeLabel(c: PetrolClaim): string {
  const days = `${c.dayCount} ${c.dayCount === 1 ? 'day' : 'days'}`;
  if (!c.fromDate) return days;
  if (!c.toDate || c.fromDate === c.toDate) return `${fmtDate(c.fromDate)} · ${days}`;
  return `${fmtDate(c.fromDate)} – ${fmtDate(c.toDate)} · ${days}`;
}

export function ClaimStatusBadge({ status, title }: { status: string; title?: string }) {
  return (
    <StatusBadge tone={CLAIM_STATUS_TONE[status] ?? 'neutral'} dot title={title}>
      {CLAIM_STATUS_LABEL[status] ?? status}
    </StatusBadge>
  );
}

export function AttachmentLink({ attachment }: { attachment: PetrolClaim['attachment'] }) {
  if (!attachment) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No bill attached</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <PreviewButton variant="icon" source={attachment.url} title={attachment.name ?? 'Petrol bill'} fileName={attachment.name ?? undefined} />
      <a
        href={attachment.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex max-w-[14rem] items-center gap-1 text-xs font-medium hover:underline"
        style={{ color: 'var(--primary)' }}
        title={attachment.name ?? 'Attachment'}
      >
        <Paperclip className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{attachment.name ?? 'Attachment'}</span>
      </a>
    </span>
  );
}

/**
 * The days inside one claim. With `selected`/`onToggle` (HR), pending days
 * get a checkbox for the multi-select decision; decided days show their
 * outcome and, for a rejection, the reason.
 */
export function ClaimDaysTable({
  claim,
  selected,
  onToggle,
  onToggleAll,
}: {
  claim: PetrolClaim;
  selected?: Set<number>;
  onToggle?: (dayId: number) => void;
  onToggleAll?: (dayIds: number[], select: boolean) => void;
}) {
  const selectable = Boolean(selected && onToggle);
  const pendingIds = claim.days.filter((d) => d.status === 'PENDING').map((d) => d.id);
  const allPendingSelected = pendingIds.length > 0 && pendingIds.every((id) => selected?.has(id));
  const somePendingSelected = pendingIds.some((id) => selected?.has(id));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
            {selectable && (
              <th className="w-9 px-2 py-2">
                {pendingIds.length > 0 && onToggleAll && (
                  <Checkbox
                    checked={allPendingSelected}
                    indeterminate={!allPendingSelected && somePendingSelected}
                    onChange={(next) => onToggleAll(pendingIds, next)}
                    aria-label="Select every pending day"
                  />
                )}
              </th>
            )}
            {['Travel Date', 'KM', 'Rate', 'Eligible', 'Approved', 'Status'].map((h) => (
              <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {claim.days.map((d) => (
            <tr key={d.id} style={{ borderTop: '1px solid var(--border-main)' }}>
              {selectable && (
                <td className="px-2 py-1.5">
                  {d.status === 'PENDING' && (
                    <Checkbox
                      checked={selected!.has(d.id)}
                      onChange={() => onToggle!(d.id)}
                      aria-label={`Select ${fmtDate(d.travelDate)}`}
                    />
                  )}
                </td>
              )}
              <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtDate(d.travelDate)}</td>
              <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.km}</td>
              <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{money(claim.ratePerKm)}/km</td>
              <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(d.eligibleAmount)}</td>
              <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.status === 'APPROVED' ? money(d.approvedAmount) : '—'}</td>
              <td className="px-3 py-1.5">
                <div className="flex flex-col gap-0.5">
                  <ClaimStatusBadge status={d.status} />
                  {d.status === 'REJECTED' && d.rejectionReason && (
                    <span className="text-[11px]" style={{ color: 'var(--color-danger)' }}>“{d.rejectionReason}”</span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
