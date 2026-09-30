/**
 * Administration landing page — the /admin route the sidebar module links to.
 * KPI cards feed from GET /api/admin/dashboard (any "admin" permission can
 * read it); quick-access tiles link to the sections already in the sidebar.
 * Read-only page — it changes no other flow.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  UserCheck,
  UserX,
  ShieldCheck,
  KeyRound,
  Compass,
  Megaphone,
  Network,
  Lock,
  Building2,
  ArrowRight,
} from 'lucide-react';
import { KPIGrid, KPICard, useToast } from '@/components/ui';

interface DashboardData {
  users: { total: number; active: number; inactive: number; linkedEmployees: number };
  roles: { total: number; active: number };
  permissions: { catalog: number; granted: number };
  scopes: { total: number; active: number };
  announcements: { total: number; published: number; draft: number };
  recentUsers: { id: number; email: string; isActive: boolean; createdAt: string; roleName: string | null }[];
}

const QUICK_LINKS = [
  { label: 'Users', href: '/admin/users', description: 'Login accounts & access', icon: Users },
  { label: 'Roles', href: '/admin/roles', description: 'Role definitions', icon: ShieldCheck },
  { label: 'Permissions', href: '/admin/permissions', description: 'Permission catalog', icon: Lock },
  { label: 'User Scopes', href: '/admin/user-scopes', description: 'Data visibility scopes', icon: Compass },
  { label: 'Organization Chart', href: '/admin/organization-chart', description: 'Reporting hierarchy', icon: Network },
  { label: 'Announcements', href: '/admin/announcements', description: 'Circulars & notices', icon: Megaphone },
  { label: 'Company Profile', href: '/admin/company-profile', description: 'Company master details', icon: Building2 },
  { label: 'Branch Configuration', href: '/admin/branch-configuration', description: 'Branches & units', icon: KeyRound },
];

export default function AdminDashboardPage() {
  const toast = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/dashboard')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load dashboard');
        return res.json();
      })
      .then(setData)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, [toast]);

  const activePct = data && data.users.total > 0 ? Math.round((data.users.active / data.users.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
          Administration
        </h1>
        <p className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
          Users, roles, permissions and company configuration at a glance
        </p>
      </div>

      {loading || !data ? (
        <KPIGrid columns={4}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="min-h-[132px] animate-pulse rounded-[20px] border"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'color-mix(in srgb, var(--border-main) 25%, transparent)' }}
            />
          ))}
        </KPIGrid>
      ) : (
        <KPIGrid columns={4}>
          <KPICard
            label="Total Users"
            value={data.users.total}
            tone="info"
            icon={<Users />}
            subtitle={`${data.users.linkedEmployees} linked to employees`}
          />
          <KPICard
            label="Active Users"
            value={data.users.active}
            tone="success"
            icon={<UserCheck />}
            badge={`${activePct}%`}
          />
          <KPICard
            label="Inactive Users"
            value={data.users.inactive}
            tone={data.users.inactive > 0 ? 'warning' : 'info'}
            icon={<UserX />}
            subtitle="Deactivated logins"
          />
          <KPICard
            label="Roles"
            value={data.roles.total}
            tone="accent"
            icon={<ShieldCheck />}
            subtitle={`${data.roles.active} active`}
          />
          <KPICard
            label="Permission Catalog"
            value={data.permissions.catalog}
            tone="info"
            icon={<Lock />}
            subtitle="Available to grant"
          />
          <KPICard
            label="Permissions Granted"
            value={data.permissions.granted}
            tone="success"
            icon={<KeyRound />}
            subtitle="Across all roles"
          />
          <KPICard
            label="User Scopes"
            value={data.scopes.total}
            tone="info"
            icon={<Compass />}
            subtitle={`${data.scopes.active} active`}
          />
          <KPICard
            label="Announcements"
            value={data.announcements.published}
            tone="accent"
            icon={<Megaphone />}
            badge={data.announcements.draft > 0 ? `${data.announcements.draft} draft` : undefined}
            subtitle="Published"
          />
        </KPIGrid>
      )}

      {/* Quick access — mirrors the sidebar's Administration section */}
      <div>
        <h2 className="mb-3 text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
          Quick Access
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_LINKS.map((q) => {
            const Icon = q.icon;
            return (
              <Link
                key={q.href}
                href={q.href}
                className="group flex items-center gap-3 rounded-xl border p-3.5 transition-all duration-200 hover:shadow-md"
                style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}
                >
                  <Icon size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
                    {q.label}
                  </span>
                  <span className="block truncate text-xs" style={{ color: 'var(--foreground-muted)' }}>
                    {q.description}
                  </span>
                </span>
                <ArrowRight
                  size={14}
                  className="shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
                  style={{ color: 'var(--accent)' }}
                />
              </Link>
            );
          })}
        </div>
      </div>

      {/* Recent logins */}
      {data && data.recentUsers.length > 0 && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
              Recently Added Logins
            </h2>
            <Link href="/admin/users" className="text-xs font-medium hover:underline" style={{ color: 'var(--accent)' }}>
              View all →
            </Link>
          </div>
          <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            {data.recentUsers.map((u, i) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderTop: i === 0 ? 'none' : '1px solid var(--border-main)',
                }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                    style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}
                  >
                    {u.email.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="truncate text-sm" style={{ color: 'var(--foreground)' }}>
                    {u.email}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
                    {u.roleName ?? '—'}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: u.isActive ? '#dcfce7' : '#fee2e2',
                      color: u.isActive ? '#166534' : '#991b1b',
                    }}
                  >
                    {u.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
