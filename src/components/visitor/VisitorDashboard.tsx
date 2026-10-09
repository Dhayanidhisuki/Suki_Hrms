'use client';

import { useEffect, useState } from 'react';

interface InsideVisitor {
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

interface DashboardData {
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

function Card({ title, value, href, tone = 'default', subtitle }: { title: string; value: number; href?: string; tone?: 'default' | 'success' | 'warning' | 'danger'; subtitle?: string }) {
  const toneStyles = {
    default: { bg: 'var(--bg-card)', border: 'var(--border-main)', text: 'var(--text-primary)' },
    success: { bg: 'var(--color-success-bg)', border: 'var(--color-success)', text: 'var(--color-success)' },
    warning: { bg: 'var(--color-warning-bg)', border: 'var(--color-warning)', text: 'var(--color-warning)' },
    danger: { bg: 'var(--color-danger-bg)', border: 'var(--color-danger)', text: 'var(--color-danger)' },
  };
  const s = toneStyles[tone];
  const content = (
    <div className="rounded-xl p-4 border" style={{ backgroundColor: s.bg, borderColor: s.border, color: s.text }}>
      <div className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>{title}</div>
      <div className="mt-2 text-3xl font-semibold">{value}</div>
      {subtitle && <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{subtitle}</div>}
    </div>
  );
  if (href) {
    return <a href={href} className="block transition hover:opacity-80">{content}</a>;
  }
  return content;
}

function StatusList({ title, data }: { title: string; data: Record<string, number> }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      <div className="space-y-2">
        {Object.entries(data).length === 0 && <div className="text-sm" style={{ color: 'var(--text-muted)' }}>No records</div>}
        {Object.entries(data).map(([status, count]) => (
          <div key={status} className="flex justify-between text-sm">
            <span style={{ color: 'var(--text-muted)' }}>{status.replace(/_/g, ' ')}</span>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function VisitorDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/visitor/dashboard')
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            (json && typeof json.error === 'string' && json.error)
              || (res.status === 403 ? 'You do not have permission to view the security dashboard.' : `Failed to load dashboard (${res.status})`),
          );
        }
        if (!json?.visitor || !json?.material) throw new Error('Failed to load dashboard');
        return json as DashboardData;
      })
      .then((json) => {
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
        setLoading(false);
      });
  }, []);

  if (loading) return <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading dashboard...</div>;
  if (error) return <div className="rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>{error}</div>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Security Dashboard</h1>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Visitor and material gate overview</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Card
          title="Expected today"
          value={data.visitor.expectedToday}
          subtitle={data.visitor.yetToArriveToday != null ? `${data.visitor.yetToArriveToday} yet to arrive` : undefined}
          href="/reports/visitor/visitor-register"
          tone="default"
        />
        <Card title="Visitors Inside" value={data.visitor.inside} href="/reports/visitor/current-inside" tone="success" />
        <Card title="Pending Approvals" value={data.visitor.pendingApprovals} href="/approvals/visitor/pass" tone="warning" />
        <Card title="Overdue Visitors" value={data.visitor.overdue} href="/visitor/pass" tone="danger" />
        <Card title="Today's Check-Ins" value={data.visitor.todaysCheckins} tone="success" />
        <Card title="Today's Check-Outs" value={data.visitor.todaysCheckouts} tone="default" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card title="Today's GNR" value={data.material.todaysGnr} href="/visitor/gnr" tone="default" />
        <Card title="Denied Scans Today" value={data.visitor.deniedScansToday ?? 0} href="/reports/visitor/gate-audit" tone={data.visitor.deniedScansToday ? 'danger' : 'default'} />
        {data.visitor.avgStayMinutes != null && (
          <Card title="Avg Stay Today (min)" value={data.visitor.avgStayMinutes} tone="default" />
        )}
      </div>

      {/* Live inside list — visitor, host, inward time, overdue flag (BRD §7) */}
      <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border-main)' }}>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Visitors Currently Inside</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                <th className="px-4 py-2 font-medium">Visitor</th>
                <th className="px-4 py-2 font-medium">Pass No</th>
                <th className="px-4 py-2 font-medium">Host</th>
                <th className="px-4 py-2 font-medium">Inward At</th>
                <th className="px-4 py-2 font-medium">Gate</th>
                <th className="px-4 py-2 font-medium">Flag</th>
              </tr>
            </thead>
            <tbody>
              {(data.visitor.insideList ?? []).map((v) => (
                <tr key={v.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                  <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{v.visitorName}</td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{v.gatePassNo}</td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{v.host}</td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{v.checkInTime ? new Date(v.checkInTime).toLocaleTimeString('en-IN') : '—'}</td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-muted)' }}>{v.checkInGate ?? '—'}</td>
                  <td className="px-4 py-2">
                    {v.overdue
                      ? <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>Overdue</span>
                      : v.isWalkIn
                        ? <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>Walk-in</span>
                        : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                  </td>
                </tr>
              ))}
              {(data.visitor.insideList ?? []).length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No visitors inside right now.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <StatusList title="Visitor Status Breakdown" data={data.visitor.statusBreakdown} />
        <StatusList title="GNR Status Breakdown" data={data.material.statusBreakdown} />
        <StatusList title="Inside — By Gate" data={Object.fromEntries((data.visitor.gateWise ?? []).map((g) => [g.gate, g.count]))} />
      </div>

      {(data.visitor.expiringPasses ?? []).length > 0 && (
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Passes Expiring Within 4 Hours</h3>
          <div className="space-y-2">
            {data.visitor.expiringPasses!.map((p) => (
              <div key={p.id} className="flex justify-between text-sm">
                <span style={{ color: 'var(--text-muted)' }}>{p.visitorName} · {p.gatePassNo} · host {p.host}</span>
                <span className="font-medium" style={{ color: 'var(--color-warning)' }}>{new Date(p.validTo).toLocaleTimeString('en-IN')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
