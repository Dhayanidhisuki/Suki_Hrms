'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Button, DataTable, PageHeader, StatusBadge, StatusFilterTabs, useToast, Alert, SearchableSelect,
  CameraCapture,
  type BadgeTone, type Column,
} from '@/components/ui';
import { MapPin, LogIn, LogOut, Clock } from 'lucide-react';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';

interface Site {
  id: number;
  code: string;
  name: string;
  city: string | null;
}

interface VisitRow {
  id: number;
  siteId: number;
  purpose: string;
  outcome: string | null;
  status: 'CHECKED_IN' | 'CHECKED_OUT';
  checkInTime: string;
  checkOutTime: string | null;
  checkInPhoto: string | null;
  checkOutPhoto: string | null;
  site: Site;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  CHECKED_IN: 'success',
  CHECKED_OUT: 'neutral',
};

const STATUS_LABEL: Record<string, string> = {
  CHECKED_IN: 'Checked In',
  CHECKED_OUT: 'Checked Out',
};

const VISIT_STATUSES = ['CHECKED_IN', 'CHECKED_OUT'];
// Pill tones are looked up by the lower-cased status; match the row badges.
const VISIT_PILL_TONES = { checked_in: 'success', checked_out: 'neutral' } as const;
const VISIT_FILTER_DEFS: FilterDef<VisitRow>[] = [
  { key: 'site', label: 'Sites', get: (r) => r.site.name },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.checkInTime), format: formatMonthKey, sort: 'desc' },
];
const getVisitStatus = (r: { status: string }) => r.status;

function captureGPS(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 15000, maximumAge: 0, enableHighAccuracy: true },
    );
  });
}

