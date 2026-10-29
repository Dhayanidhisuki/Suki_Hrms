'use client';

/**
 * Security Dashboard — the gate's live view.
 *  - A gate login (role security) sees only its own gate: the header names the
 *    gate and every number/list is that gate's.
 *  - The Security Lead (role security-lead), and admin/HR, see all gates with a
 *    gate filter and a card per gate.
 * Opens with a console header for the shared logins (the signed-in person's
 * profile for anyone else), then today's gate numbers, who is inside right now, passes about to
 * expire and the per-gate split. Refreshes itself every minute.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, ArrowRight, Ban, CalendarClock, Clock, DoorOpen, LayoutDashboard, LogIn, LogOut,
  PackageCheck, RefreshCw, ShieldCheck, Timer, UserCheck, Users,
} from 'lucide-react';
import { Button, CardSkeleton, EmptyState, KPICard, SectionCard, StatusBadge } from '@/components/ui';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { empId } from '@/lib/employeeId';

interface InsideVisitor {
  gateName?: string | null;
  id: number;
  gatePassNo: string;
  visitorName: string;
  visitorType: string | null;
  host: string;
  checkInTime: string | null;
  checkInGate: string | null;
  isWalkIn: boolean;
  overdue: boolean;
}

interface ExpiringPass {
  id: number;
  gatePassNo: string;
  visitorName: string;
  validTo: string;
  host: string;
}

interface GateCard { id: number; name: string; inside: number; checkinsToday: number; expectedToday: number; overdue: number }

interface DashboardData {
  scope?: { mode: 'all' | 'gate' | 'unassigned'; gateId: number | null; gateName: string | null };
  gates?: GateCard[];
  visitor: {
    expectedToday: number;
    yetToArriveToday?: number;
    inside: number;
    pendingApprovals: number;
    overdue: number;
    todaysCheckins: number;
    todaysCheckouts: number;
    deniedScansToday?: number;
    avgStayMinutes?: number | null;
    insideList?: InsideVisitor[];
    expiringPasses?: ExpiringPass[];
    gateWise?: { gate: string; count: number }[];
    statusBreakdown: Record<string, number>;
  };
  material: {
    todaysGnr: number;
    statusBreakdown: Record<string, number>;
  };
}

interface Profile {
  firstName: string;
  lastName: string | null;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  designation: string | null;
  department: string | null;
  companyName: string | null;
}

const REFRESH_MS = 60_000;

const timeOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—';

function since(iso: string | null, now: number) {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function greeting(h: number) {
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function ProfileHero({ me, profile, now, scopeGate }: { me: CurrentUser | null; profile: Profile | null; now: Date; scopeGate: string | null }) {
  const [photoOk, setPhotoOk] = useState(true);
  const name = profile ? [profile.firstName, profile.lastName].filter(Boolean).join(' ') : me?.employeeName ?? me?.email ?? '';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'S';
  const meta = [profile?.designation, profile?.department].filter(Boolean).join(' · ');
  const code = (profile && empId(profile)) || me?.employeeCode;
  // The Security login is one shared ID that every third-party guard uses at
  // every gate — it isn't a person, so it gets a gate console header rather
  // than a profile card, and no ESS link.
  const isGateLogin = me?.roleCode === 'security';
  const isLead = me?.roleCode === 'security-lead';
  const shared = isGateLogin || isLead;
  const gateName = scopeGate ?? me?.gateName ?? null;

  if (shared) {
    return (
      <div
        className="relative overflow-hidden rounded-2xl border p-5"
        style={{ borderColor: 'var(--border-main)', background: 'linear-gradient(120deg, var(--primary-light), var(--bg-card) 60%)' }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-white" style={{ backgroundColor: 'var(--primary)' }}>
            <ShieldCheck className="h-8 w-8" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>{isLead ? 'Security Lead Console' : 'Gate Security Console'}</p>
            <h1 className="truncate text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              {isLead ? `${greeting(now.getHours())}, Security Lead` : gateName ? `${gateName} — ${greeting(now.getHours()).toLowerCase()}` : `${greeting(now.getHours())}, Security Team`}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: 'var(--color-success)' }} /> On duty
              </span>
              <span>{isLead ? 'All gates · scan any pass at any gate' : gateName ? `Scans passes issued for ${gateName} only` : 'No gate assigned to this login'}</span>
              {me?.companyName && <span>{me.companyName}</span>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="text-right">
              <p className="text-2xl font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
                {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            </div>
            <Link href="/visitor/security-desk" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--primary)' }}>
              <DoorOpen className="h-3.5 w-3.5" /> Open Security Desk
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative overflow-hidden rounded-2xl border p-5"
      style={{ borderColor: 'var(--border-main)', background: 'linear-gradient(120deg, var(--primary-light), var(--bg-card) 60%)' }}
    >
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative h-16 w-16 shrink-0">
          {me?.employeeId && photoOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/api/workforce/my-profile/photo" alt="" onError={() => setPhotoOk(false)}
              className="h-16 w-16 rounded-2xl object-cover ring-2 ring-white" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-bold text-white" style={{ backgroundColor: 'var(--primary)' }}>
              {initials}
            </div>
          )}
          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full text-white ring-2 ring-white" style={{ backgroundColor: 'var(--color-success)' }}>
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>{greeting(now.getHours())},</p>
          <h1 className="truncate text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{name || 'Security'}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {meta && <span>{meta}</span>}
            {code && (
              <span className="rounded-md px-1.5 py-0.5 font-mono text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                {code}
              </span>
            )}
            {(profile?.companyName ?? me?.companyName) && <span>{profile?.companyName ?? me?.companyName}</span>}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="text-right">
            <p className="text-2xl font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
              {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
          </div>
          <div className="flex gap-2">
            {me?.employeeId && (
              <Link href="/ess/dashboard" className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
                <LayoutDashboard className="h-3.5 w-3.5" /> My Dashboard
              </Link>
            )}
            <Link href="/visitor/security-desk" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--primary)' }}>
              <DoorOpen className="h-3.5 w-3.5" /> Open Security Desk
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VisitorDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Lead / admin / HR only: narrow every number to one gate (the server pins a
  // gate login to its own gate regardless of this).
  const [gateFilter, setGateFilter] = useState('');
  const [gateList, setGateList] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/visitor/dashboard${gateFilter ? `?gateId=${gateFilter}` : ''}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          (json && typeof json.error === 'string' && json.error)
            || (res.status === 403 ? 'You do not have permission to view the security dashboard.' : `Failed to load dashboard (${res.status})`),
        );
      }
      if (!json?.visitor || !json?.material) throw new Error('Failed to load dashboard');
      setData(json as DashboardData);
      setError(null);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [gateFilter]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const poll = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    const clock = setInterval(() => setNow(new Date()), 30_000);
    fetch('/api/visitor/gates').then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data: { id: number; name: string }[] }) => setGateList((j.data ?? []).map((g) => ({ id: String(g.id), name: g.name })))).catch(() => {});
    fetchCurrentUser().then((u) => {
      setMe(u);
      if (u?.employeeId && u.roleCode !== 'security') {
        fetch('/api/workforce/my-profile').then((r) => (r.ok ? r.json() : null)).then((p) => p && setProfile(p)).catch(() => {});
      }
    }).catch(() => {});
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock); };
  }, [load]);

  // Gate staff can't open the HR reports / approval screens, so their
  // cards don't link out; admins viewing the same page keep the drill-downs.
  const isGuard = me?.roleCode === 'security' || me?.roleCode === 'security-lead';
  const v = data?.visitor;
  const inside = v?.insideList ?? [];
  const expiring = v?.expiringPasses ?? [];
  const gates = [...(v?.gateWise ?? [])].sort((a, b) => b.count - a.count);
  const maxGate = Math.max(1, ...gates.map((g) => g.count));
  const nowMs = now.getTime();

  return (
    <div className="space-y-5">
      <ProfileHero me={me} profile={profile} now={now} scopeGate={data?.scope?.mode === 'gate' ? data.scope.gateName : null} />

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            {data?.scope?.gateName ? `${data.scope.gateName} today` : 'All gates today'}
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Live visitor and material movement{updatedAt ? ` · updated ${updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </p>
        </div>
        <button type="button" onClick={() => void load()} aria-label="Refresh"
          className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-muted)' }}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {data?.scope?.mode === 'unassigned' && (
        <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>
          No gate is assigned to this login, so no passes are shown. Ask the admin to set a gate on this user (Admin → Users).
        </div>
      )}

      {/* All-gates viewers: filter chips + a card per gate */}
      {data && data.scope?.mode === 'all' && (gateList.length > 0 || (data.gates?.length ?? 0) > 0) ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[{ id: '', name: 'All gates' }, ...gateList].map((g) => {
              const on = gateFilter === g.id;
              return (
                <button key={g.id || 'all'} type="button" onClick={() => setGateFilter(g.id)}
                  className="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors"
                  style={on ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' } : { borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}>
                  {g.name}
                </button>
              );
            })}
          </div>
          {!gateFilter && (data.gates?.length ?? 0) > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {data.gates!.map((g) => (
                <button key={g.id} type="button" onClick={() => setGateFilter(String(g.id))}
                  className="rounded-2xl border p-4 text-left transition hover:shadow-md" style={{ borderColor: g.overdue ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}><DoorOpen className="h-4 w-4" /></span>
                    <span className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{g.name}</span>
                    {g.overdue > 0 && <span className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>{g.overdue} overdue</span>}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {([['Inside', g.inside], ['In today', g.checkinsToday], ['Expected', g.expectedToday]] as const).map(([k, n]) => (
                      <div key={k}><p className="text-xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{n}</p><p className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{k}</p></div>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {error && !data ? (
        <SectionCard>
          <EmptyState title="Dashboard unavailable" description={error}
            action={<Button variant="secondary" size="sm" onClick={() => void load()}>Retry</Button>} />
        </SectionCard>
      ) : !data ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)}</div>
      ) : (
        <>
          {/* Today's numbers */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KPICard label="Expected Today" value={v!.expectedToday} tone="info" icon={<CalendarClock className="h-5 w-5" />}
              subtitle={v!.yetToArriveToday != null ? `${v!.yetToArriveToday} yet to arrive` : undefined} />
            <KPICard label="Inside Now" value={v!.inside} tone="success" icon={<Users className="h-5 w-5" />}
              subtitle={v!.inside ? `${inside.filter((x) => x.isWalkIn).length} walk-in` : 'Premises clear'} />
            <KPICard label="Overdue" value={v!.overdue} tone="danger" highlight={v!.overdue > 0} icon={<AlertTriangle className="h-5 w-5" />}
              subtitle={v!.overdue ? 'Past their pass window' : 'Nobody overstaying'} subtitleTone={v!.overdue ? 'danger' : undefined} />
            <KPICard label="Denied Scans" value={v!.deniedScansToday ?? 0} tone="warning" highlight={(v!.deniedScansToday ?? 0) > 0} icon={<Ban className="h-5 w-5" />}
              subtitle="Rejected at the gate today" />
            <KPICard label="Check-ins" value={v!.todaysCheckins} tone="success" icon={<LogIn className="h-5 w-5" />} subtitle="Inward today" />
            <KPICard label="Check-outs" value={v!.todaysCheckouts} tone="accent" icon={<LogOut className="h-5 w-5" />} subtitle="Outward today" />
            <KPICard label="Avg Stay" value={v!.avgStayMinutes != null ? `${v!.avgStayMinutes} min` : '—'} tone="info" icon={<Timer className="h-5 w-5" />}
              subtitle="Completed visits today" />
            {!isGuard && (
              <KPICard label="Material (GNR)" value={data.material.todaysGnr} tone="accent" icon={<PackageCheck className="h-5 w-5" />}
                subtitle="Gate number entries today" />
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            {/* Inside right now */}
            <div className="xl:col-span-2">
              <SectionCard title="Visitors Currently Inside" description="Oldest check-in first — check them out at the desk" count={inside.length || undefined} flush={inside.length > 0}
                actions={<Link href="/visitor/security-desk" className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--primary)' }}>Security Desk <ArrowRight className="h-3.5 w-3.5" /></Link>}>
                {inside.length === 0 ? (
                  <EmptyState compact title="No visitors inside" description="Everyone checked in today has left the premises." icon={<UserCheck className="h-5 w-5" />} />
                ) : (
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                          <th className="px-4 py-2.5">Visitor</th>
                          <th className="px-4 py-2.5">Host</th>
                          <th className="px-4 py-2.5">In</th>
                          <th className="px-4 py-2.5">Gate</th>
                          <th className="px-4 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inside.map((x) => (
                          <tr key={x.id} className="border-t" style={{ borderColor: 'var(--border-main)', backgroundColor: x.overdue ? 'var(--color-danger-bg)' : undefined }}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{x.visitorName}</p>
                              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{x.gatePassNo}{x.visitorType ? ` · ${x.visitorType}` : ''}</p>
                            </td>
                            <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>{x.host}</td>
                            <td className="px-4 py-2.5 tabular-nums">
                              <p style={{ color: 'var(--text-primary)' }}>{timeOf(x.checkInTime)}</p>
                              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{since(x.checkInTime, nowMs)} inside</p>
                            </td>
                            <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>{x.gateName ?? x.checkInGate ?? '—'}</td>
                            <td className="px-4 py-2.5">
                              {x.overdue
                                ? <StatusBadge tone="danger">Overdue</StatusBadge>
                                : x.isWalkIn ? <StatusBadge tone="warning">Walk-in</StatusBadge> : <StatusBadge tone="success">On time</StatusBadge>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            </div>

            <div className="space-y-4">
              {/* Expiring */}
              <SectionCard title="Expiring Within 4 Hours" description="Approved passes whose window closes soon" count={expiring.length || undefined}>
                {expiring.length === 0 ? (
                  <EmptyState compact title="Nothing expiring" description="No approved pass closes in the next 4 hours." icon={<Clock className="h-5 w-5" />} />
                ) : (
                  <ul className="space-y-2.5">
                    {expiring.map((p) => {
                      const left = Math.max(0, Math.round((new Date(p.validTo).getTime() - nowMs) / 60000));
                      return (
                        <li key={p.id} className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>
                            <Clock className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{p.visitorName}</p>
                            <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{p.gatePassNo} · host {p.host}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-semibold tabular-nums" style={{ color: 'var(--color-warning)' }}>{timeOf(p.validTo)}</p>
                            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{left < 60 ? `${left}m left` : `${Math.floor(left / 60)}h ${left % 60}m left`}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>

              {/* By gate */}
              <SectionCard title="Inside — By Gate">
                {gates.length === 0 ? (
                  <p className="py-2 text-xs" style={{ color: 'var(--text-muted)' }}>No one inside.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {gates.map((g) => (
                      <li key={g.gate} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{g.gate}</span>
                          <span className="font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{g.count}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          <div className="h-full rounded-full" style={{ width: `${(g.count / maxGate) * 100}%`, backgroundColor: 'var(--primary)' }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>

              {/* HR/admin viewing the gate page still get the approval queue */}
              {!isGuard && me && v!.pendingApprovals > 0 && (
                <Link href="/approvals/visitor/pass" className="flex items-center justify-between rounded-2xl border p-4 hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)' }}>
                  <span className="text-sm font-semibold" style={{ color: 'var(--color-warning)' }}>{v!.pendingApprovals} pass{v!.pendingApprovals === 1 ? '' : 'es'} awaiting approval</span>
                  <ArrowRight className="h-4 w-4" style={{ color: 'var(--color-warning)' }} />
                </Link>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
