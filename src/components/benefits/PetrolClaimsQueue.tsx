'use client';

/**
 * HR queue of multi-day petrol claims — one row per claim an employee raised
 * from ESS > My Benefits. Expanding a claim pre-selects its pending days;
 * "Approve selected" / "Reject selected" decide that selection in one call
 * (PUT /api/workforce/petrol-claims/[id]) and the claim's status follows
 * its days. Rendered on Approvals > Payroll > Petrol Claims and, as a
 * secondary surface, on Workforce > Benefits.
 */

import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button, OverlayModal, SectionCard, StatusFilterTabs, useToast } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { PETROL_CLAIM_STATUSES } from '@/lib/petrolClaims';
import {
  AttachmentLink,
  ClaimDaysTable,
  ClaimStatusBadge,
  CLAIM_STATUS_LABEL,
  claimRangeLabel,
  fmtDate,
  money,
  vehicleLabel,
  type PetrolClaim,
} from './petrolClaimShared';
import { empId } from '@/lib/employeeId';

const getClaimStatus = (c: PetrolClaim) => c.status;
const CLAIM_PILL_TONES = { PENDING: 'warning', APPROVED: 'success', PARTIAL: 'default', REJECTED: 'danger' } as const;

export interface PetrolClaimsQueueProps {
  /** Card title (default "Petrol Claims"). */
  title?: string;
  /** Called after every successful decision with the fresh pending count — e.g. to refresh a KPI. */
  onChanged?: (pendingCount: number) => void;
}