function fmt(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

// Steps: 'details' → 'camera' → submitting
type CheckInStep = 'details' | 'camera';
type CheckOutStep = 'details' | 'camera';

export default function VisitLogPage() {
  const toast = useToast();
  const [records, setRecords] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sites, setSites] = useState<Site[]>([]);
  const tabs = useStatusTabs(records, getVisitStatus, { statuses: VISIT_STATUSES, labels: STATUS_LABEL, tones: VISIT_PILL_TONES });
  const f = useTableFilters(tabs.filtered, VISIT_FILTER_DEFS);

  // Check-In state
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [ciStep, setCiStep] = useState<CheckInStep>('details');
  const [ciSiteId, setCiSiteId] = useState('');
  const [ciPurpose, setCiPurpose] = useState('');
  const [ciError, setCiError] = useState('');
  const [ciLoading, setCiLoading] = useState(false);

  // Check-Out state
  const [checkOutVisit, setCheckOutVisit] = useState<VisitRow | null>(null);
  const [coStep, setCoStep] = useState<CheckOutStep>('details');
  const [coOutcome, setCoOutcome] = useState('');
  const [coError, setCoError] = useState('');
  const [coLoading, setCoLoading] = useState(false);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ess/site-visits?scope=mine');
      if (!res.ok) throw new Error();
      const json = await res.json();
      setRecords(json.data ?? []);
    } catch {
      toast.error('Could not load visit log.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const fetchSites = useCallback(async () => {
    try {
      const res = await fetch('/api/ess/site-visits/sites');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Could not load sites: ${err.error ?? res.status}`);
        return;
      }
      const json = await res.json();
      setSites(json.data ?? []);
    } catch (e) {
      toast.error(`Could not load sites: ${e instanceof Error ? e.message : 'network error'}`);
    }
  }, [toast]);

  useEffect(() => { fetchRecords(); fetchSites(); }, [fetchRecords, fetchSites]);

  // ── Check-In ──────────────────────────────────────────────────────────────
  const openCheckIn = () => {
    setCiStep('details');
    setCiSiteId(''); setCiPurpose(''); setCiError('');
    setCheckInOpen(true);
  };

  const handleCheckInDetails = () => {
    if (!ciSiteId) { setCiError('Please select a site.'); return; }
    if (!ciPurpose.trim()) { setCiError('Purpose is required.'); return; }
    setCiError('');
    setCiStep('camera');
  };

  const handleCheckInPhoto = async (photo: string) => {
    setCiLoading(true);
    try {
      const gps = await captureGPS();
      if (!gps) {
        setCiStep('details');
        setCiError('Could not get your GPS location. Please enable Location in your browser settings and try again.');
        setCiLoading(false);
        return;
      }
      const res = await fetch('/api/ess/site-visits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteId: Number(ciSiteId), purpose: ciPurpose, photo, ...gps }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCiStep('details');
        setCiError(json.error ?? 'Check-in failed.');
        setCiLoading(false);
        return;
      }
      toast.success('Checked in successfully.');
      setCheckInOpen(false);
      fetchRecords();
    } catch {
      setCiStep('details');
      setCiError('An unexpected error occurred.');
    } finally {
      setCiLoading(false);
    }
  };

  // ── Check-Out ─────────────────────────────────────────────────────────────
  const openCheckOut = (row: VisitRow) => {
    setCheckOutVisit(row);
    setCoStep('details');
    setCoOutcome(''); setCoError('');
  };

  const handleCheckOutDetails = () => {
    if (!coOutcome.trim()) { setCoError('Outcome is required.'); return; }
    setCoError('');
    setCoStep('camera');
  };

  const handleCheckOutPhoto = async (photo: string) => {
    if (!checkOutVisit) return;
    setCoLoading(true);
    try {
      const gps = await captureGPS();
      const res = await fetch(`/api/ess/site-visits/${checkOutVisit.id}/check-out`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome: coOutcome, photo, ...(gps ?? {}) }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCoStep('details');
        setCoError(json.error ?? 'Check-out failed.');
        setCoLoading(false);
        return;
      }
      toast.success('Checked out successfully.');
      setCheckOutVisit(null);
      fetchRecords();
    } catch {
      setCoStep('details');
      setCoError('An unexpected error occurred.');
    } finally {
      setCoLoading(false);
    }
  };

  const columns: Column<VisitRow>[] = [
    {
      key: 'site',
      label: 'Site',
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.site.name}</div>
          <div className="text-xs text-[var(--text-muted)]">{row.site.code}{row.site.city ? ` · ${row.site.city}` : ''}</div>
        </div>
      ),
    },
    { key: 'purpose', label: 'Purpose', render: (row) => <span className="text-sm">{row.purpose}</span> },
    {
      key: 'checkInTime',
      label: 'Check-In',
      render: (row) => (
        <div className="flex items-center gap-2">
          {row.checkInPhoto && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={row.checkInPhoto} alt="In" className="h-7 w-7 rounded-full object-cover border border-[var(--border-main)]" />
          )}
          <span className="flex items-center gap-1.5 text-sm">
            <LogIn className="h-3.5 w-3.5 text-[var(--color-success)]" />
            {fmt(row.checkInTime)}
          </span>
        </div>
      ),
    },
    {
      key: 'checkOutTime',
      label: 'Check-Out',
      render: (row) =>
        row.checkOutTime ? (
          <div className="flex items-center gap-2">
            {row.checkOutPhoto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.checkOutPhoto} alt="Out" className="h-7 w-7 rounded-full object-cover border border-[var(--border-main)]" />
            )}
            <span className="flex items-center gap-1.5 text-sm">
              <LogOut className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              {fmt(row.checkOutTime)}
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status] ?? 'neutral'}>
          {STATUS_LABEL[row.status] ?? row.status}
        </StatusBadge>
      ),
    },
    {
      key: 'outcome',
      label: 'Outcome',
      render: (row) => <span className="text-sm text-[var(--text-secondary)]">{row.outcome ?? '—'}</span>,
    },
    {
      key: 'actions',
      label: '',
      render: (row) =>
        row.status === 'CHECKED_IN' ? (
          <Button size="sm" variant="secondary" onClick={() => openCheckOut(row)}>
            <LogOut className="mr-1.5 h-3.5 w-3.5" />
            Check Out
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Site Visit Log"
        description="Record your check-in and check-out at client sites"
        actions={
          <Button onClick={openCheckIn}>
            <MapPin className="mr-2 h-4 w-4" />
            Check In
          </Button>
        }
      />

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          columns={columns}
          data={f.filtered}
          loading={loading}
          rowKey={(r) => r.id}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value.toUpperCase()] ?? tabs.value).toLowerCase()} site visits.` : 'No site visits recorded yet.'}
        />
      </div>

      {/* ── Check-In Modal ── */}
      {checkInOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary)]/10">
                <MapPin className="h-5 w-5 text-[var(--primary)]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">Check In at Site</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {ciStep === 'details' ? 'Step 1 of 2 — Site & purpose' : 'Step 2 of 2 — Face verification'}
                </p>
              </div>
            </div>

            {ciStep === 'details' ? (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    Site <span className="text-[var(--color-danger)]">*</span>
                  </label>
                  <SearchableSelect
                    value={ciSiteId === '' ? '' : Number(ciSiteId)}
                    options={sites.map((s) => ({
                      label: s.name + (s.city ? ` — ${s.city}` : ''),
                      value: s.id,
                    }))}
                    onChange={(v) => setCiSiteId(v === '' ? '' : String(v))}
                    placeholder="Search or select a site…"
                    typeToSearch
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    Purpose of visit <span className="text-[var(--color-danger)]">*</span>
                  </label>
                  <textarea
                    value={ciPurpose}
                    onChange={(e) => setCiPurpose(e.target.value)}
                    placeholder="e.g. HRMS installation, training, support…"
                    rows={3}
                    className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                  />
                </div>
                {ciError && <Alert tone="danger">{ciError}</Alert>}
                <div className="flex items-center gap-2 rounded-lg bg-[var(--primary)]/5 px-3 py-2.5">
                  <Clock className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    Next step: camera will open to verify your identity. GPS is captured at the same time.
                  </p>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="secondary" onClick={() => setCheckInOpen(false)}>Cancel</Button>
                  <Button onClick={handleCheckInDetails}>Next →</Button>
                </div>
              </div>
            ) : (
              <div>
                {ciLoading ? (
                  <div className="flex flex-col items-center gap-3 py-6">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)]/30 border-t-[var(--primary)]" />
                    <p className="text-sm text-[var(--text-secondary)]">Submitting check-in…</p>
                  </div>
                ) : (
                  <CameraCapture
                    title="Check-In Verification"
                    onCapture={handleCheckInPhoto}
                    onCancel={() => setCiStep('details')}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Check-Out Modal ── */}
      {checkOutVisit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-success)]/10">
                <LogOut className="h-5 w-5 text-[var(--color-success)]" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">Check Out</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {coStep === 'details'
                    ? `${checkOutVisit.site.name} — Step 1 of 2`
                    : 'Step 2 of 2 — Face verification'}
                </p>
              </div>
            </div>

            {coStep === 'details' ? (
              <div className="space-y-4">
                <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                  <span className="font-medium">Checked in:</span> {fmt(checkOutVisit.checkInTime)}
                  <span className="mx-2 text-[var(--border-main)]">|</span>
                  <span className="font-medium">Purpose:</span> {checkOutVisit.purpose}
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    Outcome / summary <span className="text-[var(--color-danger)]">*</span>
                  </label>
                  <textarea
                    value={coOutcome}
                    onChange={(e) => setCoOutcome(e.target.value)}
                    placeholder="Briefly describe what was accomplished…"
                    rows={3}
                    className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                  />
                </div>
                {coError && <Alert tone="danger">{coError}</Alert>}
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="secondary" onClick={() => setCheckOutVisit(null)}>Cancel</Button>
                  <Button onClick={handleCheckOutDetails}>Next →</Button>
                </div>
              </div>
            ) : (
              <div>
                {coLoading ? (
                  <div className="flex flex-col items-center gap-3 py-6">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)]/30 border-t-[var(--primary)]" />
                    <p className="text-sm text-[var(--text-secondary)]">Submitting check-out…</p>
                  </div>
                ) : (
                  <CameraCapture
                    title="Check-Out Verification"
                    onCapture={handleCheckOutPhoto}
                    onCancel={() => setCoStep('details')}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
