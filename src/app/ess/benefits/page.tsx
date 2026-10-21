/**
 * Employee Self Service — My Benefits. Self-service: always the logged-in
 * user's own benefit enrolments, resolved server-side. HR owns enrolment —
 * the employee asks for a component with "Request a benefit" and HR decides
 * it on Approvals → Benefit Requests; approval enrols them. The company-wide
 * view lives on /workforce/benefits.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button, DataTable, FormModal, KPICard, KPIGrid, PageHeader, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import PetrolClaimForm from '@/components/benefits/PetrolClaimForm';
import { AttachmentLink, ClaimDaysTable, ClaimStatusBadge, claimRangeLabel, fmtDate, vehicleLabel, type PetrolClaim } from '@/components/benefits/petrolClaimShared';

interface MyBenefit {
  id: number;
  code: string;
  name: string;
  amount: number;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM';
  costPerUnit: number | null;
  unitLabel: string | null;
  monthlyUnits: number | null;
  employeeType: string | null;
  salaryComponent: string | null;
  enrolledOn: string;
}

interface PetrolEntry {
  id: number;
  travelDate: string;
  vehicleType: 'BIKE' | 'CAR' | null;
  km: number;
  ratePerKm: number;
  eligibleAmount: number;
  approvedAmount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejectionReason: string | null;
}

interface PetrolState {
  eligible: boolean;
  onHold: boolean;
  benefit: { code: string; name: string; bikeRatePerKm: number | null; carRatePerKm: number | null } | null;
  /** Multi-day claims (newest first). */
  claims: PetrolClaim[];
  /** Older one-day submissions made before claims existed — history only. */
  entries: PetrolEntry[];
}

interface RequestableComponent {
  id: number;
  code: string;
  name: string;
  amount: number;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM';
  costPerUnit: number | null;
  unitLabel: string | null;
  employeeType: string | null;
  /** A request for this component is already waiting with HR. */
  pending: boolean;
}

interface BenefitRequestRow {
  id: number;
  benefitRateId: number;
  code: string;
  name: string;
  amount: number;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM';
  costPerUnit: number | null;
  unitLabel: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  requestedAt: string;
  decidedAt: string | null;
  decisionRemarks: string | null;
}

interface RequestsState {
  hasEmployeeType: boolean;
  components: RequestableComponent[];
  requests: BenefitRequestRow[];
}

const REQUEST_TONE: Record<string, BadgeTone> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' };
const REQUEST_LABEL: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };

const NO_ENTRIES: PetrolEntry[] = [];
const PETROL_FILTER_DEFS: FilterDef<PetrolEntry>[] = [
  { key: 'month', label: 'Months', get: (e) => monthKey(e.travelDate), format: formatMonthKey, sort: 'desc' },
  { key: 'vehicle', label: 'Vehicles', get: (e) => e.vehicleType, format: (v) => (v === 'CAR' ? 'Car' : v === 'BIKE' ? 'Bike' : v) },
  { key: 'status', label: 'Statuses', get: (e) => e.status, format: (v) => v.charAt(0) + v.slice(1).toLowerCase() },
];

const money = (v: number) =>
  v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** "₹1,500/mo", "₹120 / litre" or "Per KM" — the same wording as the enrolled cards. */
const rateLabel = (b: { calcMode: string; amount: number; costPerUnit: number | null; unitLabel: string | null }) =>
  b.calcMode === 'PER_UNIT'
    ? `${money(b.costPerUnit ?? 0)} / ${b.unitLabel ?? 'unit'}`
    : b.calcMode === 'PETROL_KM'
      ? 'Per KM'
      : `${money(b.amount)}/mo`;

const whenDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export default function EssBenefitsPage() {
  const [benefits, setBenefits] = useState<MyBenefit[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [requests, setRequests] = useState<RequestsState | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);

  const fetchRequests = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/my-benefits/requests');
      if (!res.ok) return; // the request section is optional — stay silent if it fails
      setRequests(await res.json());
    } catch {
      /* optional section */
    }
  }, []);

  const [petrol, setPetrol] = useState<PetrolState | null>(null);
  const [expandedClaim, setExpandedClaim] = useState<number | null>(null);

  const fetchPetrol = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/my-benefits/petrol');
      if (!res.ok) return; // petrol section is optional — stay silent if it fails
      setPetrol(await res.json());
    } catch {
      /* optional section */
    }
  }, []);

  const fetchBenefits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/my-benefits');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load benefits');
      }
      const json: { data: MyBenefit[] } = await res.json();
      setBenefits(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load benefits');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchBenefits();
      void fetchPetrol();
      void fetchRequests();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchBenefits, fetchPetrol, fetchRequests]);

  const petrolFilters = useTableFilters(petrol?.entries ?? NO_ENTRIES, PETROL_FILTER_DEFS);

  // ── Request a benefit ──────────────────────────────────────────────────
  const requestable = useMemo(() => requests?.components ?? [], [requests]);
  const canRequest = requestable.some((c) => !c.pending);
  const requestFields = useMemo<FieldDef[]>(
    () => [
      {
        name: 'benefitRateId',
        label: 'Benefit component',
        type: 'select',
        required: true,
        span: 'full',
        options: requestable.map((c) => ({
          value: c.id,
          label: `${c.name} (${c.code}) — ${rateLabel(c)}${c.pending ? ' · request pending' : ''}`,
        })),
        helpText: 'Only components set for your employee type that you are not already enrolled in.',
      },
      {
        name: 'reason',
        label: 'Reason',
        type: 'textarea',
        required: true,
        maxLength: 500,
        placeholder: 'Why do you need this benefit?',
      },
    ],
    [requestable],
  );

  const submitRequest = async (values: Record<string, string | number | boolean>) => {
    const benefitRateId = Number(values.benefitRateId);
    const picked = requestable.find((c) => c.id === benefitRateId);
    if (picked?.pending) throw new Error(`Your request for ${picked.name} is still pending with HR`);
    const res = await fetch('/api/workforce/my-benefits/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ benefitRateId, reason: String(values.reason ?? '').trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Failed to submit request');
    toast.success(`Request sent to HR — ${picked?.name ?? 'benefit'} is pending approval`);
    await fetchRequests();
  };

  const requestColumns: Column<BenefitRequestRow>[] = [
    {
      key: 'name',
      label: 'Component',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.name}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.code} · {rateLabel(r)}</div>
        </div>
      ),
    },
    { key: 'requestedAt', label: 'Requested', render: (r) => <span className="tabular-nums">{whenDate(r.requestedAt)}</span> },
    { key: 'reason', label: 'Reason', className: 'min-w-[18rem]', render: (r) => <span className="line-clamp-2 block w-72 whitespace-normal" title={r.reason}>{r.reason}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={REQUEST_TONE[r.status] ?? 'neutral'} dot>{REQUEST_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    {
      key: 'decision',
      label: 'HR decision',
      render: (r) =>
        r.status === 'PENDING' ? (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting HR</span>
        ) : (
          <div className="leading-tight">
            <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{whenDate(r.decidedAt)}</div>
            {r.decisionRemarks ? (
              <div className="text-xs" style={{ color: r.status === 'REJECTED' ? 'var(--color-danger)' : 'var(--text-muted)' }}>“{r.decisionRemarks}”</div>
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.status === 'APPROVED' ? 'Enrolled' : '—'}</div>
            )}
          </div>
        ),
    },
  ];

  // Days already inside a pending / approved claim (or an old single entry)
  // are greyed out on the calendar — the server rejects them anyway.
  const claimedDates = useMemo(() => {
    const set = new Set<string>();
    for (const c of petrol?.claims ?? []) for (const d of c.days) if (d.status !== 'REJECTED') set.add(d.travelDate.slice(0, 10));
    for (const e of petrol?.entries ?? []) if (e.status !== 'REJECTED') set.add(e.travelDate.slice(0, 10));
    return set;
  }, [petrol]);

  const total = benefits.reduce((sum, b) => sum + b.amount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Benefits"
        description="The benefit components you are currently enrolled in. Ask HR for another with “Request a benefit” — approval enrols you."
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            disabled={!requests || !canRequest}
            title={
              !requests
                ? undefined
                : !requests.hasEmployeeType
                  ? 'Your employee type is not on record — contact HR'
                  : requestable.length === 0
                    ? 'You are enrolled in every component available for your employee type'
                    : !canRequest
                      ? 'Your requests for the remaining components are pending with HR'
                      : undefined
            }
            onClick={() => setRequestOpen(true)}
          >
            Request a benefit
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : benefits.length === 0 ? (
        <div
          className="card p-6 text-center text-sm"
          style={{ color: 'var(--text-muted)' }}
        >
          You are not enrolled in any benefits yet.{' '}
          {canRequest ? 'Use “Request a benefit” to ask HR for one.' : 'Contact HR if you think this is wrong.'}
        </div>
      ) : (
        <>
          <KPIGrid columns={2}>
            <KPICard label="Enrolled Benefits" value={benefits.length} tone="accent" />
            <KPICard label="Total Value" value={money(total)} tone="success" />
          </KPIGrid>

          <div className="grid gap-4">
            {benefits.map((b) => (
              <div
                key={b.id}
                className="card p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>{b.name}</h3>
                    <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>{b.code}</p>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-semibold" style={{ color: 'var(--primary)' }}>
                      {b.calcMode === 'PER_UNIT'
                        ? `${money(b.costPerUnit ?? 0)} / ${b.unitLabel ?? 'unit'}`
                        : b.calcMode === 'PETROL_KM'
                          ? 'Per KM'
                          : `${money(b.amount)}/mo`}
                    </div>
                    {b.calcMode === 'PER_UNIT' && (
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        ≈ {money(b.amount)}/mo ({b.monthlyUnits ?? 0} × {b.unitLabel ?? 'unit'})
                      </div>
                    )}
                    {b.calcMode === 'PETROL_KM' && (
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>claim via expense below</div>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Applies To</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {b.employeeType ?? 'All employees'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Paid Via</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {b.salaryComponent ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Enrolled On</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {new Date(b.enrolledOn).toLocaleDateString('en-IN', { timeZone: 'UTC' })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {requests && (requests.requests.length > 0 || requestable.length > 0) && (
        <SectionCard
          title="My Benefit Requests"
          description="Components you have asked HR for. An approved request enrols you; a rejection shows HR's remark."
          count={requests.requests.length || undefined}
          flush
        >
          <DataTable
            variant="card"
            columns={requestColumns}
            data={requests.requests}
            emptyMessage="You have not requested any benefit yet."
          />
        </SectionCard>
      )}

      <FormModal
        title="Request a benefit"
        fields={requestFields}
        initialValues={{}}
        isOpen={requestOpen}
        onClose={() => setRequestOpen(false)}
        onSubmit={submitRequest}
        submitLabel="Send to HR"
      />

      {petrol?.eligible && petrol.benefit && (
        <SectionCard
          title="Petrol Claim"
          description="Pick the days you travelled, enter kilometres, and send one claim to HR. Approved days are paid through the PETROL salary component in that month's payroll."
        >
          <PetrolClaimForm benefit={petrol.benefit} claimedDates={claimedDates} onHold={petrol.onHold} onSubmitted={fetchPetrol} />

          {petrol.claims.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>My Claims</h4>
              <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="w-8" />
                      {['Travel Days', 'Vehicle', 'KM', 'Eligible', 'Approved', 'Bill', 'Status', 'Submitted'].map((h) => (
                        <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {petrol.claims.map((c) => {
                      const open = expandedClaim === c.id;
                      const decided = c.days.filter((d) => d.status !== 'PENDING').length;
                      return (
                        <Fragment key={c.id}>
                          <tr
                            style={{ borderTop: '1px solid var(--border-main)', cursor: 'pointer' }}
                            onClick={() => setExpandedClaim(open ? null : c.id)}
                          >
                            <td className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>
                              {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </td>
                            <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                              <div>{claimRangeLabel(c)}</div>
                              {c.status === 'PENDING' && decided > 0 && (
                                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{decided} of {c.dayCount} days decided</div>
                              )}
                            </td>
                            <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{vehicleLabel(c.vehicleType)}</td>
                            <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{c.totalKm}</td>
                            <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(c.eligibleAmount)}</td>
                            <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{c.approvedAmount > 0 ? money(c.approvedAmount) : '—'}</td>
                            <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}><AttachmentLink attachment={c.attachment} /></td>
                            <td className="px-3 py-2"><ClaimStatusBadge status={c.status} /></td>
                            <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtDate(c.createdAt)}</td>
                          </tr>
                          {open && (
                            <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                              <td />
                              <td colSpan={8} className="px-3 pb-3 pt-1">
                                {c.remarks && (
                                  <div className="mb-2 text-xs" style={{ color: 'var(--text-secondary)' }}>Remarks: {c.remarks}</div>
                                )}
                                <ClaimDaysTable claim={c} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {petrol.entries.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <h4 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Earlier single-day entries</h4>
              <div className="mb-3 flex flex-wrap items-center gap-2">{petrolFilters.controls}</div>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    {['Travel Date', 'Vehicle', 'KM', 'Rate', 'Eligible', 'Approved', 'Status'].map((h) => (
                      <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {petrolFilters.filtered.map((e) => (
                    <tr key={e.id} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{new Date(e.travelDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{e.vehicleType === 'CAR' ? 'Car' : e.vehicleType === 'BIKE' ? 'Bike' : '—'}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{e.km}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{money(e.ratePerKm)}/km</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{money(e.eligibleAmount)}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{e.status === 'APPROVED' ? money(e.approvedAmount) : '—'}</td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={e.status === 'APPROVED' ? 'success' : e.status === 'REJECTED' ? 'danger' : 'warning'} title={e.rejectionReason ?? undefined}>
                          {e.status}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