export default function PetrolClaimsQueue({ title = 'Petrol Claims', onChanged }: PetrolClaimsQueueProps) {
  const toast = useToast();
  const [claims, setClaims] = useState<PetrolClaim[]>([]);
  const [loaded, setLoaded] = useState(false);
  const claimTabs = useStatusTabs(claims, getClaimStatus, {
    statuses: PETROL_CLAIM_STATUSES,
    labels: CLAIM_STATUS_LABEL,
    tones: CLAIM_PILL_TONES,
    initial: 'pending',
  });
  const [expandedClaim, setExpandedClaim] = useState<number | null>(null);
  const [selectedDays, setSelectedDays] = useState<Set<number>>(new Set());
  const [decidingClaimId, setDecidingClaimId] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<{ claim: PetrolClaim; dayIds: number[] } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchClaims = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/petrol-claims');
      if (!res.ok) return;
      const json: { data: PetrolClaim[] } = await res.json();
      const rows = json.data ?? [];
      setClaims(rows);
      onChanged?.(rows.filter((c) => c.status === 'PENDING').length);
    } catch {
      /* additive section — stay silent if it fails */
    } finally {
      setLoaded(true);
    }
  }, [onChanged]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchClaims();
  }, [fetchClaims]);

  const toggleClaim = (claim: PetrolClaim) => {
    const opening = expandedClaim !== claim.id;
    setExpandedClaim(opening ? claim.id : null);
    // Opening pre-selects every pending day: the common case is "approve
    // the lot", and unticking a day is quicker than ticking twenty.
    setSelectedDays(opening ? new Set(claim.days.filter((d) => d.status === 'PENDING').map((d) => d.id)) : new Set());
  };
  const toggleDay = (dayId: number) =>
    setSelectedDays((prev) => {
      const next = new Set(prev);
      if (next.has(dayId)) next.delete(dayId);
      else next.add(dayId);
      return next;
    });
  const toggleAllDays = (dayIds: number[], select: boolean) =>
    setSelectedDays((prev) => {
      const next = new Set(prev);
      for (const id of dayIds) if (select) next.add(id); else next.delete(id);
      return next;
    });

  const decide = async (claim: PetrolClaim, action: 'APPROVED' | 'REJECTED', dayIds: number[], reason?: string) => {
    setDecidingClaimId(claim.id);
    try {
      const res = await fetch(`/api/workforce/petrol-claims/${claim.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, dayIds, rejectionReason: reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      const n: number = json.decided ?? dayIds.length;
      toast.success(
        action === 'APPROVED'
          ? `Approved ${n} ${n === 1 ? 'day' : 'days'} — ${money(Number(json.claim?.approvedAmount ?? 0))} payable on this claim so far`
          : `Rejected ${n} ${n === 1 ? 'day' : 'days'}`
      );
      setRejecting(null);
      setRejectReason('');
      setSelectedDays(new Set());
      await fetchClaims();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setDecidingClaimId(null);
    }
  };

  const emptyText = !loaded
    ? 'Loading…'
    : claims.length === 0
      ? 'No petrol claims yet — employees raise them from ESS > My Benefits.'
      : `No ${claimTabs.value ? (CLAIM_STATUS_LABEL[claimTabs.value.toUpperCase()] ?? claimTabs.value).toLowerCase() : ''} claims.`;

  return (
    <>
      <SectionCard
        title={title}
        description="One row per claim an employee raised from ESS. Open a claim, tick the days, then approve or reject the selection — the claim is settled once every day is decided."
        count={claims.filter((c) => c.status === 'PENDING').length || undefined}
      >
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusFilterTabs tabs={claimTabs} />
        </div>
        {claimTabs.filtered.length === 0 ? (
          <div className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{emptyText}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <th className="w-8" />
                  {['Employee', 'Travel Days', 'Vehicle', 'KM', 'Eligible', 'Approved', 'Bill', 'Status', 'Submitted'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {claimTabs.filtered.map((c) => {
                  const open = expandedClaim === c.id;
                  const pendingIds = c.days.filter((d) => d.status === 'PENDING').map((d) => d.id);
                  const picked = pendingIds.filter((id) => selectedDays.has(id));
                  const pickedAmount = c.days.filter((d) => selectedDays.has(d.id)).reduce((s, d) => s + d.eligibleAmount, 0);
                  const busy = decidingClaimId === c.id;
                  return (
                    <Fragment key={c.id}>
                      <tr style={{ borderTop: '1px solid var(--border-main)', cursor: 'pointer' }} onClick={() => toggleClaim(c)}>
                        <td className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>
                          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                          {c.employeeName}
                          <span className="ml-1.5 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>{empId(c)}</span>
                        </td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                          <div>{claimRangeLabel(c)}</div>
                          {c.status === 'PENDING' && pendingIds.length < c.dayCount && (
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{pendingIds.length} of {c.dayCount} still pending</div>
                          )}
                        </td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{vehicleLabel(c.vehicleType)}</td>
                        <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{c.totalKm}</td>
                        <td className="px-3 py-2 font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(c.eligibleAmount)}</td>
                        <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{c.approvedAmount > 0 ? money(c.approvedAmount) : '—'}</td>
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}><AttachmentLink attachment={c.attachment} /></td>
                        <td className="px-3 py-2"><ClaimStatusBadge status={c.status} /></td>
                        <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtDate(c.createdAt)}</td>
                      </tr>
                      {open && (
                        <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          <td />
                          <td colSpan={9} className="px-3 pb-3 pt-1">
                            {c.remarks && (
                              <div className="mb-2 text-xs" style={{ color: 'var(--text-secondary)' }}>Employee remarks: {c.remarks}</div>
                            )}
                            <ClaimDaysTable
                              claim={c}
                              selected={pendingIds.length > 0 ? selectedDays : undefined}
                              onToggle={pendingIds.length > 0 ? toggleDay : undefined}
                              onToggleAll={toggleAllDays}
                            />
                            {pendingIds.length > 0 && (
                              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                  {picked.length === 0
                                    ? 'Tick the days to decide'
                                    : `${picked.length} of ${pendingIds.length} pending ${pendingIds.length === 1 ? 'day' : 'days'} selected · ${money(pickedAmount)}`}
                                </div>
                                <div className="flex items-center gap-2">
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    disabled={picked.length === 0 || busy}
                                    onClick={() => { setRejecting({ claim: c, dayIds: picked }); setRejectReason(''); }}
                                  >
                                    Reject selected
                                  </Button>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={picked.length === 0 || busy}
                                    loading={busy}
                                    onClick={() => decide(c, 'APPROVED', picked)}
                                  >
                                    Approve selected{picked.length > 0 ? ` (${picked.length})` : ''}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Reject dialog — a reason is required (server rejects blank). */}
      {rejecting && (
        <OverlayModal
          open
          onClose={() => setRejecting(null)}
          title={`Reject ${rejecting.dayIds.length} ${rejecting.dayIds.length === 1 ? 'day' : 'days'} of ${rejecting.claim.employeeName}'s claim`}
          subtitle={`${claimRangeLabel(rejecting.claim)} · ${vehicleLabel(rejecting.claim.vehicleType)}`}
          size="md"
        >
          <div className="space-y-3 pb-4">
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (required) — the employee sees this against each rejected day"
              rows={3}
              maxLength={500}
              className="form-control w-full"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setRejecting(null)}>Cancel</Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!rejectReason.trim() || decidingClaimId === rejecting.claim.id}
                loading={decidingClaimId === rejecting.claim.id}
                onClick={() => decide(rejecting.claim, 'REJECTED', rejecting.dayIds, rejectReason)}
              >
                Reject {rejecting.dayIds.length === 1 ? 'day' : 'days'}
              </Button>
            </div>
          </div>
        </OverlayModal>
      )}
    </>
  );
}
