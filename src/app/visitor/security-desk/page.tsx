'use client';

/**
 * Security desk — the gate operator's whole world in one screen: scan a QR,
 * see the visitor, capture the live photo, check in or out. KPI cards and a
 * live recent-activity feed frame the scan box; the latest gate photos sit
 * on the right like the reference layout.
 */

import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui';
import GateScanBox from '@/components/visitor/GateScanBox';
import { LogIn, LogOut, Users, Activity } from 'lucide-react';

interface DeskRow {
  id: number; gatePassNo: string; visitorName: string; status: string;
  checkInTime: string | null; checkOutTime: string | null; checkInGate: string | null; photoUrl: string | null;
}
interface DeskActivity {
  kpis: { recentCheckIns: number; checkOuts: number; inProgress: number; todaysPasses: number };
  recent: DeskRow[];
  photos: { id: number; visitorName: string; photoUrl: string; checkInTime: string }[];
}

const STATUS_TONE: Record<string, string> = {
  CHECKED_IN: 'bg-emerald-500/15 text-emerald-600',
  COMPLETED: 'bg-slate-500/15 text-slate-500',
  CHECKED_OUT: 'bg-slate-500/15 text-slate-500',
  APPROVED: 'bg-blue-500/15 text-blue-600',
  PENDING_APPROVAL: 'bg-amber-500/15 text-amber-600',
};

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—';
const fmtStatus = (s: string) => s.replace(/_/g, ' ');

export default function SecurityDeskPage() {
  const [desk, setDesk] = useState<DeskActivity | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/visitor/desk/activity');
    if (res.ok) setDesk(await res.json());
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const poll = setInterval(() => void load(), 30_000);
    return () => { clearTimeout(t); clearInterval(poll); };
  }, [load]);

  const kpis = [
    { icon: LogIn, label: 'Recent Check-ins', value: desk?.kpis.recentCheckIns, sub: 'today' },
    { icon: LogOut, label: 'Check-outs', value: desk?.kpis.checkOuts, sub: 'today' },
    { icon: Activity, label: 'In Progress', value: desk?.kpis.inProgress, sub: 'inside now' },
    { icon: Users, label: "Today's Passes", value: desk?.kpis.todaysPasses, sub: 'active' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Visitor"
        title="Security Desk"
        description="Scan the visitor's QR once to check in — scan it again to check out. The QR then expires."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left — scanner + stats + feed */}
        <div className="space-y-4 lg:col-span-2">
          <GateScanBox onDone={load} />

          {/* KPI cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <div className="flex items-center gap-1.5">
                  <k.icon className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
                  <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{k.label}</span>
                </div>
                <p className="mt-1.5 text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{k.value ?? '—'}</p>
                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{k.sub}</p>
              </div>
            ))}
          </div>

          {/* Recent activity */}
          <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <h3 className="border-b px-4 py-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              Recent Activity
            </h3>
            {(desk?.recent ?? []).length === 0 ? (
              <p className="px-4 py-6 text-xs" style={{ color: 'var(--text-muted)' }}>No gate activity yet today.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                      <th className="px-4 py-2">Visitor</th>
                      <th className="px-4 py-2">Check-In / Out</th>
                      <th className="px-4 py-2">Gate</th>
                      <th className="px-4 py-2">QR Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {desk!.recent.map((r) => (
                      <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{r.visitorName}</td>
                        <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {fmtTime(r.checkInTime)} / {fmtTime(r.checkOutTime)}
                        </td>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>{r.checkInGate ?? '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[r.status] ?? 'bg-slate-500/15 text-slate-500'}`}>
                            {fmtStatus(r.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right — latest photos */}
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <h3 className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Latest Photos Captured</h3>
          {(desk?.photos ?? []).length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>Photos appear here after check-in.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {desk!.photos.map((p) => (
                <figure key={p.id} className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- blob gate photo */}
                  <img src={p.photoUrl} alt={p.visitorName} className="h-24 w-full object-cover" />
                  <figcaption className="px-2 py-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {p.visitorName} · {fmtTime(p.checkInTime)}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
