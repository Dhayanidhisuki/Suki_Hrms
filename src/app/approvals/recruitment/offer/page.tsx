/**
 * Offer Approval — BRD §5.15, §16.3.3.
 * Lists OfferLetters in 'Sent' status awaiting candidate response,
 * and 'Accepted'/'Rejected' offers for HR review/confirmation.
 * HR can mark an accepted offer as 'Confirmed' to enable joining.
 */

'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { DataTable, ConfirmDialog, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface OfferRow {
  id: number;
  offerNo: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string };
  status: string;
  proposedSalary: number | null;
  ctc: number | null;
  joiningDate: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  remarks: string | null;
}

// Offers that reach HR's attention; Draft / Generated / Pending Offer are still internal.
const OFFER_STATUSES = ['Sent', 'Accepted', 'Rejected', 'Expired', 'Closed'];
const OFFER_TONES = { Sent: 'warning', Accepted: 'success', Rejected: 'danger', Expired: 'neutral', Closed: 'neutral' } as const;
const getOfferStatus = (r: OfferRow) => r.status;

// Offers go to candidates (no department on the row) — the planned joining month is the useful slice.
const OFFER_FILTERS: FilterDef<OfferRow>[] = [
  { key: 'month', label: 'Joining Months', get: (r) => monthKey(r.joiningDate), format: formatMonthKey, sort: 'desc' },
];

export default function OfferApprovalPage() {
  const [records, setRecords] = useState<OfferRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ title: string; message: ReactNode; confirmLabel: string; run: () => Promise<void> } | null>(null);
  const toast = useToast();
  const tabs = useStatusTabs(records, getOfferStatus, { statuses: OFFER_STATUSES, tones: OFFER_TONES, includeUnknown: false, initial: 'Sent' });
  const f = useTableFilters(tabs.filtered, OFFER_FILTERS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/offer-letters');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: OfferRow[] } = await res.json();
      // Offers that reach HR: Sent (awaiting candidate), Accepted (needs confirmation), and the outcomes
      setRecords(json.data.filter((r) => OFFER_STATUSES.includes(r.status)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const updateStatus = async (id: number, status: string) => {
    const res = await fetch(`/api/recruitment/offer-letters/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Update failed');
      return;
    }
    fetchData();
    toast.success(`Offer marked as ${status}.`);
  };

  const columns: Column<OfferRow>[] = [
    { key: 'offerNo', label: 'Offer No' },
    { key: 'candidate', label: 'Candidate', render: (r) => `${r.candidate.applicationNo} — ${r.candidate.firstName} ${r.candidate.lastName}` },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge> },
    { key: 'proposedSalary', label: 'Proposed CTC', render: (r) => (r.proposedSalary ? `₹${r.proposedSalary.toLocaleString()}` : '—') },
    { key: 'joiningDate', label: 'Joining Date', render: (r) => (r.joiningDate ? new Date(r.joiningDate).toLocaleDateString() : '—') },
    { key: 'sentAt', label: 'Sent At', render: (r) => (r.sentAt ? new Date(r.sentAt).toLocaleDateString() : '—') },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Offer Approval"
        description="Offers awaiting candidate response and accepted offers pending HR confirmation (BRD §5.15)."
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="mb-0" />
        {f.controls}
      </div>

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No offers match the filters.' : tabs.value ? `No ${tabs.value} offers.` : 'No offers pending review.'}
        renderRowActions={(row) => (
          <>
            {row.status === 'Accepted' && (
              <button onClick={() => setConfirm({
                title: 'Close & Enable Joining',
                message: `Close offer ${row.offerNo} for ${row.candidate.firstName} ${row.candidate.lastName} and enable the joining process?`,
                confirmLabel: 'Close & Enable',
                run: () => updateStatus(row.id, 'Closed'),
              })} className="mr-3 text-xs font-medium hover:underline" style={{ color: 'var(--color-success)' }}>Close & Enable Joining</button>
            )}
            {row.status === 'Sent' && (
              <button onClick={() => setConfirm({
                title: 'Mark Expired',
                message: `Expire offer ${row.offerNo} for ${row.candidate.firstName} ${row.candidate.lastName}? The candidate can no longer accept it.`,
                confirmLabel: 'Mark Expired',
                run: () => updateStatus(row.id, 'Expired'),
              })} className="text-xs font-medium hover:underline" style={{ color: 'var(--color-danger)' }}>Mark Expired</button>
            )}
          </>
        )}
      />

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { void confirm?.run(); }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
