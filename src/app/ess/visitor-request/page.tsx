'use client';

import { useState, useEffect } from 'react';
import { Button, DataTable, PageHeader, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';
import TimeSelect from '@/components/ui/TimeSelect';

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
}

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  COMPLETED: 'neutral',
};

function formatStatus(status: string) {
  return status.replace(/_/g, ' ').charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, ' ');
}

export default function VisitorPassRequestPage() {
  const toast = useToast();
  const [passes, setPasses] = useState<VisitorPass[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const todayIso = new Date().toISOString().slice(0, 10);
  const nowHhMm = String(new Date().getHours()).padStart(2, '0') + ':' + String(new Date().getMinutes()).padStart(2, '0');
  const [formData, setFormData] = useState(() => ({
    passType: 'GATE_PASS',
    visitorName: '',
    mobileNo: '',
    email: '',
    address: '',
    visitorTypeValue: '',
    partyName: '',
    purposeValue: '',
    visitDate: new Date().toISOString().split('T')[0],
    validFrom: new Date().toISOString().split('T')[0],
    validTo: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    plannedInTime: nowHhMm > '09:00' ? nowHhMm : '09:00',
    plannedOutTime: '18:00',
    qrValidHours: 24,
    noOfPersons: 1,
  }));
  const [submitting, setSubmitting] = useState(false);
  const [options, setOptions] = useState<{
    visitorTypes: { label: string; value: string }[];
    purposes: { label: string; value: string }[];
    directory: Record<string, string[]>;
  }>({ visitorTypes: [], purposes: [], directory: {} });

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
    // Same-day request — the in-time can't already be past.
    if (formData.visitDate === todayIso && formData.plannedInTime < nowHhMm) {
      toast.error('Planned check-in time must be from now onwards for today');
      return;
    }
    if (formData.plannedOutTime <= formData.plannedInTime) {
      toast.error('Planned check-out time must be after check-in time');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/workforce/visitor-pass-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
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
      setFormData({
        passType: 'GATE_PASS',
        visitorName: '',
        mobileNo: '',
        email: '',
        address: '',
        visitorTypeValue: '',
        partyName: '',
        purposeValue: '',
        visitDate: new Date().toISOString().split('T')[0],
        validFrom: new Date().toISOString().split('T')[0],
        validTo: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        plannedInTime: nowHhMm > '09:00' ? nowHhMm : '09:00',
        plannedOutTime: '18:00',
        qrValidHours: 24,
        noOfPersons: 1,
      });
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
        description="Request a gate pass for visitors coming to meet you."
        actions={
          <Button variant="primary" onClick={() => setShowForm(!showForm)}>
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
                  onChange={(e) => setFormData({ ...formData, visitorTypeValue: e.target.value, partyName: '' })}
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
                  <option value="" disabled>Select purpose</option>
                  {options.purposes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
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
              {formData.passType === 'GATE_PASS' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Visit Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      min={todayIso}
                      value={formData.visitDate}
                      onChange={(e) => {
                        const d = e.target.value;
                        // Picking today — move the in-time to the next
                        // half-hour if the default is already past.
                        const inTime = d === todayIso && formData.plannedInTime < nowHhMm ? nowHhMm : formData.plannedInTime;
                        setFormData({ ...formData, visitDate: d, plannedInTime: inTime });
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
                      min={formData.visitDate === todayIso ? nowHhMm : undefined}
                      onChange={(v) => {
                        // Keep out > in — bump it 30 min past a moved in-time.
                        const bump = (() => { const [h, m] = v.split(':').map(Number); const d = new Date(); d.setHours(h, m + 30, 0, 0); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; })();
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
                    <input
                      type="date"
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
                    <input
                      type="date"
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
                  type="number"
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
        <DataTable
          variant="card"
          columns={columns}
          data={passes}
          emptyMessage="No visitor pass requests yet. Request one to allow visitors access."
        />
      )}
    </div>
  );
}
