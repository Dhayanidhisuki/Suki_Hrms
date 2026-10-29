/**
 * Full content of the Topbar's Profile drawer — identity header (editable
 * photo) + tabs: Attendance / Work log / Leaves / Details. The photo upload
 * reuses /api/workforce/my-profile/photo, the same endpoint and Employee
 * field ESS profile and Employee Master read, so a change here shows up
 * everywhere else without any extra sync step.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, LogIn, LogOut, Briefcase, Clock3, CalendarDays, Palmtree } from 'lucide-react';
import { EmptyState, Spinner, StatusBadge, statusTone, Tabs, type TabDef } from '@/components/ui';
import { MiniBarChart } from '@/components/ui/Charts';
import EmployeeAvatarUpload from '@/components/employees/EmployeeAvatarUpload';
import { AccountProfilePanel } from './AccountProfilePanel';
import { empId } from '@/lib/employeeId';

interface MiniProfile {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  profilePhotoPath: string | null;
  firstName: string;
  lastName: string;
  status: string;
  department: string | null;
  designation: string | null;
}

interface DayRow {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  otMinutesCalculated: number;
}

interface DashboardSlice {
  today: DayRow | null;
  month: { days: DayRow[] };
  leaveBalances: {
    leaveMasterId: number;
    code: string;
    name: string;
    total: number;
    used: number;
    available: number;
  }[];
}

const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '—';

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

const hrs = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
};

type StatTone = 'success' | 'info' | 'accent' | 'warning';

const STAT_TONE: Record<StatTone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
};

function StatTile({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: StatTone }) {
  const c = STAT_TONE[tone];
  return (
    <div
      className="flex items-center justify-between rounded-xl border bg-[var(--bg-card)] p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
      style={{ borderColor: 'var(--border-main)' }}
    >
      <div className="min-w-0">
        <div className="truncate text-base font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</div>
        <div className="mt-0.5 truncate text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{label}</div>
      </div>
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: c.bg, color: c.fg }}
      >
        {icon}
      </div>
    </div>
  );
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

type TabKey = 'attendance' | 'worklog' | 'leaves' | 'details';
const TABS: TabDef<TabKey>[] = [
  { key: 'attendance', label: 'Attendance' },
  { key: 'worklog', label: 'Work log' },
  { key: 'leaves', label: 'Leaves' },
  { key: 'details', label: 'Details' },
];

export function ProfileDrawerContent({ onNavigate }: { onNavigate?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [linked, setLinked] = useState(false);
  const [profile, setProfile] = useState<MiniProfile | null>(null);
  const [dashboard, setDashboard] = useState<DashboardSlice | null>(null);
  const [tab, setTab] = useState<TabKey>('attendance');
  const [selectedDate, setSelectedDate] = useState<string>(() => isoDate(new Date()));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = await fetch('/api/auth/me');
      const me = meRes.ok ? await meRes.json() : null;
      if (!me?.hasEmployeeAccess) {
        setLinked(false);
        return;
      }
      setLinked(true);
      const [profileRes, dashboardRes] = await Promise.all([
        fetch('/api/workforce/my-profile'),
        fetch('/api/workforce/my-dashboard'),
      ]);
      if (profileRes.ok) setProfile(await profileRes.json());
      if (dashboardRes.ok) setDashboard(await dashboardRes.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  // No employee record (e.g. an admin-only login) — nothing to show in
  // Attendance/Work log/Leaves, so skip straight to account details.
  if (!linked || !profile) {
    return <AccountProfilePanel onNavigate={onNavigate} />;
  }

  const recentDays = [...dashboard?.month.days ?? []].slice(-14);
  const chartData = recentDays.map((d) => ({
    label: fmtDate(d.date).split(' ')[0],
    values: [Math.round((d.workingMinutes / 60) * 10) / 10],
  }));

  const monthDays = dashboard?.month.days ?? [];
  const dayIndex = monthDays.findIndex((d) => d.date.slice(0, 10) === selectedDate);
  const selectedDay = dayIndex >= 0 ? monthDays[dayIndex] : dashboard?.today ?? null;
  const todayStr = isoDate(new Date());
  const dayLabel = selectedDate === todayStr ? `Today (${fmtDate(selectedDate)})` : fmtDate(selectedDate);
  const goDay = (delta: 1 | -1) => {
    const next = dayIndex >= 0 ? dayIndex + delta : monthDays.length - 1;
    if (next < 0 || next >= monthDays.length) return;
    setSelectedDate(monthDays[next].date.slice(0, 10));
  };

  return (
    <div className="space-y-5">
      <div
        className="flex items-center gap-4 rounded-2xl border bg-[var(--bg-subtle)] p-4"
        style={{ borderColor: 'var(--border-main)' }}
      >
        <div className="rounded-full p-0.5" style={{ backgroundColor: 'var(--bg-card)' }}>
          <EmployeeAvatarUpload
            employeeId={profile.id}
            endpoint="/api/workforce/my-profile/photo"
            firstName={profile.firstName}
            lastName={profile.lastName}
            photoPath={profile.profilePhotoPath}
            size={72}
            onChanged={(profilePhotoPath) => setProfile((p) => (p ? { ...p, profilePhotoPath } : p))}
          />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {profile.firstName} {profile.lastName}
            </h3>
            <StatusBadge tone={statusTone(profile.status)}>
              {profile.status.charAt(0).toUpperCase() + profile.status.slice(1)}
            </StatusBadge>
          </div>
          <p className="mt-0.5 truncate text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            {profile.designation || '—'}
            {profile.department ? ` · ${profile.department}` : ''}
          </p>
          <p className="mt-0.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{empId(profile)}</p>
        </div>
      </div>

      <Tabs tabs={TABS} active={tab} onChange={setTab} variant="segmented" fullWidth />

      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{dayLabel}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => goDay(-1)}
                disabled={dayIndex <= 0}
                aria-label="Previous day"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-30"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => goDay(1)}
                disabled={dayIndex < 0 || dayIndex >= monthDays.length - 1}
                aria-label="Next day"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-30"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StatTile label="In Time" value={fmtTime(selectedDay?.inTime)} icon={<LogIn size={15} />} tone="success" />
            <StatTile label="Out Time" value={fmtTime(selectedDay?.outTime)} icon={<LogOut size={15} />} tone="info" />
            <StatTile label="Work Time" value={selectedDay ? hrs(selectedDay.workingMinutes) : '—'} icon={<Briefcase size={15} />} tone="accent" />
            <StatTile label="Overtime" value={selectedDay && selectedDay.otMinutesCalculated > 0 ? hrs(selectedDay.otMinutesCalculated) : '—'} icon={<Clock3 size={15} />} tone="warning" />
          </div>

          <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border-main)' }}>
            <div className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
              Worked hours {chartData.length > 0 ? `— last ${chartData.length} days` : ''}
            </div>
            {chartData.length === 0 ? (
              <EmptyState
                compact
                icon={<CalendarDays size={22} />}
                title="No attendance yet"
                description="Nothing recorded this month so far."
              />
            ) : (
              <MiniBarChart data={chartData} series={[{ name: 'Hours', color: 'var(--primary)' }]} height={150} />
            )}
          </div>
        </div>
      )}

      {tab === 'worklog' && (
        <div className="space-y-1.5">
          {recentDays.length === 0 ? (
            <EmptyState compact icon={<CalendarDays size={22} />} title="No work log yet" description="Nothing recorded this month so far." />
          ) : (
            [...recentDays].reverse().map((d) => (
              <div
                key={d.date}
                className="flex items-center justify-between rounded-xl border bg-[var(--bg-card)] px-3.5 py-2.5 text-xs shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
                style={{ borderColor: 'var(--border-main)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{fmtDate(d.date)}</span>
                <span style={{ color: 'var(--text-muted)' }}>{fmtTime(d.inTime)} → {fmtTime(d.outTime)}</span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--primary)' }}>{hrs(d.workingMinutes)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'leaves' && (
        <div className="space-y-2">
          {!dashboard?.leaveBalances.length ? (
            <EmptyState compact icon={<Palmtree size={22} />} title="No leave types configured" />
          ) : (
            dashboard.leaveBalances.map((lb) => (
              <div
                key={lb.leaveMasterId}
                className="flex items-center justify-between rounded-xl border bg-[var(--bg-card)] px-3.5 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
                style={{ borderColor: 'var(--border-main)' }}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{lb.name}</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{lb.code}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-base font-bold tabular-nums" style={{ color: 'var(--primary)' }}>{lb.available}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>of {lb.total} · {lb.used} used</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'details' && <AccountProfilePanel onNavigate={onNavigate} />}
    </div>
  );
}
