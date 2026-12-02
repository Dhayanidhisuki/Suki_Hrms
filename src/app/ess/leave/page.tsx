/**
 * Employee Self Service — Leave Management. Apply for leave, see remaining
 * balance per leave type at a glance, and review/cancel application
 * history. Self-service: always the logged-in user's own employee record,
 * resolved server-side. Two-stage approval (Reporting Manager → HR), same
 * engine as the HR-side Leave Approval page — this is just the self-scoped
 * apply/view surface.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import {
  Alert,
  Button,
  DataTable,
  FormModal,
  GaugeCard,
  GAUGE_TONES,
  OverlayModal,
  PageHeader,
  PreviewButton,
  SectionCard,
  StatusBadge,
  StatusFilterTabs,
  useToast,
  useConfirm,
  type BadgeTone,
  type Column,
  type FieldDef,
} from '@/components/ui';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import { buildMyLeavePayload, workedDateFromReason } from '@/lib/essLeavePayload';
import { offDayWindow } from '@/lib/compOffRules';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';

interface LeaveType {
  id: number;
  code: string;
  name: string;
  description: string | null;
  /** Unpaid types (Loss of Pay) have no balance and can be taken any time. */
  isPaid?: boolean;
}

interface LeaveBalanceRow {
  id: number;
  year: number;
  openingBalance: string;
  accrued: string;
  availed: string;
  carryForwardIn?: string;
  adjusted?: string;
  closingBalance: string;
  previousClosingBalance: number | null;
  leaveMaster: { id: number; code: string; name: string };
}

interface LeaveApplicationRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  isHalfDay: boolean;
  reason: string | null;
  status: string;
  appliedAt: string;
  managerRejectionReason: string | null;
  rejectionReason: string | null;
  // Set when HR keyed this in or changed it on the employee's behalf
  // (Leave Entry page) — 'HR_ENTRY' | 'HR_EDIT' | null. The API already
  // returns it (no `select` on the applications query); this is just
  // surfacing it, same as the HR-side Leave Records table does.
  entryMode: string | null;
  leaveMaster: { id: number; code: string; name: string };
}

interface CompOffBalance { available: number; earned: number; used: number; expired: number }

// The two pending stages stay visually distinct — pending_hr reads as
// "past the manager, with HR now" — same colouring the merged Comp-Off
// history uses for the same statuses.
const STATUS_TONE: Record<string, BadgeTone> = {
  pending_manager: 'warning',
  pending_hr: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
  revoked: 'danger',
};

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  revoked: 'Revoked by Admin',
};

const LEAVE_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const LEAVE_PILL_TONES = { cancelled: 'neutral' } as const;
const getLeaveStatus = (a: { status: string }) => a.status;

// Month of the leave's start date — the page loads a whole year, so this narrows it.
const LEAVE_FILTER_DEFS: FilterDef<LeaveApplicationRow>[] = [
  { key: 'month', label: 'Months', get: (a) => monthKey(a.fromDate), format: formatMonthKey, sort: 'desc' },
];

const CANCELLABLE = new Set(['pending_manager', 'pending_hr', 'approved']);

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** GET /api/workforce/my-leave/preview — the plan the server will debit. */
interface LeavePreview {
  count: number;
  calendarDays: number;
  skippedDates: { date: string; reason: 'WeeklyOff' | 'Holiday' }[];
  punchedDates: string[];
  workedFullDayDates: string[];
  sandwichDates: string[];
  /** Leave Policy check: warnings for the approver, LOP days, or why it will be refused. */
  policy?: { flags: string[]; lopDays: number; problem: string | null };
}

function fmtShort(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
}

