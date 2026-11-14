'use client';

/**
 * Visitor Overview (admin / HR) — everything about visitors in one place:
 * pass counts per type and per party, food coupons, the check-in hour pattern,
 * a gate-wise split, and the full visitor list — what was entered on the pass,
 * gate, check-in / check-out time and the gate photo — for a chosen period and
 * gate (or all gates). The visitor list downloads as CSV; "Send to Finance"
 * mails the party breakup for deductions.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, CardSkeleton, Drawer, EmptyState, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, StatusBadge, StatusFilterTabs, useToast, type BadgeTone } from '@/components/ui';
import { CalendarDays, Clock, DoorOpen, Download, RefreshCw, Search, Send, Ticket, Users, UtensilsCrossed } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { ReportAreaChart } from '@/components/ui/ReportCharts';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { localDateIso } from '@/lib/localTime';
import { fetchCurrentUser } from '@/lib/currentUser';
import DateInput from '@/components/ui/DateInput';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface Dash {
  label: string;
  date: string;
  total: number;
  visitors: number;
  foodCoupons: number;
  byType: Record<string, number>;
  byParty: Record<string, { passes: number; visitors: number; foodCoupons: number }>;
  byHour: Record<string, number>;
  prevTotal: number;
  delta: number | null;
}

interface Row {
  id: number; gatePassNo: string; passType: string; status: string;
  visitorName: string; mobileNo: string; email: string | null; address: string | null;
  visitorType: string | null; partyName: string | null; purpose: string | null; noOfPersons: number;
  host: string; hostCode: string | null; gateId: number | null; gateName: string | null;
  visitDate: string; validFrom: string; validTo: string; plannedInTime: string | null; plannedOutTime: string | null;
  vehicleNumber: string | null; foodRequired: boolean; isWalkIn: boolean;
  checkInTime: string | null; checkOutTime: string | null; photoUrl: string | null;
}
interface Overview {
  label: string; total: number; truncated: boolean;
  gates: { id: number; name: string }[];
  byGate: { id: number; name: string; passes: number; inside: number; visited: number; completed: number }[];
  unassigned: number;
  rows: Row[];
}

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING_APPROVAL: 'warning', APPROVED: 'info', CHECKED_IN: 'success', CHECKED_OUT: 'neutral',
  COMPLETED: 'neutral', REJECTED: 'danger', CANCELLED: 'danger', RETURNED: 'warning', EXPIRED: 'danger',
};
// Pass statuses seen on the overview; anything else that turns up (COMPLETED, EXPIRED) still gets its own tab.
const ROW_STATUSES = ['PENDING_APPROVAL', 'RETURNED', 'APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'REJECTED', 'CANCELLED'];
const ROW_TAB_TONES = { pending_approval: 'warning', returned: 'warning', approved: 'default', checked_in: 'success', checked_out: 'neutral' } as const;
const getRowStatus = (r: Row) => r.status;
const fmtStatus = (st: string) => st.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
const fmtDayTime = (iso: string | null) => (iso ? `${fmtDay(iso)} ${fmtTime(iso)}` : '—');
const PAGE = 25;

const PERIODS: { key: Period; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

const PREV_LABEL: Record<Period, string> = { daily: 'yesterday', weekly: 'prev. range', monthly: 'last month', yearly: 'last year' };

const TYPE_COLORS = ['#3b82f6', '#f97316', '#a855f7', '#10b981', '#ef4444', '#eab308', '#06b6d4', '#ec4899'];

const weekAgo = () => localDateIso(new Date(Date.now() - 6 * 86400000));
const titleCase = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** 08:00–20:00 by default, widened to cover any hour that actually has check-ins. */
function hourRange(byHour: Record<string, number>) {
  const hrs = Object.keys(byHour).map((k) => Number(k.slice(0, 2))).filter((n) => !Number.isNaN(n));
  const lo = Math.min(8, ...hrs);
  const hi = Math.max(20, ...hrs);
  return Array.from({ length: hi - lo + 1 }, (_, i) => `${String(lo + i).padStart(2, '0')}:00`);
}

