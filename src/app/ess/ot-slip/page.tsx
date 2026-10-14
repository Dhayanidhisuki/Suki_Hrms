/**
 * Employee Self Service — My OT. The logged-in employee's own overtime, day by
 * day, with where each day stands: Approved (green), Hold (orange — waiting for
 * the Reporting Manager or HR), Declined (red). Figures are the same ones HR
 * works on in the OT Approval page: OT Raw is the time worked, OT Pay is what
 * is paid once approved (as confirmed or edited by HR).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, DataTable, EmptyState, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner, useToast, type Column } from '@/components/ui';

type OtSlipStatus = 'APPROVED' | 'HOLD' | 'REJECTED' | 'COMP_OFF' | 'NOT_QUEUED' | 'NOT_ELIGIBLE';

interface OtDay {
  id: number;
  date: string; // YYYY-MM-DD
  inTime: string | null;
  outTime: string | null;
  otStart: string | null; // shift end "HH:mm" — overtime starts here
  rawMinutes: number;
  payMinutes: number;
  edited: boolean;
  status: OtSlipStatus;
  stage: string | null;
  rejectionReason: string | null;
  isWeeklyOffWorked: boolean;
  isHolidayWorked: boolean;
}

interface Summary {
  rawMinutes: number;
  approvedPayMinutes: number;
  holdDays: number;
  declinedDays: number;
  eligible: boolean;
}

const STATUS_LABEL: Record<OtSlipStatus, string> = {
  APPROVED: 'Approved',
  HOLD: 'Hold',
  REJECTED: 'Declined',
  COMP_OFF: 'Comp-off',
  NOT_QUEUED: 'Not submitted',
  NOT_ELIGIBLE: 'Not eligible',
};

// Approved green, Hold orange, Declined red — as text, readable in light and dark.
const STATUS_COLOR: Record<OtSlipStatus, string> = {
  APPROVED: '#16a34a',
  HOLD: '#ea580c',
  REJECTED: '#dc2626',
  COMP_OFF: '#2563eb',
  NOT_QUEUED: 'var(--text-muted)',
  NOT_ELIGIBLE: 'var(--text-muted)',
};

const STATUS_FILTER = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'HOLD', label: 'Hold' },
  { value: 'REJECTED', label: 'Declined' },
  { value: 'COMP_OFF', label: 'Comp-off' },
];

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => {
  const y = new Date().getFullYear() - 2 + i;
  return { value: y, label: String(y) };
});

function monthLabel(year: number, month: number) {
  return `${new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })} ${year}`;
}

function fmtMin(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h > 0 ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`;
}

function time12(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60) % 24;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(totalMinutes % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** Shift end "HH:mm" / "HH.mm" → "6:30 PM". */
function startLabel(r: OtDay): string {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(r.otStart ?? '');
  return m ? time12(Number(m[1]) * 60 + Number(m[2])) : '—';
}

/** Punch-out is a neutral wall-clock instant: read it with UTC fields. */
function endLabel(r: OtDay): string {
  if (!r.outTime) return '—';
  const d = new Date(r.outTime);
  return time12(d.getUTCHours() * 60 + d.getUTCMinutes());
}

function StatusText({ r }: { r: OtDay }) {
  return (
    <span className="font-semibold" style={{ color: STATUS_COLOR[r.status] }}>
      {STATUS_LABEL[r.status]}
      {r.status === 'APPROVED' && r.edited ? ' (edited by HR)' : ''}
    </span>
  );
}

