'use client';

/**
 * Security desk — the gate operator's whole world in one screen: scan a QR,
 * see the visitor, capture the live photo, check in or out. KPI cards and a
 * live recent-activity feed frame the scan box; the latest gate photos sit
 * on the right like the reference layout.
 */

import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import GateScanBox from '@/components/visitor/GateScanBox';
import WalkInModal, { type WalkInResult } from '@/components/visitor/WalkInModal';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { LogIn, LogOut, Users, Activity, UserPlus } from 'lucide-react';

interface DeskRow {
  id: number; gatePassNo: string; visitorName: string; status: string;
  checkInTime: string | null; checkOutTime: string | null; checkInGate: string | null; photoUrl: string | null; gateName?: string | null;
  isWalkIn?: boolean; canCancel?: boolean; loadToken?: string | null;
}
interface DeskActivity {
  kpis: { recentCheckIns: number; checkOuts: number; inProgress: number; todaysPasses: number };
  gate?: string | null;
  unassigned?: boolean;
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
  const toast = useToast();
  const [desk, setDesk] = useState<DeskActivity | null>(null);
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  // Token of a walk-in just admitted (emergency policy) — handed to the scan box
  // so the guard goes straight to photo + check-in.
  const [autoToken, setAutoToken] = useState<string | null>(null);
  const [cancelRow, setCancelRow] = useState<DeskRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/visitor/desk/activity');
    if (res.ok) setDesk(await res.json());
  }, []);

  useEffect(() => {
    fetchCurrentUser().then(setMe).catch(() => {});
  }, []);

  const onWalkInCreated = (r: WalkInResult) => {
    void load();
    if (r.emergency) {
      toast.success(`${r.gatePassNo} admitted — capture the photo and check them in`);
      setAutoToken(null);
      setTimeout(() => setAutoToken(r.qrToken), 0);
    } else {
      toast.success(`${r.gatePassNo} sent for approval — the host and HR have been notified`);
    }
  };

  const cancelWalkIn = async () => {
    const row = cancelRow;
    setCancelRow(null);
    if (!row) return;
    const res = await fetch(`/api/visitor/gate-passes/${row.id}/cancel-walk-in`, { method: 'POST' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not cancel'); return; }
    toast.success(`${row.visitorName}'s walk-in cancelled`);
    void load();
  };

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
        title={desk?.gate ? `Security Desk — ${desk.gate}` : 'Security Desk'}
        actions={
          <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setWalkInOpen(true)} disabled={desk?.unassigned}>
            Walk-In
          </Button>
        }
        description={desk?.unassigned ? 'No gate is assigned to this login — ask the admin to set one (Admin → Users).' : "Scan the visitor's QR once to check in — scan it again to check out. The QR then expires."}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left — scanner + stats + feed */}
        <div className="space-y-4 lg:col-span-2">
          <GateScanBox onDone={load} autoToken={autoToken} />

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
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {desk!.recent.map((r) => (
                      <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                          {r.visitorName}
                          {r.isWalkIn && <span className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>Walk-in</span>}
                        </td>
                        <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {fmtTime(r.checkInTime)} / {fmtTime(r.checkOutTime)}
                        </td>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>{r.gateName ?? r.checkInGate ?? '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[r.status] ?? 'bg-slate-500/15 text-slate-500'}`}>
                            {fmtStatus(r.status)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {r.loadToken && (
                            <button type="button" onClick={() => { setAutoToken(null); setTimeout(() => setAutoToken(r.loadToken!), 0); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                              className="mr-3 text-xs font-semibold" style={{ color: 'var(--primary)' }}>Check in</button>
                          )}
                          {r.canCancel && (
                            <button type="button" onClick={() => setCancelRow(r)} className="text-xs font-semibold" style={{ color: 'var(--color-danger)' }}>Cancel</button>
                          )}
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

      <WalkInModal isOpen={walkInOpen} onClose={() => setWalkInOpen(false)} onCreated={onWalkInCreated} me={me} />
      <ConfirmDialog
        title="Cancel walk-in"
        message={cancelRow ? `Cancel the walk-in for ${cancelRow.visitorName} (${cancelRow.gatePassNo})? Use this if it was entered by mistake — the host is told it was cancelled.` : ''}
        isOpen={cancelRow !== null}
        onConfirm={() => void cancelWalkIn()}
        onClose={() => setCancelRow(null)}
      />
    </div>
  );
}