/** Gate photo, falling back to the letter avatar when there is none or it fails to load. */
function VisitorAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) {
    // eslint-disable-next-line @next/next/no-img-element -- gate photo from the uploads route
    return <img src={photoUrl} alt="" onError={() => setFailed(true)} className="h-10 w-10 shrink-0 rounded-xl object-cover" />;
  }
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ backgroundColor: 'var(--primary)' }}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export default function VisitorOverviewPage() {
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('daily');
  const [date, setDate] = useState(() => localDateIso());
  const [fromDate, setFromDate] = useState(weekAgo);
  const [toDate, setToDate] = useState(() => localDateIso());
  const [data, setData] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [gateId, setGateId] = useState('');
  const [ov, setOv] = useState<Overview | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Row | null>(null);
  const allRows = useMemo(() => ov?.rows ?? [], [ov]);
  const tabs = useStatusTabs(allRows, getRowStatus, { statuses: ROW_STATUSES, tones: ROW_TAB_TONES });
  const pillTabs = { ...tabs, setValue: (v: string) => { tabs.setValue(v); setShown(PAGE); } };
  // Period and gate refetch from the server; these slice the loaded rows. Host department comes from the
  // employee directory (the row only has the host's name/code), so it's absent for logins that can't list employees.
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(
    () => [
      { key: 'visitorType', label: 'Visitor Types', get: (r) => r.visitorType, format: titleCase, width: 'w-48' },
      { key: 'purpose', label: 'Purposes', get: (r) => r.purpose, format: titleCase, width: 'w-48' },
      ...(dir.byCode.size > 0
        ? [{ key: 'hostDept', label: 'Host Departments', get: (r: Row) => (r.hostCode ? dir.byCode.get(r.hostCode)?.department : '') ?? '', width: 'w-52' } as FilterDef<Row>]
        : []),
    ],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);
  // Directory upkeep and the Finance mail are admin jobs — gate staff only
  // read the numbers. Same company-admin test the options API enforces.
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    fetchCurrentUser().then((u) => setCanManage(!!u && (u.isSuperAdmin || u.roleCode === 'company-admin'))).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const q = period === 'weekly'
        ? `period=weekly&from=${fromDate}&to=${toDate}`
        : `period=${period}&date=${date}`;
      const g = gateId ? `&gateId=${gateId}` : '';
      const [res, res2] = await Promise.all([
        fetch(`/api/visitor/pass-stats?${q}${g}`),
        fetch(`/api/visitor/overview?${q}${g}`),
      ]);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load visitor stats');
      setData(j);
      const j2 = await res2.json().catch(() => ({}));
      if (res2.ok) { setOv(j2); setShown(PAGE); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load visitor stats');
    } finally {
      setLoading(false);
    }
  }, [period, date, fromDate, toDate, gateId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  /** Every visitor in view: what was entered on the pass, gate, times and photo link. */
  // Each CSV is built once here and shared by its download and its Preview, so the preview is exactly the saved file.
  const visitorsCsv = (): { blob: Blob; filename: string } | null => {
    if (!ov || ov.rows.length === 0) return null;
    const head = ['Pass No', 'Type', 'Status', 'Visitor', 'Mobile', 'Email', 'Address', 'Visitor Type', 'Party', 'Purpose', 'Persons',
      'Host', 'Host Code', 'Gate', 'Visit Date', 'Planned In', 'Planned Out', 'Checked In', 'Checked Out', 'Vehicle', 'Food', 'Walk-in', 'Photo'];
    const photo = (u: string | null) => (u ? `${window.location.origin}${u}` : '');
    const lines = [
      head.join(','),
      ...ov.rows.map((r) => [
        r.gatePassNo, r.passType === 'GATE_PASS' ? 'Pass' : 'Permit', fmtStatus(r.status), r.visitorName, r.mobileNo, r.email, r.address,
        r.visitorType, r.partyName, r.purpose, r.noOfPersons, r.host, r.hostCode, r.gateName ?? 'Unassigned',
        fmtDay(r.visitDate), r.plannedInTime ?? '', r.plannedOutTime ?? '', fmtDayTime(r.checkInTime), fmtDayTime(r.checkOutTime),
        r.vehicleNumber, r.foodRequired ? 'Yes' : 'No', r.isWalkIn ? 'Yes' : 'No', photo(r.photoUrl),
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    return { blob, filename: visitorsFileName() };
  };
  const visitorsFileName = () => {
    const gateTag = gateId ? `-${(ov?.gates.find((g) => String(g.id) === gateId)?.name ?? 'gate').replace(/\W+/g, '_')}` : '';
    return `visitors-${period}${gateTag}-${data?.date ?? localDateIso()}.csv`;
  };

  const partyCsv = (): { blob: Blob; filename: string } | null => {
    if (!data) return null;
    const lines = [
      'Party,Passes,Visitors,Food Coupons',
      ...Object.entries(data.byParty).map(([p, e]) => `"${p}",${e.passes},${e.visitors},${e.foodCoupons}`),
      `"TOTAL",${data.total},${data.visitors},${data.foodCoupons}`,
    ];
    return { blob: new Blob([lines.join('\n')], { type: 'text/csv' }), filename: `visitor-${period}-${data.date}.csv` };
  };

  const saveCsv = (file: { blob: Blob; filename: string } | null) => {
    if (!file) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file.blob);
    a.download = file.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000); // Safari cancels the download if revoked at once
  };
  const downloadVisitorsCsv = () => saveCsv(visitorsCsv());
  const downloadPartyCsv = () => saveCsv(partyCsv());
  const csvSource = (build: () => { blob: Blob } | null) => async () => {
    const file = build();
    if (!file) throw new Error('Nothing to preview.');
    return file.blob;
  };

  const sendToFinance = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/visitor/pass-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(period === 'weekly' ? { period, from: fromDate, to: toDate } : { period, date }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(j.error ?? 'Send failed'); return; }
      toast.success(`Sent to ${(j.sentTo ?? []).join(', ')}`);
    } finally {
      setSending(false);
    }
  };

  const typeEntries = Object.entries(data?.byType ?? {}).sort((a, b) => b[1] - a[1]);
  const typeTotal = typeEntries.reduce((s, [, n]) => s + n, 0);
  const donut = typeEntries.map(([name, value], i) => ({ name: titleCase(name), value, fill: TYPE_COLORS[i % TYPE_COLORS.length] }));
  const hourData = hourRange(data?.byHour ?? {}).map((h) => ({ hour: h, value: data?.byHour?.[h] ?? 0 }));
  const checkIns = hourData.reduce((s, d) => s + d.value, 0);
  const peak = hourData.reduce((best, d) => (d.value > best.value ? d : best), { hour: '', value: 0 });
  const parties = Object.entries(data?.byParty ?? {}).sort((a, b) => b[1].passes - a[1].passes);
  const maxPartyPasses = Math.max(1, ...parties.map(([, e]) => e.passes));

  const inputCls = 'h-9 rounded-lg border bg-transparent px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]';
  const inputStyle = { borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' };

  const trend = data?.delta == null
    ? undefined
    : { direction: data.delta > 0 ? 'up' as const : data.delta < 0 ? 'down' as const : 'neutral' as const, value: `${data.delta > 0 ? '+' : ''}${data.delta}%`, label: `vs ${PREV_LABEL[period]}` };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Visitor"
        title="Visitor Overview"
        description="Every visitor by period and gate — what was entered on the pass, check-in and check-out times, and photos. Download it any time."
        actions={
          <>
            <PreviewButton
              source={csvSource(visitorsCsv)}
              title="Visitors — download"
              fileName={visitorsFileName()}
              size="sm"
              disabled={!ov || ov.rows.length === 0}
            />
            <Button variant="secondary" size="sm" leftIcon={<Download className="h-3.5 w-3.5" />} onClick={downloadVisitorsCsv} disabled={!ov || ov.rows.length === 0}>
              Download visitors
            </Button>
            {canManage && (
              <Button variant="primary" size="sm" leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void sendToFinance()} loading={sending} disabled={!data}>
                Send to Finance
              </Button>
            )}
          </>
        }
      />

      {/* Period toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div role="tablist" aria-label="Period" className="flex rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          {PERIODS.map((p) => {
            const on = period === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setPeriod(p.key)}
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all"
                style={on
                  ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }
                  : { color: 'var(--text-secondary)' }}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          {period === 'weekly' ? (
            <>
              <DateInput aria-label="From" value={fromDate} max={toDate} onChange={(e) => e.target.value && setFromDate(e.target.value)} className={inputCls} style={inputStyle} />
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>to</span>
              <DateInput aria-label="To" value={toDate} min={fromDate} onChange={(e) => e.target.value && setToDate(e.target.value)} className={inputCls} style={inputStyle} />
            </>
          ) : period === 'monthly' ? (
            <input type="month" aria-label="Month" value={date.slice(0, 7)} onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)} className={inputCls} style={inputStyle} />
          ) : period === 'yearly' ? (
            <select aria-label="Year" value={date.slice(0, 4)} onChange={(e) => setDate(`${e.target.value}-01-01`)} className={inputCls} style={inputStyle}>
              {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          ) : (
            <DateInput aria-label="Date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={inputCls} style={inputStyle} />
          )}
        </div>

        <div className="flex items-center gap-2">
          <DoorOpen className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          <select aria-label="Gate" value={gateId} onChange={(e) => setGateId(e.target.value)} className={inputCls} style={inputStyle}>
            <option value="">All gates (overall)</option>
            {(ov?.gates ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>

        <div className="ml-auto flex items-center gap-2 pr-1">
          {data && (
            <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
              {data.label}
            </span>
          )}
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error ? (
        <SectionCard>
          <EmptyState
            title="Couldn't load visitor stats"
            description={error}
            action={<Button variant="secondary" size="sm" onClick={() => void load()}>Retry</Button>}
          />
        </SectionCard>
      ) : !data && loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)}</div>
          <div className="grid gap-4 lg:grid-cols-3"><CardSkeleton /><div className="lg:col-span-2"><CardSkeleton /></div></div>
        </div>
      ) : (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* KPIs */}
          <KPIGrid columns={4}>
            <KPICard label="Passes" value={data?.total ?? 0} tone="info" icon={<Ticket className="h-5 w-5" />} trend={trend}
              subtitle={data ? `${data.prevTotal} ${PREV_LABEL[period]}` : undefined} />
            <KPICard label="Visitors" value={data?.visitors ?? 0} tone="success" icon={<Users className="h-5 w-5" />}
              subtitle={data && data.total > 0 ? `${(data.visitors / data.total).toFixed(1)} per pass` : 'Head-count on passes'} />
            <KPICard label="Food Coupons" value={data?.foodCoupons ?? 0} tone="warning" icon={<UtensilsCrossed className="h-5 w-5" />}
              subtitle="Billed to supplier / customer" />
            <KPICard label="Peak Check-in" value={peak.value > 0 ? peak.hour : '—'} tone="accent" icon={<Clock className="h-5 w-5" />}
              subtitle={peak.value > 0 ? `${peak.value} of ${checkIns} check-ins` : 'No check-ins yet'} />
          </KPIGrid>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* By visitor type — donut */}
            <SectionCard title="By Visitor Type" description="Share of passes">
              {typeEntries.length === 0 ? (
                <EmptyState compact title="No passes" description="Nothing booked in this period." icon={<Ticket className="h-5 w-5" />} />
              ) : (
                <div className="space-y-4">
                  <div className="relative mx-auto h-44 w-44">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={donut} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="100%" paddingAngle={donut.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false}>
                          {donut.map((d) => <Cell key={d.name} fill={d.fill} />)}
                        </Pie>
                        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v) => [v, 'Passes']} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-3xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{typeTotal}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>Passes</span>
                    </div>
                  </div>
                  <ul className="space-y-2.5">
                    {donut.map((d) => {
                      const pct = Math.round((d.value / Math.max(1, typeTotal)) * 100);
                      return (
                        <li key={d.name} className="space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: d.fill }} />
                            <span className="flex-1 truncate font-medium" style={{ color: 'var(--text-primary)' }}>{d.name}</span>
                            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{pct}%</span>
                            <span className="w-6 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.value}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: d.fill }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </SectionCard>

            {/* Check-in hours */}
            <div className="lg:col-span-2">
              <SectionCard
                title="Check-ins by Hour"
                description={checkIns > 0 ? `${checkIns} gate check-in${checkIns === 1 ? '' : 's'} · peak at ${peak.hour}` : 'Gate check-ins recorded at the security desk'}
              >
                {checkIns === 0 ? (
                  <EmptyState compact title="No check-ins yet" description="Bars fill in as visitors are checked in at the gate." icon={<Clock className="h-5 w-5" />} />
                ) : (
                  <div className="h-64">
                    <ReportAreaChart data={hourData} xKey="hour" yKey="value" seriesName="Check-ins" />
                  </div>
                )}
              </SectionCard>
            </div>
          </div>

          {/* Gate-wise split — only meaningful across all gates */}
          {ov && !gateId && ov.byGate.length > 0 && (
            <SectionCard title="Gate-wise" description="How the period split across your gates — click a gate to filter" flush count={ov.byGate.length}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                      <th className="px-4 py-2.5">Gate</th>
                      <th className="px-4 py-2.5 text-right">Passes</th>
                      <th className="px-4 py-2.5 text-right">Visited</th>
                      <th className="px-4 py-2.5 text-right">Inside now</th>
                      <th className="px-4 py-2.5 text-right">Completed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ov.byGate.map((g) => (
                      <tr key={g.id} className="cursor-pointer border-t hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }} onClick={() => setGateId(String(g.id))}>
                        <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{g.name}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{g.passes}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{g.visited}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums" style={{ color: g.inside ? 'var(--color-success)' : undefined }}>{g.inside}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{g.completed}</td>
                      </tr>
                    ))}
                    {ov.unassigned > 0 && (
                      <tr className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                        <td className="px-4 py-2.5 italic">No gate assigned</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{ov.unassigned}</td>
                        <td colSpan={3} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* Visitor details */}
          <SectionCard
            title="Visitors"
            description={ov ? `${ov.label}${gateId ? ` · ${ov.gates.find((g) => String(g.id) === gateId)?.name ?? ''}` : ' · all gates'} — click a row for everything entered on the pass` : undefined}
            count={ov?.total}
            flush={(ov?.rows.length ?? 0) > 0}
            actions={
              <div className="flex h-8 items-center gap-2 rounded-lg border px-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                <input value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder="Name, mobile, pass no, host…"
                  className="w-48 bg-transparent text-xs focus:outline-none" style={{ color: 'var(--text-primary)' }} />
              </div>
            }
          >
            {ov && ov.rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-4 pb-1 pt-3"><StatusFilterTabs tabs={pillTabs} className="" />{f.controls}</div>
            )}
            {(() => {
              const needle = query.trim().toLowerCase();
              const rows = f.filtered.filter((r) => !needle || [r.visitorName, r.mobileNo, r.gatePassNo, r.host, r.partyName, r.purpose, r.gateName].some((x) => (x ?? '').toLowerCase().includes(needle)));
              if (!ov || rows.length === 0) {
                return <EmptyState compact title="No visitors" description={needle || tabs.value || f.activeCount > 0 ? 'Nothing matches your search or filters.' : 'No passes in this period for the selected gate.'} icon={<Users className="h-5 w-5" />} />;
              }
              return (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                          <th className="px-4 py-2.5">Visitor</th>
                          <th className="px-4 py-2.5">Pass</th>
                          <th className="px-4 py-2.5">Host</th>
                          <th className="px-4 py-2.5">Gate</th>
                          <th className="px-4 py-2.5">Planned</th>
                          <th className="px-4 py-2.5">Check-in</th>
                          <th className="px-4 py-2.5">Check-out</th>
                          <th className="px-4 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, shown).map((r) => (
                          <tr key={r.id} className="cursor-pointer border-t hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }} onClick={() => setSelected(r)}>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-3">
                                <VisitorAvatar name={r.visitorName} photoUrl={r.photoUrl} />
                                <div className="min-w-0">
                                  <p className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{r.visitorName}{r.noOfPersons > 1 ? ` +${r.noOfPersons - 1}` : ''}</p>
                                  <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.mobileNo}{r.partyName ? ` · ${r.partyName}` : r.visitorType ? ` · ${titleCase(r.visitorType)}` : ''}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.gatePassNo}</p>
                              <p>{r.purpose ? titleCase(r.purpose) : '—'}</p>
                            </td>
                            <td className="px-4 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{r.host}</td>
                            <td className="px-4 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{r.gateName ?? '—'}</td>
                            <td className="px-4 py-2.5 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              <p>{fmtDay(r.visitDate)}</p>
                              <p style={{ color: 'var(--text-muted)' }}>{r.plannedInTime ?? fmtTime(r.validFrom)} – {r.plannedOutTime ?? fmtTime(r.validTo)}</p>
                            </td>
                            <td className="px-4 py-2.5 text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtTime(r.checkInTime)}</td>
                            <td className="px-4 py-2.5 text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtTime(r.checkOutTime)}</td>
                            <td className="px-4 py-2.5"><StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{fmtStatus(r.status)}</StatusBadge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between border-t px-4 py-2.5 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                    <span>Showing {Math.min(shown, rows.length)} of {rows.length}{ov.truncated ? ' (first 2000 — narrow the period to see the rest)' : ''}</span>
                    {shown < rows.length && (
                      <button type="button" onClick={() => setShown((n) => n + PAGE)} className="font-semibold" style={{ color: 'var(--primary)' }}>Show more</button>
                    )}
                  </div>
                </>
              );
            })()}
          </SectionCard>

          {/* By supplier / customer */}
          <SectionCard
            title="By Supplier / Customer"
            description="Passes and food coupons per directory party — the breakup sent to Finance"
            count={parties.length || undefined}
            actions={
              <div className="flex items-center gap-2">
                {parties.length > 0 && data && (
                  <PreviewButton
                    source={csvSource(partyCsv)}
                    title="Party breakup — download"
                    fileName={`visitor-${period}-${data.date}.csv`}
                    variant="chip"
                  />
                )}
                {parties.length > 0 && (
                  <button type="button" onClick={downloadPartyCsv} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                    style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <Download className="h-3.5 w-3.5" /> Party breakup
                  </button>
                )}
              </div>
            }
            flush={parties.length > 0}
          >
            {parties.length === 0 ? (
              <EmptyState
                compact
                title="No party-linked passes"
                description="Passes and food are counted per party once passes carry a party name."
                icon={<Users className="h-5 w-5" />}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                      <th className="px-4 py-2.5">Party</th>
                      <th className="px-4 py-2.5">Share</th>
                      <th className="px-4 py-2.5 text-right">Passes</th>
                      <th className="px-4 py-2.5 text-right">Visitors</th>
                      <th className="px-4 py-2.5 text-right">Food Coupons</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parties.map(([party, e], i) => (
                      <tr key={party} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ backgroundColor: TYPE_COLORS[i % TYPE_COLORS.length] }}>
                              {party.charAt(0).toUpperCase()}
                            </span>
                            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{party}</span>
                          </div>
                        </td>
                        <td className="w-1/4 px-4 py-2.5">
                          <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                            <div className="h-full rounded-full" style={{ width: `${(e.passes / maxPartyPasses) * 100}%`, backgroundColor: TYPE_COLORS[i % TYPE_COLORS.length] }} />
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.passes}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.visitors}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{e.foodCoupons}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-semibold" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                      <td className="px-4 py-2.5" colSpan={2} style={{ color: 'var(--text-primary)' }}>Total</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{parties.reduce((s, [, e]) => s + e.passes, 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{parties.reduce((s, [, e]) => s + e.visitors, 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--primary)' }}>{parties.reduce((s, [, e]) => s + e.foodCoupons, 0)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      <Drawer open={selected !== null} onClose={() => setSelected(null)} width="md"
        title={selected?.visitorName ?? ''} subtitle={selected ? `${selected.gatePassNo} · ${fmtStatus(selected.status)}` : undefined}>
        {selected && (
          <div className="space-y-4">
            {selected.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- gate photo from the uploads route
              <img src={selected.photoUrl} alt={selected.visitorName} className="h-56 w-full rounded-2xl object-cover" />
            ) : (
              <div className="flex h-32 items-center justify-center rounded-2xl text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>No photo captured yet</div>
            )}
            {[
              { title: 'Movement', rows: [
                ['Gate', selected.gateName ?? 'Not assigned'],
                ['Checked in', fmtDayTime(selected.checkInTime)],
                ['Checked out', fmtDayTime(selected.checkOutTime)],
                ['Planned', `${fmtDay(selected.visitDate)} · ${selected.plannedInTime ?? fmtTime(selected.validFrom)} – ${selected.plannedOutTime ?? fmtTime(selected.validTo)}`],
                ...(selected.isWalkIn ? [['Walk-in', 'Yes']] : []),
              ] },
              { title: 'Entered on the pass', rows: [
                ['Visitor', selected.visitorName],
                ['Mobile', selected.mobileNo],
                ['Email', selected.email ?? '—'],
                ['Address', selected.address ?? '—'],
                ['Visitor type', selected.visitorType ? titleCase(selected.visitorType) : '—'],
                ['Party', selected.partyName ?? '—'],
                ['Purpose', selected.purpose ? titleCase(selected.purpose) : '—'],
                ['Persons', String(selected.noOfPersons)],
                ['Vehicle', selected.vehicleNumber ?? '—'],
                ['Food', selected.foodRequired ? 'Yes' : 'No'],
                ['Pass type', selected.passType === 'GATE_PASS' ? 'Pass' : 'Permit'],
              ] },
              { title: 'Host', rows: [
                ['Person to meet', selected.host],
                ['Employee code', selected.hostCode ?? '—'],
              ] },
            ].map((g) => (
              <div key={g.title}>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>{g.title}</p>
                <dl className="divide-y rounded-xl border text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  {g.rows.map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                      <dt style={{ color: 'var(--text-muted)' }}>{k}</dt>
                      <dd className="text-right font-medium" style={{ color: 'var(--text-primary)' }}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}
