'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Users, Layers, ListChecks } from 'lucide-react';
import { KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, EmptyState, OverlayModal, useToast } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import PetrolClaimsQueue from '@/components/benefits/PetrolClaimsQueue';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL, REFERENCE_ID_LABEL } from '@/lib/employeeId';

interface BenefitEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
}

interface BenefitSummary {
  id: number;
  code: string;
  name: string;
  employeeType: string;
  amount: number;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM';
  costPerUnit: number | null;
  unitLabel: string | null;
  monthlyUnits: number | null;
  employeeCount: number;
  employees: BenefitEmployee[];
}

interface OverviewResponse {
  totalEmployees: number;
  totalBenefits: number;
  totalAssignments: number;
  benefits: BenefitSummary[];
}

interface PetrolEntry {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  travelDate: string;
  month: number;
  year: number;
  vehicleType: 'BIKE' | 'CAR' | null;
  km: number;
  ratePerKm: number;
  eligibleAmount: number;
  approvedAmount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejectionReason: string | null;
}

const PETROL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
const getPetrolStatus = (e: PetrolEntry) => e.status;

const CALC_MODE_LABEL: Record<BenefitSummary['calcMode'], string> = { MONTHLY: 'Monthly amount', PER_UNIT: 'Per unit', PETROL_KM: 'Petrol (KM-based)' };

// Benefit component cards: slice by the employee type the benefit applies to and how it is calculated.
const BENEFIT_FILTERS: FilterDef<BenefitSummary>[] = [
  { key: 'employeeType', label: 'Employee Types', get: (b) => b.employeeType },
  { key: 'calcMode', label: 'Calculations', get: (b) => b.calcMode, format: (v) => CALC_MODE_LABEL[v as BenefitSummary['calcMode']] ?? v },
];

