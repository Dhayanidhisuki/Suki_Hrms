'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import TimeSelect from '@/components/ui/TimeSelect';
import { addMinutes, defaultVisitTimes, localDateIso, localHHMM } from '@/lib/localTime';
import DateInput from '@/components/ui/DateInput';

interface VisitorPass {
  id: number;
  gatePassNo: string;
  visitorName: string;
  mobileNo: string;
  visitorTypeValue: string;
  purposeValue: string;
  visitDate: string;
  validFrom: string;
  validTo: string;
  status: string;
  createdAt: string;
  gateName?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  hasPhoto?: boolean;
  noOfPersons?: number;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  RETURNED: 'warning',
  APPROVED: 'success',
  CHECKED_IN: 'info',
  CHECKED_OUT: 'neutral',
  COMPLETED: 'neutral',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
};

// Pass lifecycle order. Tabs are listed only when the employee has a pass in
// that state (see presentStatuses), so the row stays short.
const PASS_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'];
// Pill tones are looked up by the lower-cased status.
const PASS_PILL_TONES = {
  draft: 'neutral',
  returned: 'warning',
  checked_in: 'default',
  checked_out: 'neutral',
  completed: 'neutral',
  cancelled: 'neutral',
  expired: 'neutral',
} as const;
const PASS_FILTER_DEFS: FilterDef<VisitorPass>[] = [
  { key: 'type', label: 'Visitor Types', get: (p) => p.visitorTypeValue },
  { key: 'gate', label: 'Gates', get: (p) => p.gateName },
  { key: 'month', label: 'Months', get: (p) => monthKey(p.visitDate), format: formatMonthKey, sort: 'desc' },
];
const getPassStatus = (p: { status: string }) => p.status;

function formatStatus(status: string) {
  return status.replace(/_/g, ' ').charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, ' ');
}

