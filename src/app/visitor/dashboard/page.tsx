'use client';

/**
 * Visitor dashboard — pass counts per visitor type and per directory party
 * (Supplier/Customer lists), food-coupon counts, and the check-in hour
 * pattern, for a chosen period. Weekly asks for a from→to range; daily takes
 * a single date. CSV + "Send to Finance" mail the breakup for deductions.
 */

import { useCallback, useEffect, useState } from 'react';
import { PageHeader, useToast } from '@/components/ui';
import { CalendarDays, Download, Send, Ticket, TrendingDown, TrendingUp, Users, UtensilsCrossed } from 'lucide-react';
import { RadialBarChart, RadialBar, PolarAngleAxis, ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import Link from 'next/link';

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

const PERIODS: { key: Period; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

const RING_COLORS = ['#3b82f6', '#f97316', '#a855f7', '#10b981', '#ef4444', '#eab308', '#06b6d4', '#ec4899'];
const HOURS = Array.from({ length: 10 }, (_, i) => `${String(9 + i).padStart(2, '0')}:00`);

const todayIso = () => new Date().toISOString().slice(0, 10);
const weekAgo = () => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);

export default function VisitorDashboardPage() {
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('daily');
  const [date, setDate] = useState(todayIso);
  const [fromDate, setFromDate] = useState(weekAgo);
  const [toDate, setToDate] = useState(todayIso);
  const [data, setData] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = period === 'weekly'
        ? `period=weekly&from=${fromDate}&to=${toDate}`
        : `period=${period}&date=${date}`;
      const res = await fetch(`/api/visitor/pass-stats?${q}`);
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [period, date, fromDate, toDate]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const downloadCsv = () => {
    if (!data) return;
    const lines = [
      'Party,Passes,Visitors,Food Coupons',
      ...Object.entries(data.byParty).map(([p, e]) => `"${p}",${e.passes},${e.visitors},${e.foodCoupons}`),
      `"TOTAL",${data.total},${data.visitors},${data.foodCoupons}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `visitor-${period}-${data.date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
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
  const maxType = Math.max(1, ...typeEntries.map(([, n]) => n));
  const ringData = typeEntries.map(([name, value], i) => ({ name, value, fill: RING_COLORS[i % RING_COLORS.length] }));
  const hourData = HOURS.map((h) => ({ hour: h, value: data?.byHour?.[h] ?? 0 }));
  const parties = Object.entries(data?.byParty ?? {}).sort((a, b) => b[1].passes - a[1].passes);

  const cardCls = 'rounded-xl border p-4';
  const cardStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' };
  const dateInput = 'h-9 rounded-lg border bg-transparent px-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]';
  const dateStyle = { borderColor: 'var(--border-main)', color: 'var(--text-primary)' };

  const Delta = ({ value }: { value: number | null }) =>
    value == null ? null : (
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${value >= 0 ? 'bg-emerald-500/15 text-emerald-600' : 'bg-rose-500/15 text-rose-500'}`}>
        {value >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
        {value >= 0 ? '+' : ''}{value}% vs prev
      </span>
    );

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Visitor" title="Visitor Dashboard"
        description="Pass counts per type and per supplier/customer, food coupons, for the selected period." />

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {PERIODS.map((p) => (
            <button key={p.key} type="button" onClick={() => setPeriod(p.key)}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
              style={period === p.key
                ? { backgroundColor: 'var(--primary)', color: '#fff' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }}>
              {p.label}
            </button>
          ))}
        </div>
        {period === 'weekly' ? (
          <div className="flex items-center gap-1.5">
            {[{ v: fromDate, s: setFromDate, ph: 'From' }, { v: toDate, s: setToDate, ph: 'To' }].map((d, i) => (
              <div key={i} className="flex items-center gap-1.5 rounded-lg border px-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <CalendarDays className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                <input type="date" value={d.v} onChange={(e) => e.target.value && d.s(e.target.value)} className={dateInput} style={dateStyle} aria-label={d.ph} />
              </div>
            ))}
          </div>
        ) : period === 'monthly' ? (
          <input type="month" value={date.slice(0, 7)} onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)} className={dateInput} style={dateStyle} />
        ) : period === 'yearly' ? (
          <select value={date.slice(0, 4)} onChange={(e) => setDate(`${e.target.value}-01-01`)} className={dateInput} style={dateStyle}>
            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        ) : (
          <div className="flex items-center gap-1.5 rounded-lg border px-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <CalendarDays className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={dateInput} style={dateStyle} />
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={downloadCsv} disabled={!data || data.total === 0}
            className="flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button type="button" onClick={() => void sendToFinance()} disabled={sending || !data}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--primary)' }}>
            <Send className="h-3.5 w-3.5" /> {sending ? 'Sending…' : 'Send to Finance'}
          </button>
        </div>
      </div>

      {data && <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Showing: {data.label}{loading ? ' · loading…' : ''}</p>}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { icon: Ticket, label: 'Passes', value: data?.total ?? '—', tint: '#3b82f6', delta: data?.delta ?? null },
          { icon: Users, label: 'Visitors', value: data?.visitors ?? '—', tint: '#10b981', delta: data?.delta ?? null },
          { icon: UtensilsCrossed, label: 'Food Coupons', value: data?.foodCoupons ?? '—', tint: '#d97706', delta: null },
        ].map((k) => (
          <div key={k.label} className={`${cardCls} flex items-center gap-3`} style={cardStyle}>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${k.tint}1f`, color: k.tint }}>
              <k.icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>{k.label}</span>
              <div className="flex items-center gap-2">
                <p className="text-2xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{k.value}</p>
                <Delta value={k.delta} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Radial — by type */}
        <div className={cardCls} style={cardStyle}>
          <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>By Visitor Type</h3>
          {typeEntries.length === 0 ? (
            <p className="flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>No passes in this period.</p>
          ) : (
            <>
              <div className="mx-auto h-48 w-48">
                <ResponsiveContainer>
                  <RadialBarChart cx="50%" cy="50%" innerRadius="25%" outerRadius="100%" barSize={10}
                    data={ringData} startAngle={90} endAngle={-270}>
                    <PolarAngleAxis type="number" domain={[0, maxType]} angleAxisId={0} tick={false} />
                    <RadialBar dataKey="value" cornerRadius={10} background={{ fill: 'var(--bg-subtle)' }} angleAxisId={0} />
                  </RadialBarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 space-y-1.5">
                {typeEntries.map(([t, n], i) => (
                  <li key={t} className="flex items-center gap-2 text-xs">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RING_COLORS[i % RING_COLORS.length] }} />
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{t}</span>
                    <span className="ml-auto rounded-full px-2 py-0.5 font-bold tabular-nums" style={{ backgroundColor: `${RING_COLORS[i % RING_COLORS.length]}1f`, color: RING_COLORS[i % RING_COLORS.length] }}>{n}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {/* Traffic + peak hours */}
        <div className="space-y-4">
          <div className={cardCls} style={cardStyle}>
            <h3 className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Real-time Traffic View</h3>
            {typeEntries.length === 0 ? (
              <p className="py-3 text-xs" style={{ color: 'var(--text-muted)' }}>No passes yet.</p>
            ) : (
              <ul className="space-y-2">
                {typeEntries.map(([t, n], i) => (
                  <li key={t} className="flex items-center justify-between text-sm">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{t}</span>
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-24 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <span className="block h-full rounded-full" style={{ width: `${(n / maxType) * 100}%`, backgroundColor: RING_COLORS[i % RING_COLORS.length] }} />
                      </span>
                      <span className="w-6 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{n}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={cardCls} style={cardStyle}>
            <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Peak Check-in Hours</h3>
            <div className="h-36">
              <ResponsiveContainer>
                <AreaChart data={hourData} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
                  <XAxis dataKey="hour" tick={{ fontSize: 9, fill: 'var(--text-muted)' }} interval={2} />
                  <YAxis tick={{ fontSize: 9, fill: 'var(--text-muted)' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ fontSize: 12 }} formatter={(v) => [v, 'Check-ins']} />
                  <Area type="monotone" dataKey="value" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* By party + popular */}
        <div className="space-y-4">
          <div className={cardCls} style={cardStyle}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>By Supplier / Customer</h3>
              <Link href="/visitor/directory" className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white" style={{ backgroundColor: 'var(--primary)' }}>
                + Add Party
              </Link>
            </div>
            {parties.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-8" style={{ borderColor: 'var(--border-main)' }}>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Empty — pick a directory name on the pass form to count per party.</p>
                <Link href="/visitor/directory" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>Open Directory →</Link>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    <th className="pb-2">Party</th>
                    <th className="pb-2 text-right">Passes</th>
                    <th className="pb-2 text-right">Food</th>
                  </tr>
                </thead>
                <tbody>
                  {parties.map(([party, e]) => (
                    <tr key={party} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{party}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.passes}</td>
                      <td className="py-2 text-right font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{e.foodCoupons}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {parties.length > 0 && (
            <div className={cardCls} style={cardStyle}>
              <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Popular Parties</h3>
              <ul className="space-y-2">
                {parties.slice(0, 4).map(([party, e]) => (
                  <li key={party} className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: 'var(--primary)' }}>
                      {party.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{party}</span>
                    <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{e.passes} pass{e.passes === 1 ? '' : 'es'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