export default function BenefitsOverviewPage() {
  const toast = useToast();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [selectedBenefit, setSelectedBenefit] = useState<BenefitSummary | null>(null);

  const [petrolEntries, setPetrolEntries] = useState<PetrolEntry[]>([]);
  const petrolTabs = useStatusTabs(petrolEntries, getPetrolStatus, { statuses: PETROL_STATUSES, initial: 'pending' });
  const [actingId, setActingId] = useState<number | null>(null);
  const [rejectingEntry, setRejectingEntry] = useState<PetrolEntry | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchPetrol = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/petrol-entries');
      if (!res.ok) return;
      const json: { data: PetrolEntry[] } = await res.json();
      setPetrolEntries(json.data ?? []);
    } catch {
      /* section is additive — stay silent if it fails */
    }
  }, []);

  const petrolAction = async (entry: PetrolEntry, action: 'APPROVED' | 'REJECTED', reason?: string) => {
    setActingId(entry.id);
    try {
      const res = await fetch(`/api/workforce/petrol-entries/${entry.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, rejectionReason: reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(action === 'APPROVED' ? `Approved ₹${Number(json.approvedAmount).toFixed(2)}` : 'Entry rejected');
      setRejectingEntry(null);
      setRejectReason('');
      await fetchPetrol();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActingId(null);
    }
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/benefits/overview');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: OverviewResponse = await res.json();
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Initial loads — the loaders flip their own `loading` flags
    // synchronously, which is the point here (not a cascading render).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
    void fetchPetrol();
  }, [fetchData, fetchPetrol]);

  const searchedBenefits = useMemo(
    () =>
      (data?.benefits ?? []).filter((b) => {
        if (!search) return true;
        const term = search.toLowerCase();
        return b.name.toLowerCase().includes(term) || b.code.toLowerCase().includes(term) || b.employeeType.toLowerCase().includes(term);
      }),
    [data, search],
  );
  const benefitFilters = useTableFilters(searchedBenefits, BENEFIT_FILTERS);
  const filteredBenefits = benefitFilters.filtered;

  // Petrol claims carry an employee id (org dims via the directory), a vehicle type and a travel date.
  const directory = useEmployeeDirectory();
  const petrolFilterDefs = useMemo<FilterDef<PetrolEntry>[]>(
    () => [
      ...(directory.byId.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (e) => directory.byId.get(e.employeeId)?.department },
            { key: 'designation', label: 'Designations', get: (e) => directory.byId.get(e.employeeId)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (e) => directory.byId.get(e.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (e) => directory.byId.get(e.employeeId)?.unit },
          ] as FilterDef<PetrolEntry>[])
        : []),
      { key: 'vehicle', label: 'Vehicles', get: (e) => (e.vehicleType === 'CAR' ? 'Car' : e.vehicleType === 'BIKE' ? 'Bike' : '') },
      { key: 'month', label: 'Months', get: (e) => monthKey(e.travelDate), format: formatMonthKey, sort: 'desc' },
    ],
    [directory],
  );
  const petrolFilters = useTableFilters(petrolTabs.filtered, petrolFilterDefs);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Benefits"
        title="Benefits Overview"
        description="Counts of employees enrolled per benefit component. Click a benefit card to view enrolled employees."
      />

      {data && (
        <KPIGrid columns={3}>
          <KPICard label="Total Employees" value={data.totalEmployees} tone="info" icon={<Users />} />
          <KPICard label="Benefit Components" value={data.totalBenefits} tone="success" icon={<Layers />} />
          <KPICard label="Total Assignments" value={data.totalAssignments} tone="warning" icon={<ListChecks />} />
        </KPIGrid>
      )}

      <SectionCard
        title="Benefit Components"
        count={loading ? undefined : filteredBenefits.length}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {benefitFilters.controls}
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search benefit name, code, or employee type…"
              className="w-full max-w-md rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
          </div>
        }
      >
        {loading ? (
          <div className="py-8 text-center" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
        ) : filteredBenefits.length === 0 ? (
          <EmptyState title="No benefit components found" description={search || benefitFilters.activeCount > 0 ? 'Try a different search term or clear the filters.' : undefined} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredBenefits.map((b) => (
              <button
                key={b.id}
                onClick={() => setSelectedBenefit(b)}
                className="text-left rounded-lg border p-4 transition hover:opacity-80"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: selectedBenefit?.id === b.id ? 'var(--primary)' : 'var(--border-main)' }}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{b.name}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{b.code} · {b.employeeType}</div>
                  </div>
                  <StatusBadge tone="accent">
                    {b.employeeCount} {b.employeeCount === 1 ? 'employee' : 'employees'}
                  </StatusBadge>
                </div>
                <div className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {b.calcMode === 'PETROL_KM'
                    ? 'KM-based — claimed via ESS petrol expense'
                    : b.calcMode === 'PER_UNIT'
                      ? `₹${Number(b.costPerUnit ?? 0).toFixed(2)} per ${b.unitLabel ?? 'unit'} · ₹${b.amount.toFixed(2)}/mo per eligible employee`
                      : `₹${b.amount.toFixed(2)}/mo per eligible employee`}
                </div>
              </button>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Multi-day petrol claims — the same HR queue as Approvals > Payroll >
          Petrol Claim Approval. APPROVED days feed the PETROL earning in
          payroll (PetrolAllowanceEntry.approvedAmount). */}
      <PetrolClaimsQueue />

      {/* Older single-day petrol entries (submitted before multi-day claims
          existed) — APPROVED amounts feed the PETROL earning the same way. */}
      {petrolEntries.length > 0 && (
        <SectionCard
          title="Single-day Petrol Entries"
          description="Entries raised one day at a time before multi-day claims. Decided here one by one."
          count={petrolEntries.filter((e) => e.status === 'PENDING').length}
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <StatusFilterTabs tabs={petrolTabs} />
            <div className="flex flex-wrap items-center gap-2">{petrolFilters.controls}</div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  {['Employee', 'Travel Date', 'Vehicle', 'KM', 'Rate', 'Eligible', 'Approved', 'Status', ''].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {petrolFilters.filtered.map((e) => (
                    <tr key={e.id} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                        {e.employeeName}
                        <span className="ml-1.5 text-xs font-mono" style={{ color: 'var(--text-muted)' }}>{empId(e)}</span>
                      </td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                        {new Date(e.travelDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })}
                      </td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                        {e.vehicleType === 'CAR' ? 'Car' : e.vehicleType === 'BIKE' ? 'Bike' : '—'}
                      </td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{e.km}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>₹{e.ratePerKm.toFixed(2)}/km</td>
                      <td className="px-3 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>₹{e.eligibleAmount.toFixed(2)}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                        {e.status === 'APPROVED' ? `₹${e.approvedAmount.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge
                          tone={e.status === 'APPROVED' ? 'success' : e.status === 'REJECTED' ? 'danger' : 'warning'}
                          title={e.rejectionReason ?? undefined}
                        >
                          {e.status}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {e.status === 'PENDING' && (
                          <>
                            <button
                              onClick={() => petrolAction(e, 'APPROVED')}
                              disabled={actingId === e.id}
                              className="mr-2 text-xs font-medium disabled:opacity-50"
                              style={{ color: 'var(--color-success, #16a34a)' }}
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => { setRejectingEntry(e); setRejectReason(''); }}
                              disabled={actingId === e.id}
                              className="text-xs font-medium disabled:opacity-50"
                              style={{ color: 'var(--color-danger)' }}
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {petrolFilters.filtered.length === 0 && (
              <div className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{petrolFilters.activeCount > 0 ? 'No claims match these filters.' : petrolTabs.value ? `No ${petrolTabs.value} claims.` : 'No claims.'}</div>
            )}
          </div>
        </SectionCard>
      )}

      {/* Reject dialog — a reason is required (server rejects blank). */}
      {rejectingEntry && (
        <OverlayModal
          open
          onClose={() => setRejectingEntry(null)}
          title={`Reject ${rejectingEntry.employeeName}'s expense`}
          subtitle={`${new Date(rejectingEntry.travelDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })} · ${rejectingEntry.km} km · ₹${rejectingEntry.eligibleAmount.toFixed(2)}`}
        >
          <div className="space-y-3 pb-4">
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (required)"
              rows={3}
              maxLength={500}
              className="form-control w-full"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRejectingEntry(null)}
                className="rounded-lg border px-4 py-2 text-sm"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                onClick={() => petrolAction(rejectingEntry, 'REJECTED', rejectReason)}
                disabled={!rejectReason.trim() || actingId === rejectingEntry.id}
                className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--color-danger)' }}
              >
                Reject Entry
              </button>
            </div>
          </div>
        </OverlayModal>
      )}

      {/* Employee detail dialog */}
      {selectedBenefit && (
        <OverlayModal
          open
          onClose={() => setSelectedBenefit(null)}
          title={`${selectedBenefit.name} — Enrolled Employees`}
          subtitle={`${selectedBenefit.code} · ${selectedBenefit.employeeType} · ${selectedBenefit.calcMode === 'PETROL_KM' ? 'KM-based' : `₹${selectedBenefit.amount.toFixed(2)}/mo`}`}
          size="lg"
        >
          <div className="pb-4">
            {selectedBenefit.employees.length === 0 ? (
              <EmptyState compact title="No employees enrolled" description="No one is currently enrolled in this benefit." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>{REFERENCE_ID_LABEL}</th>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedBenefit.employees.map((e, i) => (
                    <tr key={e.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{e.oldEmployeeCode ?? '—'}</td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-secondary)' }}>{e.employeeCode}</td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </OverlayModal>
      )}
    </div>
  );
}