export default function VisitorPassRequestPage() {
  const toast = useToast();
  const [passes, setPasses] = useState<VisitorPass[]>([]);
  const presentStatuses = useMemo(() => PASS_STATUSES.filter((st) => passes.some((p) => p.status === st)), [passes]);
  const tabs = useStatusTabs(passes, getPassStatus, { statuses: presentStatuses, tones: PASS_PILL_TONES });
  const f = useTableFilters(tabs.filtered, PASS_FILTER_DEFS);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const todayIso = localDateIso();
  // Built when the form opens (not at page load) so the default check-in is
  // never already in the past.
  const freshForm = () => {
    const { inTime, outTime } = defaultVisitTimes();
    return {
      passType: 'GATE_PASS',
      visitorName: '',
      mobileNo: '',
      email: '',
      address: '',
      visitorTypeValue: '',
      partyName: '',
      purposeValue: '',
      gateId: '' as string | number,
      visitDate: localDateIso(),
      validFrom: localDateIso(),
      validTo: localDateIso(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
      plannedInTime: inTime,
      plannedOutTime: outTime,
      qrValidHours: 24,
      noOfPersons: 1,
    };
  };
  const [formData, setFormData] = useState(freshForm);
  const [submitting, setSubmitting] = useState(false);
  const [options, setOptions] = useState<{
    visitorTypes: { label: string; value: string }[];
    purposes: { visitorType: string; label: string; value: string }[];
    directory: Record<string, string[]>;
    gates: { id: number; name: string }[];
  }>({ visitorTypes: [], purposes: [], directory: {}, gates: [] });

  useEffect(() => {
    const fetchPasses = async () => {
      try {
        setLoading(true);
        const res = await fetch('/api/workforce/visitor-pass-request');
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to load visitor passes');
        }
        const data = await res.json();
        setPasses(data.data ?? []);
        if (data.options) setOptions(data.options);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load visitor passes');
      } finally {
        setLoading(false);
      }
    };

    fetchPasses();
  }, [toast]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.gateId) {
      toast.error('Select the gate the visitor will come through');
      return;
    }
    // Same-day request — the in-time can't already be past (clock read now).
    if (formData.passType === 'GATE_PASS' && formData.visitDate === localDateIso() && formData.plannedInTime < localHHMM()) {
      toast.error(`Planned check-in time has passed — pick ${localHHMM()} or later for today`);
      return;
    }
    if (formData.passType === 'GATE_PASS' && formData.plannedOutTime <= formData.plannedInTime) {
      toast.error('Planned check-out time must be after check-in time');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/workforce/visitor-pass-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // A Pass is a single-day visit — the API derives its window from
        // visitDate + planned times. Sending validFrom/validTo (date-only
        // defaults) would make it read midnight today, which is already past.
        body: JSON.stringify(
          formData.passType === 'GATE_PASS'
            ? { ...formData, validFrom: null, validTo: null }
            : { ...formData, visitDate: null, plannedInTime: null, plannedOutTime: null }
        ),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // A bare "Validation failed" tells the user nothing about which field
        // to fix. Zod's flatten() puts the reasons in details.fieldErrors.
        const fieldErrors = data?.details?.fieldErrors as Record<string, string[]> | undefined;
        const detail = fieldErrors
          ? Object.entries(fieldErrors)
              .map(([field, msgs]) => `${field}: ${(msgs ?? []).join(', ')}`)
              .join(' · ')
          : '';
        throw new Error(
          detail ? `${data.error ?? 'Validation failed'} — ${detail}` : (data.error ?? 'Failed to create visitor pass request')
        );
      }
      const newPass = await res.json();
      setPasses([newPass, ...passes]);
      setShowForm(false);
      setFormData(freshForm());
      toast.success('Visitor pass request submitted successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create visitor pass');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<VisitorPass>[] = [
    { key: 'gatePassNo', label: 'Pass No.', className: 'font-medium' },
    {
      key: 'visitorName',
      label: 'Visitor Name',
      render: (pass) => (
        <div>
          <div>{pass.visitorName}</div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{pass.mobileNo}</div>
        </div>
      ),
    },
    { key: 'visitorTypeValue', label: 'Type' },
    { key: 'purposeValue', label: 'Purpose' },
    { key: 'visitDate', label: 'Visit Date', render: (pass) => new Date(pass.visitDate).toLocaleDateString('en-IN') },
    { key: 'gateName', label: 'Gate', render: (pass) => pass.gateName ?? '—' },
    {
      key: 'checkInTime',
      label: 'Check-in / out',
      render: (pass) => {
        const t = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
        return pass.checkInTime ? (
          <div className="text-xs tabular-nums">
            <div>In {t(pass.checkInTime)}</div>
            <div style={{ color: 'var(--text-muted)' }}>Out {t(pass.checkOutTime)}</div>
          </div>
        ) : <span style={{ color: 'var(--text-muted)' }}>Not arrived</span>;
      },
    },
    {
      key: 'hasPhoto',
      label: 'Photo',
      render: (pass) => pass.hasPhoto ? (
        <span className="inline-flex items-center gap-1">
          <a href={`/api/workforce/visitor-pass-request/${pass.id}/photo`} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- gate photo, served per-host */}
            <img src={`/api/workforce/visitor-pass-request/${pass.id}/photo`} alt={pass.visitorName} className="h-10 w-10 rounded-lg object-cover" />
          </a>
          <PreviewButton
            variant="icon"
            source={`/api/workforce/visitor-pass-request/${pass.id}/photo`}
            title={`Visitor photo — ${pass.visitorName}`}
            fileName={`visitor-${pass.gatePassNo}.jpg`}
          />
        </span>
      ) : <span style={{ color: 'var(--text-muted)' }}>—</span>,
    },
    { key: 'createdAt', label: 'Requested', render: (pass) => new Date(pass.createdAt).toLocaleDateString('en-IN') },
    {
      key: 'status',
      label: 'Status',
      render: (pass) => <StatusBadge tone={STATUS_TONE[pass.status] ?? 'neutral'}>{formatStatus(pass.status)}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="My Visitor Pass Requests"
        description="Request a gate pass for visitors coming to meet you — and see who came, when they checked in and out, and their photo."
        actions={
          <Button variant="primary" onClick={() => { if (!showForm) setFormData(freshForm()); setShowForm(!showForm); }}>
            {showForm ? 'Cancel' : '+ Request Visitor Pass'}
          </Button>
        }
      />

      {showForm && (
        <SectionCard title="New Visitor Pass Request">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Type <span className="text-red-500">*</span>
                </label>
                <select
                  value={formData.passType}
                  onChange={(e) => setFormData({ ...formData, passType: e.target.value })}
                  className="form-control"
                >
                  <option value="GATE_PASS">Pass</option>
                  <option value="WORK_PERMIT">Permit</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Visitor Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.visitorName}
                  onChange={(e) => setFormData({ ...formData, visitorName: e.target.value })}
                  className="form-control"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Mobile Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={formData.mobileNo}
                  onChange={(e) => setFormData({ ...formData, mobileNo: e.target.value.replace(/\D/g, '') })}
                  className="form-control"
                  placeholder="10-digit mobile number"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Visitor Email <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="form-control"
                  placeholder="QR pass and mini pass are emailed here"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Visitor Type <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={formData.visitorTypeValue}
                  onChange={(e) => setFormData({ ...formData, visitorTypeValue: e.target.value, partyName: '', purposeValue: '' })}
                  className="form-control"
                >
                  <option value="" disabled>Select visitor type</option>
                  {options.visitorTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Purpose <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={formData.purposeValue}
                  onChange={(e) => setFormData({ ...formData, purposeValue: e.target.value })}
                  className="form-control"
                >
                  <option value="" disabled>{formData.visitorTypeValue ? 'Select purpose' : 'Select visitor type first'}</option>
                  {options.purposes.filter((o) => o.visitorType === formData.visitorTypeValue).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              {(options.directory[formData.visitorTypeValue]?.length ?? 0) > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {formData.visitorTypeValue.charAt(0) + formData.visitorTypeValue.slice(1).toLowerCase()} <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={formData.partyName}
                    onChange={(e) => setFormData({ ...formData, partyName: e.target.value })}
                    className="form-control"
                  >
                    <option value="" disabled>Select {formData.visitorTypeValue.toLowerCase()}</option>
                    {(options.directory[formData.visitorTypeValue] ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Visitor Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="form-control"
                  placeholder="Visitor's address (optional)"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Gate <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={formData.gateId}
                  onChange={(e) => setFormData({ ...formData, gateId: e.target.value })}
                  className="form-control"
                >
                  <option value="" disabled>{options.gates.length ? 'Select gate' : 'No gates set up yet'}</option>
                  {options.gates.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>The visitor can only be scanned in at this gate.</span>
              </div>
              {formData.passType === 'GATE_PASS' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Visit Date <span className="text-red-500">*</span>
                    </label>
                    <DateInput
                      required
                      min={todayIso}
                      value={formData.visitDate}
                      onChange={(e) => {
                        const d = e.target.value;
                        // Picking today — if the in-time has already passed,
                        // move it (and the out-time) to the next valid slot.
                        if (d === localDateIso() && formData.plannedInTime < localHHMM()) {
                          const t = defaultVisitTimes();
                          setFormData({ ...formData, visitDate: d, plannedInTime: t.inTime, plannedOutTime: t.outTime });
                        } else {
                          setFormData({ ...formData, visitDate: d });
                        }
                      }}
                      className="form-control"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Planned Check-In Time <span className="text-red-500">*</span>
                    </label>
                    <TimeSelect
                      value={formData.plannedInTime}
                      notBeforeNow={formData.visitDate === todayIso}
                      onChange={(v) => {
                        // Keep out > in — bump it 30 min past a moved in-time.
                        const bump = addMinutes(v, 30);
                        setFormData((f) => ({ ...f, plannedInTime: v, plannedOutTime: f.plannedOutTime <= v ? bump : f.plannedOutTime }));
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Planned Check-Out Time <span className="text-red-500">*</span>
                    </label>
                    <TimeSelect
                      value={formData.plannedOutTime}
                      min={formData.plannedInTime || undefined}
                      strict
                      onChange={(v) => setFormData({ ...formData, plannedOutTime: v })}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Valid From <span className="text-red-500">*</span>
                    </label>
                    <DateInput
                      required
                      min={todayIso}
                      value={formData.validFrom}
                      onChange={(e) => setFormData({ ...formData, validFrom: e.target.value })}
                      className="form-control"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Valid To <span className="text-red-500">*</span>
                    </label>
                    <DateInput
                      required
                      min={formData.validFrom || todayIso}
                      value={formData.validTo}
                      onChange={(e) => setFormData({ ...formData, validTo: e.target.value })}
                      className="form-control"
                    />
                  </div>
                </>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Number of Persons
                </label>
                <input
                  type="number" step="any"
                  min="1"
                  value={formData.noOfPersons}
                  onChange={(e) => setFormData({ ...formData, noOfPersons: parseInt(e.target.value) })}
                  className="form-control"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={submitting}>
                Request Visitor Pass
              </Button>
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>

            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Your visitor pass request will be reviewed and approved by HR. Check back here for status updates.
            </p>
          </form>
        </SectionCard>
      )}

      {loading ? (
        <div className="flex justify-center p-8">
          <Spinner />
        </div>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <StatusFilterTabs tabs={tabs} className="" />
            {f.controls}
          </div>
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            emptyMessage={tabs.value ? `No ${formatStatus(tabs.value).toLowerCase()} visitor pass requests.` : 'No visitor pass requests yet. Request one to allow visitors access.'}
          />
        </div>
      )}
    </div>
  );
}