export default function OTSlipPage() {
  const [records, setRecords] = useState<OtDay[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [statusFilter, setStatusFilter] = useState('ALL');
  const toast = useToast();

  const fetchOT = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/my-ot-slips?month=${month}&year=${year}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load your overtime');
      }
      const json = await res.json();
      setRecords(json.data ?? []);
      setSummary(json.summary ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load your overtime');
      setRecords([]);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [month, year, toast]);

  useEffect(() => {
    void fetchOT();
  }, [fetchOT]);

  const shown = useMemo(
    () => (statusFilter === 'ALL' ? records : records.filter((r) => r.status === statusFilter)),
    [records, statusFilter]
  );
  const selected = selectedId ? records.find((r) => r.id === selectedId) ?? null : null;

  if (selected) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => setSelectedId(null)} style={{ color: 'var(--primary)' }}>
          ← Back to My OT
        </Button>
        <SectionCard title={`OT on ${new Date(`${selected.date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}`}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[
              ['OT Start', startLabel(selected)],
              ['OT End', endLabel(selected)],
              ['OT Raw (min worked)', `${selected.rawMinutes} min · ${fmtMin(selected.rawMinutes)}`],
              [selected.status === 'APPROVED' ? 'OT Pay (approved)' : 'OT Pay (expected)', selected.status === 'REJECTED' || selected.status === 'COMP_OFF' || selected.status === 'NOT_ELIGIBLE' ? '—' : `${selected.payMinutes} min · ${fmtMin(selected.payMinutes)}`],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>{label}</div>
                <div className="mt-1 font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</div>
              </div>
            ))}
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Status</div>
              <div className="mt-1"><StatusText r={selected} /></div>
            </div>
            {(selected.isWeeklyOffWorked || selected.isHolidayWorked) && (
              <div>
                <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Day</div>
                <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>{selected.isHolidayWorked ? 'Holiday' : 'Weekly off'}</div>
              </div>
            )}
          </div>
          {selected.stage && (
            <div className="mt-4 rounded-lg p-3 text-sm" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
              On hold — {selected.stage}.
            </div>
          )}
          {selected.status === 'REJECTED' && (
            <div className="mt-4 rounded-lg p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Reason</div>
              <div className="mt-1" style={{ color: 'var(--text-primary)' }}>{selected.rejectionReason ?? 'No reason recorded.'}</div>
            </div>
          )}
        </SectionCard>
      </div>
    );
  }

  const columns: Column<OtDay>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }) },
    { key: 'otStart', label: 'OT Start', render: (r) => <span className="tabular-nums">{startLabel(r)}</span> },
    { key: 'otEnd', label: 'OT End', render: (r) => <span className="tabular-nums">{endLabel(r)}</span> },
    { key: 'rawMinutes', label: 'OT Raw (min)', numeric: true, render: (r) => r.rawMinutes },
    {
      key: 'payMinutes',
      label: 'OT Pay (min)',
      numeric: true,
      render: (r) => (r.status === 'REJECTED' || r.status === 'COMP_OFF' || r.status === 'NOT_ELIGIBLE' ? '—' : r.payMinutes),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusText r={r} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My OT"
        description="Your overtime day by day — what you worked, what is payable, and whether it is approved, on hold or declined."
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={statusFilter}
                options={STATUS_FILTER}
                onChange={(v) => setStatusFilter(String(v) || 'ALL')}
                placeholder="Status"
              />
            </div>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setMonth(Number(v));
                }}
                placeholder="Month"
              />
            </div>
            <div className="w-28">
              <SearchableSelect
                value={year}
                options={YEAR_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setYear(Number(v));
                }}
                placeholder="Year"
              />
            </div>
          </>
        }
      />

      {summary && records.length > 0 && (
        <KPIGrid columns={3}>
          <KPICard label="OT worked" value={fmtMin(summary.rawMinutes)} subtitle={`${records.length} day${records.length === 1 ? '' : 's'} in ${monthLabel(year, month)}`} />
          <KPICard label="Approved OT Pay" value={fmtMin(summary.approvedPayMinutes)} subtitle="Goes to payroll" />
          <KPICard label="On hold" value={String(summary.holdDays)} subtitle={summary.declinedDays > 0 ? `${summary.declinedDays} declined` : 'Waiting for approval'} />
        </KPIGrid>
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : records.length === 0 ? (
        <SectionCard>
          <EmptyState title={`No overtime for ${monthLabel(year, month)}.`} />
        </SectionCard>
      ) : (
        <DataTable
          variant="card"
          columns={columns}
          data={shown}
          emptyMessage="No overtime matches this status."
          renderRowActions={(row) => (
            <Button size="xs" variant="secondary" onClick={() => setSelectedId(row.id)}>
              View
            </Button>
          )}
        />
      )}
    </div>
  );
}