const CAL_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const isoOf = (year: number, month: number, day: number) => `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

function EssLeavePageInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const { confirm } = useConfirm();
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalanceRow[]>([]);
  const [applications, setApplications] = useState<LeaveApplicationRow[]>([]);
  const [compOffBalance, setCompOffBalance] = useState<CompOffBalance | null>(null);
  const [reportingManagerName, setReportingManagerName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();

  const [typeFilter, setTypeFilter] = usePersistedState('type', 'All');

  // Re-seeds FormModal's internal values when its object identity changes
  // (even while already open) — how the Comp-Off dialog below feeds its
  // confirmed dates back into the form it sits on top of.
  const [formInitialValues, setFormInitialValues] = useState<Record<string, string | number | boolean>>({});
  const [compOffModalOpen, setCompOffModalOpen] = useState(false);
  const [compOffWorkedDate, setCompOffWorkedDate] = useState('');
  const [compOffLeaveDate, setCompOffLeaveDate] = useState('');
  // Which date the calendar's next click sets — auto-advances from worked
  // to off once the worked date is picked, but either dot can be reselected.
  const [compOffPickMode, setCompOffPickMode] = useState<'worked' | 'off'>('worked');
  const [compOffCalMonth, setCompOffCalMonth] = useState(() => new Date().getMonth());
  const [compOffCalYear, setCompOffCalYear] = useState(() => new Date().getFullYear());
  const [compOffEligibleDates, setCompOffEligibleDates] = useState<string[]>([]);
  const [compOffExpiryMonths, setCompOffExpiryMonths] = useState(0);
  // Past LOP / Absent days — the only past days the "Date Off" pick may use.
  const [compOffPastOffDates, setCompOffPastOffDates] = useState<string[]>([]);
  // Comp-Off master: date off up to N days before / after the day worked (null = open).
  const [compOffOffBeforeDays, setCompOffOffBeforeDays] = useState<number | null>(null);
  const [compOffUseWithinDays, setCompOffUseWithinDays] = useState<number | null>(null);
  const compOffWindowPolicy = { offBeforeDays: compOffOffBeforeDays, useWithinDays: compOffUseWithinDays, expiryMonths: compOffExpiryMonths };

  const openCompOffModal = useCallback(() => {
    const now = new Date();
    setCompOffCalMonth(now.getMonth());
    setCompOffCalYear(now.getFullYear());
    setCompOffModalOpen(true);
    fetch('/api/workforce/comp-off-eligible-dates')
      .then((res) => (res.ok ? res.json() : { dates: [], expiryMonths: 0, offDates: [] }))
      .then((json: { dates: string[]; expiryMonths: number; offBeforeDays?: number | null; useWithinDays?: number | null; offDates?: string[] }) => {
        setCompOffEligibleDates(json.dates ?? []);
        setCompOffExpiryMonths(json.expiryMonths ?? 0);
        setCompOffPastOffDates(json.offDates ?? []);
        setCompOffOffBeforeDays(json.offBeforeDays ?? null);
        setCompOffUseWithinDays(json.useWithinDays ?? null);
      })
      .catch(() => {
        setCompOffEligibleDates([]);
        setCompOffExpiryMonths(0);
        setCompOffPastOffDates([]);
        setCompOffOffBeforeDays(null);
        setCompOffUseWithinDays(null);
      });
  }, []);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [typesRes, leaveRes] = await Promise.all([
        fetch('/api/workforce/my-leave/types'),
        fetch(`/api/workforce/my-leave?year=${year}`),
      ]);
      if (!typesRes.ok) throw new Error((await typesRes.json().catch(() => ({}))).error ?? 'Failed to load leave types');
      if (!leaveRes.ok) throw new Error((await leaveRes.json().catch(() => ({}))).error ?? 'Failed to load leave data');
      const typesJson = await typesRes.json();
      const leaveJson = await leaveRes.json();
      setTypes(typesJson.data ?? []);
      setBalances(leaveJson.balances ?? []);
      setApplications(leaveJson.applications ?? []);
      setCompOffBalance(leaveJson.compOffBalance ?? null);
      setReportingManagerName(leaveJson.reportingManagerName ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [year, toast]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll();
  }, [fetchAll]);

  function computeDays(fromDate: string, toDate: string, isHalfDay: boolean): number {
    if (!fromDate || !toDate) return 0;
    if (isHalfDay) return 0.5;
    const from = new Date(fromDate);
    const to = new Date(toDate);
    const diff = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    return diff > 0 ? diff : 0;
  }

  const applyForLeave = async (values: Record<string, string | number | boolean>) => {
    // Comp-Off dates live in the calendar dialog's state, not in `values`.
    const payload = buildMyLeavePayload(values, { typeId: compOffTypeId, workedDate: compOffWorkedDate, leaveDate: compOffLeaveDate });

    const res = await fetch('/api/workforce/my-leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error ?? 'Failed to submit application');
    }
    toast.success('Leave application submitted for approval.');
    await fetchAll();
  };

  async function cancelApplication(id: number) {
    if (
      !(await confirm({
        title: 'Cancel this leave application?',
        message: 'The application will be withdrawn from the approval queue.',
        confirmLabel: 'Cancel application',
        cancelLabel: 'Keep it',
        tone: 'danger',
      }))
    )
      return;
    try {
      const res = await fetch(`/api/workforce/my-leave/${id}/cancel`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to cancel');
      }
      toast.success('Leave application cancelled.');
      await fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to cancel');
    }
  }

  // Shared by the export buttons and Preview, so the preview is exactly the saved file.
  function leaveExportOptions(format: 'csv' | 'excel' | 'pdf'): ExportOptions {
    const exportData = applications.map((a) => ({
      'Leave Type': a.leaveMaster.name,
      'From Date': formatDate(a.fromDate),
      'To Date': formatDate(a.toDate),
      Days: Number(a.numberOfDays).toFixed(1),
      'Half Day': a.isHalfDay ? 'Yes' : 'No',
      Status: STATUS_LABEL[a.status] ?? a.status,
      Reason: a.reason ?? '',
      'Rejection Reason': a.rejectionReason ?? a.managerRejectionReason ?? '',
    }));

    return {
      filename: `leave-applications_${year}`,
      data: exportData,
      format,
      title: `Leave Applications - ${year}`,
    };
  }
  function exportLeaveData(format: 'csv' | 'excel' | 'pdf') {
    handleExport(leaveExportOptions(format));
  }

  // Leave type narrows the rows first, so the status tab counts follow it.
  const typeFilteredApplications = useMemo(
    () => (typeFilter === 'All' ? applications : applications.filter((a) => String(a.leaveMaster.id) === typeFilter)),
    [applications, typeFilter],
  );
  // Month narrows next, so the status tab counts follow both.
  const f = useTableFilters(typeFilteredApplications, LEAVE_FILTER_DEFS);
  const tabs = useStatusTabs(f.filtered, getLeaveStatus, { statuses: LEAVE_STATUSES, labels: STATUS_LABEL, tones: LEAVE_PILL_TONES });

  // FormModal owns its own field state; these mirror just the fields the
  // preview panel needs, kept in sync via onFieldChange below.
  const [formLeaveMasterId, setFormLeaveMasterId] = useState('');
  const [formFromDate, setFormFromDate] = useState('');
  const [formToDate, setFormToDate] = useState('');
  const [formHalfDay, setFormHalfDay] = useState(false);
  const selectedType = types.find((t) => String(t.id) === formLeaveMasterId);
  const isCompOff = selectedType?.code === 'COMPOFF';
  // Working days come from the server (weekly offs / holidays skipped, the
  // same computation approval debits); the local calendar count only fills
  // in while the preview is loading.
  const [serverPreview, setServerPreview] = useState<LeavePreview | null>(null);
  useEffect(() => {
    if (!formLeaveMasterId || !formFromDate || (!formHalfDay && !formToDate)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setServerPreview(null);
      return;
    }
    const to = formHalfDay ? formFromDate : formToDate;
    const controller = new AbortController();
    fetch(`/api/workforce/my-leave/preview?leaveMasterId=${formLeaveMasterId}&from=${formFromDate}&to=${to}&isHalfDay=${formHalfDay}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: LeavePreview | null) => setServerPreview(j))
      .catch(() => {});
    return () => controller.abort();
  }, [formLeaveMasterId, formFromDate, formToDate, formHalfDay]);
  const previewDays = serverPreview ? serverPreview.count : computeDays(formFromDate, formHalfDay ? formFromDate : formToDate, formHalfDay);

  // Comp-Off draws from a separate running ledger (CompOffBalance), not
  // LeaveBalance, so its remaining count has to be looked up there instead.
  const remainingByTypeId = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of balances) map.set(b.leaveMaster.id, Number(b.closingBalance));
    const compOffType = types.find((t) => t.code === 'COMPOFF');
    if (compOffType && compOffBalance) map.set(compOffType.id, compOffBalance.available);
    return map;
  }, [balances, compOffBalance, types]);

  const selectedRemaining = selectedType ? remainingByTypeId.get(selectedType.id) : undefined;
  const remainingAfter = selectedRemaining !== undefined ? selectedRemaining - previewDays : undefined;

  const compOffTypeId = types.find((t) => t.code === 'COMPOFF')?.id;
  /** Comp-Off selected → dates come from the dedicated calendar dialog, not the plain date fields. */
  const isManagerCompOff = (v: Record<string, string | number | boolean | undefined>) =>
    compOffTypeId !== undefined && String(v.leaveMasterId) === String(compOffTypeId);

  const fields: FieldDef[] = [
    {
      name: 'leaveMasterId',
      label: 'Leave Type',
      type: 'select',
      required: true,
      options: types.map((t) => {
        const remaining = remainingByTypeId.get(t.id);
        return { value: String(t.id), label: remaining !== undefined ? `${t.name} (${remaining} left)` : t.name };
      }),
    },
    {
      name: 'fromDate',
      label: 'From Date',
      type: 'date',
      required: true,
      showIf: (v) => !isManagerCompOff(v),
    },
    {
      name: 'toDate',
      label: 'To Date',
      type: 'date',
      required: true,
      showIf: (v) => !v.isHalfDay && !isManagerCompOff(v),
    },
    {
      name: 'isHalfDay',
      label: 'Half day',
      type: 'checkbox',
      showIf: (v) => !isManagerCompOff(v),
    },
    // Comp-Off's reason is the worked day, set from the calendar dialog.
    { name: 'reason', label: 'Reason', type: 'textarea', showIf: (v) => !isManagerCompOff(v) },
  ];

  const inputClass =
    'h-9 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]';

  const columns: Column<LeaveApplicationRow>[] = [
    { key: 'appliedAt', label: 'Submitted', render: (r) => formatDate(r.appliedAt) },
    {
      key: 'numberOfDays',
      label: 'Days',
      render: (r) => {
        const n = Number(r.numberOfDays);
        const text = r.isHalfDay ? `${n.toFixed(1)} Day` : `${n} ${n === 1 ? 'Day' : 'Days'}`;
        return (
          <span
            className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {text}
          </span>
        );
      },
    },
    { key: 'type', label: 'Type', render: (r) => r.leaveMaster.name },
    {
      key: 'date',
      label: 'Date',
      render: (r) => {
        const worked = r.leaveMaster.code === 'COMPOFF' ? workedDateFromReason(r.reason) : null;
        // Comp-Off: show the day worked and the day the leave is taken, not
        // just the leave day.
        if (worked) {
          return (
            <div className="space-y-0.5 leading-tight">
              <div><span style={{ color: 'var(--text-muted)' }}>Worked: </span>{formatDate(worked)}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Leave: </span>{formatDate(r.fromDate)}{r.toDate !== r.fromDate ? ` – ${formatDate(r.toDate)}` : ''}</div>
            </div>
          );
        }
        return `${formatDate(r.fromDate)} – ${formatDate(r.toDate)}`;
      },
    },
    { key: 'to', label: 'Approver', render: () => reportingManagerName ?? '—' },
    {
      key: 'reason',
      label: 'Reason',
      render: (r) => (
        <span className="line-clamp-2" style={{ color: r.reason ? 'var(--text-primary)' : 'var(--text-muted)' }}>
          {r.reason ?? '—'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>
            {STATUS_LABEL[r.status] ?? r.status}
          </StatusBadge>
          {r.entryMode && (
            <StatusBadge tone="info" size="sm">
              {r.entryMode === 'HR_EDIT' ? 'Edited by HR' : r.entryMode === 'APPR_SPLIT' ? 'Split by approver' : 'Entered by HR'}
            </StatusBadge>
          )}
        </span>
      ),
    },
  ];

  // One card per leave type the employee can apply for, whether or not a
  // balance row exists yet — a type with no balance shows 0 rather than
  // vanishing, so every type is visible at a glance.
  const balanceByTypeId = new Map(balances.map((b) => [b.leaveMaster.id, b]));
  const gaugeTypes: Array<{ id: number; code: string; name: string; isPaid?: boolean }> = [
    ...types,
    ...balances.filter((b) => !types.some((t) => t.id === b.leaveMaster.id)).map((b) => b.leaveMaster),
  ];
  const gaugeCards = gaugeTypes.map((t, i) => {
    const tone = GAUGE_TONES[i % GAUGE_TONES.length];
    // Comp-Off draws from a separate running ledger (CompOffBalance), not
    // LeaveBalance (which goes stale once a day is spent, since spending debits
    // only the ledger), and has no prior-year snapshot — shown with no delta
    // rather than a fabricated one.
    if (t.code === 'COMPOFF') {
      return (
        <GaugeCard
          key={`type-${t.id}`}
          label="Comp-Off"
          value={Math.round(compOffBalance?.available ?? 0)}
          max={Math.max(compOffBalance?.earned ?? 0, compOffBalance?.available ?? 0)}
          deltaPct={null}
          tone={tone}
        />
      );
    }
    // Unpaid leave has no allotment to run out of — show it as unlimited, not 0.
    if (t.isPaid === false) {
      return <GaugeCard key={`type-${t.id}`} label={t.name} value={0} max={0} deltaPct={null} tone={tone} display="∞" caption="No limit" />;
    }
    const b = balanceByTypeId.get(t.id);
    const closing = b ? Number(b.closingBalance) : 0;
    // Same total as the dashboard: carried-forward and HR adjustments are part of the allotment.
    const max = b ? Number(b.openingBalance) + Number(b.accrued) + Number(b.carryForwardIn ?? 0) + Number(b.adjusted ?? 0) : 0;
    const prev = b?.previousClosingBalance ?? null;
    const deltaPct = prev !== null && prev > 0 ? Math.round(((closing - prev) / prev) * 100) : null;
    // Half days are real balance — 1.5 must not show as 2.
    const shown = Math.round(closing * 100) / 100;
    return <GaugeCard key={`type-${t.id}`} label={t.name} value={shown} max={max} deltaPct={deltaPct} tone={tone} />;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Self Service"
        title="Leave"
        description="Apply for leave, check your balances, and track your requests."
      />

      {gaugeCards.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{gaugeCards}</div>
      )}

      <SectionCard
        title="My Requests"
        actions={
          <>
            <PreviewButton
              source={() => exportBlob(leaveExportOptions('pdf')).then((x) => x.blob)}
              title={`Leave Applications — ${year}`}
              fileName={`leave-applications_${year}.pdf`}
              variant="ghost"
              size="sm"
              disabled={applications.length === 0}
            />
            <Button variant="ghost" size="sm" onClick={() => exportLeaveData('csv')} disabled={applications.length === 0}>CSV</Button>
            <Button variant="ghost" size="sm" onClick={() => exportLeaveData('excel')} disabled={applications.length === 0}>Excel</Button>
            <Button variant="ghost" size="sm" onClick={() => exportLeaveData('pdf')} disabled={applications.length === 0}>PDF</Button>
            <Button
              variant="primary"
              onClick={() => {
                setFormLeaveMasterId('');
                setFormFromDate('');
                setFormToDate('');
                setFormHalfDay(false);
                setFormInitialValues({});
                setCompOffWorkedDate('');
                setCompOffLeaveDate('');
                setCompOffPickMode('worked');
                setModalOpen(true);
              }}
            >
              Submit Request
            </Button>
          </>
        }
      >
        <StatusFilterTabs tabs={tabs} />
        <DataTable
          variant="card"
          columns={columns}
          data={tabs.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} leave applications for ${year}.` : `No leave applications for ${year}.`}
          highlightKey={openId}
          renderRowActions={(row) =>
            CANCELLABLE.has(row.status) ? (
              <button
                onClick={() => cancelApplication(row.id)}
                title="Cancel this request"
                className="rounded-md p-1.5 text-[var(--color-danger)] transition hover:bg-[var(--color-danger-bg)]"
              >
                <Trash2 size={14} />
              </button>
            ) : null
          }
          filters={
            <div className="flex flex-wrap items-center gap-2">
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Leave Type" className={inputClass}>
                <option value="All">All leave types</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              {f.controls}
              <input
                type="number" step="any"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                aria-label="Year"
                className={`${inputClass} w-24 cursor-text`}
              />
            </div>
          }
        />
      </SectionCard>

      <FormModal
        title="Submit Leave Request"
        fields={fields}
        initialValues={formInitialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={applyForLeave}
        submitLabel="Submit Request"
        onFieldChange={(name, value, values) => {
          if (name === 'leaveMasterId') {
            setFormLeaveMasterId(String(value));
            if (compOffTypeId !== undefined && String(value) === String(compOffTypeId)) {
              setCompOffWorkedDate('');
              setCompOffLeaveDate('');
              setCompOffPickMode('worked');
              openCompOffModal();
            }
          }
          if (name === 'fromDate') setFormFromDate(String(value));
          if (name === 'toDate') setFormToDate(String(value));
          if (name === 'isHalfDay') setFormHalfDay(Boolean(value));
          void values;
        }}
      >
        {previewDays > 0 && (
          <div className="text-xs" style={{ color: remainingAfter !== undefined && remainingAfter < 0 ? 'var(--color-danger-text)' : 'var(--text-muted)' }}>
            {previewDays} working day{previewDays !== 1 ? 's' : ''} will be requested
            {serverPreview && serverPreview.skippedDates.length > 0 && (
              <> ({serverPreview.skippedDates.map((d) => `${fmtShort(d.date)} ${d.reason === 'WeeklyOff' ? 'weekly off' : 'holiday'}`).join(', ')} skipped)</>
            )}
            {serverPreview && serverPreview.sandwichDates.length > 0 && (
              <> — {serverPreview.sandwichDates.map((d) => fmtShort(d)).join(', ')} counted (week-off/holiday between leave days)</>
            )}
            .
            {remainingAfter !== undefined && (
              remainingAfter < 0
                ? ` Only ${selectedRemaining} available — this exceeds your balance.`
                : ` ${remainingAfter} will remain after this request.`
            )}
          </div>
        )}
        {serverPreview?.policy?.flags.map((f) => (
          <div key={f} className="text-xs" style={{ color: 'var(--color-warning-text)' }}>{f}</div>
        ))}
        {serverPreview?.policy?.problem && serverPreview.count > 0 && (formHalfDay ? serverPreview.workedFullDayDates : serverPreview.punchedDates).length === 0 && (
          <div className="text-xs" style={{ color: 'var(--color-danger-text)' }}>{serverPreview.policy.problem}</div>
        )}
        {serverPreview && serverPreview.count === 0 && (
          <div className="text-xs" style={{ color: 'var(--color-danger-text)' }}>Every date in this range is a weekly off or holiday — nothing to apply for.</div>
        )}
        {serverPreview && (formHalfDay ? serverPreview.workedFullDayDates : serverPreview.punchedDates).length > 0 && (
          <div className="text-xs" style={{ color: 'var(--color-danger-text)' }}>
            Attendance is already punched on {(formHalfDay ? serverPreview.workedFullDayDates : serverPreview.punchedDates).map(fmtShort).join(', ')} — leave cannot be applied for a worked day.
          </div>
        )}

        {/* Comp-Off has no row in the gauge cards above driven by
            LeaveBalance (it draws from a separate ledger), so without this
            the employee would have no way to know what they can actually
            take before submitting. */}
        {isCompOff && compOffBalance && (
          <div className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span style={{ color: 'var(--text-muted)' }}>Comp-Off Balance:</span>
              <span style={{ color: 'var(--text-primary)' }}>
                <strong>{compOffBalance.available}</strong> available
              </span>
              <span style={{ color: 'var(--text-muted)' }}>
                ({compOffBalance.earned} earned · {compOffBalance.used} used
                {compOffBalance.expired > 0 ? ` · ${compOffBalance.expired} expired` : ''})
              </span>
            </div>
            {previewDays > compOffBalance.available && (
              <div className="mt-1" style={{ color: 'var(--color-warning-text)' }}>
                This request ({previewDays} day{previewDays !== 1 ? 's' : ''}) exceeds your available balance — it will be refused at submission.
              </div>
            )}
            {(compOffWorkedDate || compOffLeaveDate) && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {compOffWorkedDate && (
                  <span className="rounded-full px-2.5 py-1 font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                    Worked: {compOffWorkedDate}
                  </span>
                )}
                {compOffLeaveDate && (
                  <span className="rounded-full px-2.5 py-1 font-medium" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}>
                    Off: {compOffLeaveDate}
                  </span>
                )}
                <button
                  type="button"
                  onClick={openCompOffModal}
                  className="text-xs font-medium underline"
                  style={{ color: 'var(--primary)' }}
                >
                  Change dates
                </button>
              </div>
            )}
          </div>
        )}
      </FormModal>

      <OverlayModal
        open={compOffModalOpen}
        onClose={() => {
          setCompOffModalOpen(false);
          if (!compOffLeaveDate) {
            setFormInitialValues({ ...formInitialValues, leaveMasterId: '' });
            setFormLeaveMasterId('');
          }
        }}
        title="Compensatory Off"
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button
              type="button"
              onClick={() => {
                setCompOffModalOpen(false);
                if (!compOffLeaveDate) {
                  setFormInitialValues({ ...formInitialValues, leaveMasterId: '' });
                  setFormLeaveMasterId('');
                }
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!compOffWorkedDate || !compOffLeaveDate}
              onClick={() => {
                setFormInitialValues({
                  leaveMasterId: String(compOffTypeId ?? ''),
                  fromDate: compOffLeaveDate,
                  toDate: compOffLeaveDate,
                  isHalfDay: false,
                  // LeaveApplication has no worked-date column of its own
                  // (only the older, separate CompOffRequest table does)
                  // — encoded into reason so the merged Comp-Off history
                  // view (/api/workforce/comp-off-request) can parse it
                  // back out for the "Worked On" column instead of
                  // showing "—" for every calendar-flow request.
                  reason: `Worked on ${compOffWorkedDate}`,
                });
                setFormFromDate(compOffLeaveDate);
                setFormToDate(compOffLeaveDate);
                setFormHalfDay(false);
                setCompOffModalOpen(false);
              }}
            >
              Confirm
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">
            Available Comp-Off balance:{' '}
            <strong>{compOffBalance ? compOffBalance.available : 0} day{compOffBalance?.available === 1 ? '' : 's'}</strong>
          </Alert>

          {compOffWorkedDate &&
            (() => {
              const w = offDayWindow(compOffWorkedDate, compOffWindowPolicy);
              if (!w.min && !w.max) return null;
              const show = (ymd: string) =>
                new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
              return (
                <Alert tone="warning">
                  Date off can be{' '}
                  {w.min && w.max ? (
                    <>
                      from <strong>{show(w.min)}</strong> to <strong>{show(w.max)}</strong>
                    </>
                  ) : w.min ? (
                    <>
                      on or after <strong>{show(w.min)}</strong>
                    </>
                  ) : (
                    <>
                      on or before <strong>{show(w.max!)}</strong>
                    </>
                  )}{' '}
                  (Comp-Off policy).
                </Alert>
              );
            })()}

          {/* Pick-mode toggle — click a dot to choose which date the
              calendar's next click sets. Picking a worked date
              auto-advances to off-date mode. */}
          <div className="flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => setCompOffPickMode('worked')}
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition"
              style={{
                borderColor: compOffPickMode === 'worked' ? 'var(--color-success)' : 'var(--border-main)',
                color: 'var(--text-primary)',
                backgroundColor: compOffPickMode === 'worked' ? 'var(--color-success-bg)' : 'transparent',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--color-success)' }} />
              Date Worked
            </button>
            <button
              type="button"
              onClick={() => setCompOffPickMode('off')}
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition"
              style={{
                borderColor: compOffPickMode === 'off' ? 'var(--color-danger)' : 'var(--border-main)',
                color: 'var(--text-primary)',
                backgroundColor: compOffPickMode === 'off' ? 'var(--color-danger-bg)' : 'transparent',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--color-danger)' }} />
              Date Off
            </button>
          </div>

          {/* Inline calendar — click a date to set whichever dot is
              active above. Worked dates show green, the off date red. */}
          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => { if (compOffCalMonth === 0) { setCompOffCalMonth(11); setCompOffCalYear(compOffCalYear - 1); } else setCompOffCalMonth(compOffCalMonth - 1); }}
                className="rounded-md px-2 py-1 text-sm hover:opacity-70"
                style={{ color: 'var(--text-primary)' }}
              >
                ‹
              </button>
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {CAL_MONTH_NAMES[compOffCalMonth]} {compOffCalYear}
              </span>
              <button
                type="button"
                onClick={() => { if (compOffCalMonth === 11) { setCompOffCalMonth(0); setCompOffCalYear(compOffCalYear + 1); } else setCompOffCalMonth(compOffCalMonth + 1); }}
                className="rounded-md px-2 py-1 text-sm hover:opacity-70"
                style={{ color: 'var(--text-primary)' }}
              >
                ›
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {CAL_DOW.map((d) => (
                <div key={d} className="py-1 text-[11px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>{d}</div>
              ))}
              {(() => {
                const firstDow = new Date(Date.UTC(compOffCalYear, compOffCalMonth, 1)).getUTCDay();
                const daysInMonth = new Date(Date.UTC(compOffCalYear, compOffCalMonth + 1, 0)).getUTCDate();
                const cells: (number | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
                // The eligible-worked-dates list is attendance-based
                // (every OT-approved weekly-off/holiday day not yet
                // settled as comp-off) and has no 1:1 link to the
                // aggregate CompOffBalance pool — there can be more
                // eligible dates than days actually available to spend.
                // Only offer as many as the balance can back, earliest
                // first, so the calendar never dangles a date the
                // request would just fail on.
                const spendableWorkedDates = compOffEligibleDates
                  .slice()
                  .sort()
                  .slice(0, Math.floor(compOffBalance?.available ?? 0));
                const nowLocal = new Date();
                const todayIso = isoOf(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate());
                return cells.map((day, idx) => {
                  if (day === null) return <div key={`e${idx}`} />;
                  const dateStr = isoOf(compOffCalYear, compOffCalMonth, day);
                  const isWorked = dateStr === compOffWorkedDate;
                  const isOff = dateStr === compOffLeaveDate;
                  // "Eligible" worked dates are earning-eligibility (an
                  // OT-approved weekly-off/holiday day not yet settled as
                  // comp-off) — a separate concept from spend-eligibility
                  // (the aggregate CompOffBalance actually has a day to
                  // give). A date can look eligible here while the
                  // balance is still 0 if that day was never actually
                  // credited — so nothing is pickable at all once the
                  // balance runs out, regardless of what the calendar
                  // would otherwise highlight.
                  const hasNoBalance = !compOffBalance || compOffBalance.available <= 0;
                  const isEligibleWorked = spendableWorkedDates.includes(dateStr);
                  const disallowWorked = hasNoBalance || (compOffPickMode === 'worked' && !isEligibleWorked);
                  // Comp-Off master window around the day worked (the server checks the same).
                  const offWindow = compOffWorkedDate ? offDayWindow(compOffWorkedDate, compOffWindowPolicy) : { min: null, max: null };
                  // A past day is offered only when it was LOP / Absent — a
                  // comp-off taken late settles an unpaid day (the server
                  // checks the same). Today and later are always offered.
                  // The Leave Policy's back-dated rule and frozen months are
                  // still decided on the server.
                  const isPast = dateStr < todayIso;
                  const isPastUnpaid = isPast && compOffPastOffDates.includes(dateStr);
                  const disallowOff =
                    compOffPickMode === 'off' &&
                    (dateStr === compOffWorkedDate ||
                      (offWindow.max !== null && dateStr > offWindow.max) ||
                      (offWindow.min !== null && dateStr < offWindow.min) ||
                      (isPast && !isPastUnpaid));
                  return (
                    <button
                      key={dateStr}
                      type="button"
                      disabled={disallowWorked || disallowOff}
                      onClick={() => {
                        if (compOffPickMode === 'worked') {
                          setCompOffWorkedDate(dateStr);
                          if (compOffLeaveDate && compOffLeaveDate === dateStr) setCompOffLeaveDate('');
                          setCompOffPickMode('off');
                        } else {
                          setCompOffLeaveDate(dateStr);
                        }
                      }}
                      className="mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition disabled:opacity-30"
                      style={{
                        backgroundColor: isWorked ? 'var(--color-success)' : isOff ? 'var(--color-danger)' : 'transparent',
                        color: isWorked || isOff ? '#fff' : 'var(--text-primary)',
                        boxShadow:
                          !isWorked && !isOff && isEligibleWorked
                            ? 'inset 0 0 0 1.5px var(--color-success)'
                            : !isWorked && !isOff && compOffPickMode === 'off' && isPastUnpaid
                              ? 'inset 0 0 0 1.5px var(--color-danger)'
                              : undefined,
                      }}
                      title={isPastUnpaid ? 'LOP / Absent day' : undefined}
                    >
                      {day}
                    </button>
                  );
                });
              })()}
            </div>
          </div>

          {compOffPickMode === 'off' && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Past days can be picked only if they were LOP or Absent (ringed in red). Today and later days are always open.
            </p>
          )}

          {(compOffWorkedDate || compOffLeaveDate) && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <span className="rounded-full px-2.5 py-1 font-semibold" style={{ backgroundColor: compOffWorkedDate ? 'var(--color-success-bg)' : 'var(--bg-subtle)', color: compOffWorkedDate ? 'var(--color-success-text)' : 'var(--text-muted)' }}>
                {compOffWorkedDate ? new Date(compOffWorkedDate).getUTCDate() : '—'}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>→</span>
              <span className="rounded-full px-2.5 py-1 font-semibold" style={{ backgroundColor: compOffLeaveDate ? 'var(--color-danger-bg)' : 'var(--bg-subtle)', color: compOffLeaveDate ? 'var(--color-danger-text)' : 'var(--text-muted)' }}>
                {compOffLeaveDate ? new Date(compOffLeaveDate).getUTCDate() : '—'}
              </span>
            </div>
          )}

          {compOffBalance && compOffBalance.available <= 0 && (
            <p className="text-xs font-medium" style={{ color: 'var(--color-danger)' }}>
              You have no Comp-Off balance available right now.
            </p>
          )}
        </div>
      </OverlayModal>
    </div>
  );
}

export default function EssLeavePage() {
  return (
    <Suspense fallback={null}>
      <EssLeavePageInner />
    </Suspense>
  );
}
