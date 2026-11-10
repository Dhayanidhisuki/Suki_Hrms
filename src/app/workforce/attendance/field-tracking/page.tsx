'use client';

/**
 * Workforce › Attendance › Field Tracking
 *
 *  - Live: every tracked employee — on duty or not, last known position.
 *  - Day 360: one employee's day — route on the map from punch-in to
 *    punch-out, km travelled, stops, gaps, site visits, the punch photo
 *    check, and the petrol km claimed next to the GPS km.
 *  - Manage (workforce.tracking.manage): choose who is tracked.
 *
 * Location is recorded only on duty and only after the employee agreed
 * (src/lib/locationTracking.ts). Every Day 360 view is audit-logged.
 */

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, Route as RouteIcon, Timer, Fuel, Building2, AlertTriangle } from 'lucide-react';
import { Button, EmptyState, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, StatusBadge, Tabs, useToast } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import type { RouteMapProps } from '@/components/tracking/RouteMap';

const RouteMap = dynamic<RouteMapProps>(() => import('@/components/tracking/RouteMap'), {
  ssr: false,
  loading: () => <div className="h-[420px] animate-pulse rounded-xl bg-[var(--bg-subtle)]" />,
});

interface TrackedEmployee {
  id: number; code: string; name: string; department: string | null; designation: string | null;
  trackingEnabled: boolean; consented: boolean; onDuty: boolean;
  lastPosition: { lat: number; lon: number; at: string } | null;
}
interface Punch { at: string; source: string; lat: number | null; lon: number | null; photoCheck: string | null; photoScore: number | null }
interface Day360 {
  employee: { id: number; code: string; name: string; department: string | null; designation: string | null; trackingEnabled: boolean; consentAt: string | null };
  date: string;
  punchIn: Punch | null; punchOut: Punch | null; dutyMinutes: number | null;
  route: { lat: number; lon: number; at: string; accuracyM: number | null }[];
  km: number;
  /** placeName: "Site visit: X" / "Near X" from the server; null until the page looks up the area. */
  stops: { lat: number; lon: number; from: string; to: string; minutes: number; placeName: string | null; placeKind: 'visit' | 'site' | 'area' | null }[];
  gaps: { from: string; to: string; minutes: number }[];
  siteVisits: { id: number; site: string; purpose: string; outcome: string | null; status: string; checkIn: string; checkOut: string | null; lat: number; lon: number }[];
  petrol: { claimedKm: number; status: string; vehicle: string | null; amount: number; differenceKm: number } | null;
}

type TabKey = 'live' | 'day' | 'manage';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const hm = (mins: number) => `${Math.floor(mins / 60)}h ${mins % 60}m`;
const todayIso = () => {
  const ist = new Date(Date.now() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
};

const PHOTO_LABEL: Record<string, { text: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  match: { text: 'Photo matches profile', tone: 'success' },
  mismatch: { text: "Photo doesn't match profile", tone: 'danger' },
  noface: { text: 'No face in photo', tone: 'warning' },
  multiple: { text: 'More than one face', tone: 'warning' },
  spoof: { text: 'Photo of a photo/screen', tone: 'danger' },
  noprofile: { text: 'No profile photo to compare', tone: 'neutral' },
  error: { text: 'Photo not checked', tone: 'neutral' },
};

export default function FieldTrackingPage() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('live');
  const [list, setList] = useState<TrackedEmployee[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [employeeId, setEmployeeId] = useState<number | ''>('');
  const [date, setDate] = useState(todayIso());
  const [day, setDay] = useState<Day360 | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [manageList, setManageList] = useState<TrackedEmployee[]>([]);
  const [manageSearch, setManageSearch] = useState('');

  const loadList = useCallback(async () => {
    const res = await fetch('/api/workforce/tracking/employees');
    if (res.status === 403) { setDenied(true); setList([]); return; }
    const json = await res.json().catch(() => ({ data: [] }));
    setList(json.data ?? []);
  }, []);

  const loadManage = useCallback(async (search = '') => {
    const res = await fetch(`/api/workforce/tracking/employees?all=1&search=${encodeURIComponent(search)}`);
    if (res.status === 403) { setCanManage(false); return; }
    setCanManage(true);
    const json = await res.json().catch(() => ({ data: [] }));
    setManageList(json.data ?? []);
  }, []);

  useEffect(() => {
    // Initial load from the API after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadList();
    void loadManage();
    const t = setInterval(() => void loadList(), 60_000);
    return () => clearInterval(t);
  }, [loadList, loadManage]);

  const loadDay = useCallback(async (id: number, d: string) => {
    setDayLoading(true);
    try {
      const res = await fetch(`/api/workforce/tracking/day?employeeId=${id}&date=${d}`);
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? 'Could not load the day'); setDay(null); return; }
      setDay(json as Day360);
    } finally {
      setDayLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (employeeId) void loadDay(Number(employeeId), date);
  }, [employeeId, date, loadDay]);

  // Stops that matched no site visit or site: look up the area name, one at a time
  // (the server queues and caches them — OpenStreetMap allows one lookup per second).
  const [areaNames, setAreaNames] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!day) return;
    let cancelled = false;
    const todo = day.stops.filter((s) => !s.placeName && !(stopKey(s) in areaNames));
    void (async () => {
      for (const s of todo) {
        if (cancelled) return;
        const name = await fetch(`/api/workforce/tracking/place?lat=${s.lat}&lon=${s.lon}`)
          .then((r) => (r.ok ? r.json() : { name: null }))
          .then((j: { name?: string | null }) => j.name ?? null)
          .catch(() => null);
        if (!cancelled) setAreaNames((prev) => ({ ...prev, [stopKey(s)]: name }));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run per loaded day, not per name found
  }, [day]);
  const stopName = useCallback((s: Day360['stops'][number]) => s.placeName ?? areaNames[stopKey(s)] ?? null, [areaNames]);

  const openDay = (id: number) => { setEmployeeId(id); setTab('day'); };

  const toggle = async (e: TrackedEmployee) => {
    const res = await fetch(`/api/workforce/tracking/employees/${e.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !e.trackingEnabled }),
    });
    if (!res.ok) { toast.error('Could not change tracking'); return; }
    toast.success(!e.trackingEnabled ? `Tracking on for ${e.name}` : `Tracking off for ${e.name}`);
    void loadManage(manageSearch);
    void loadList();
  };

  const onDuty = (list ?? []).filter((e) => e.onDuty);
  const live = useMemo(
    () => (list ?? []).filter((e) => e.lastPosition).map((e) => ({ lat: e.lastPosition!.lat, lon: e.lastPosition!.lon, label: `${e.name} · ${ago(e.lastPosition!.at)}` })),
    [list],
  );
  const employeeOptions = (list ?? []).map((e) => ({ value: e.id, label: `${e.name} (${e.code})` }));

  const mapProps = useMemo<RouteMapProps>(() => {
    if (!day) return {};
    const pt = (p: Punch | null, label: string) => (p && p.lat != null && p.lon != null ? { lat: p.lat, lon: p.lon, label: `${label} ${time(p.at)}` } : null);
    return {
      route: day.route,
      start: pt(day.punchIn, 'Punch in'),
      end: pt(day.punchOut, 'Punch out'),
      stops: day.stops.map((s) => {
        const name = stopName(s);
        return { lat: s.lat, lon: s.lon, label: `${name ? `${name} · ` : ''}Stop ${time(s.from)}–${time(s.to)} (${s.minutes} min)` };
      }),
      visits: day.siteVisits.map((v) => ({ lat: v.lat, lon: v.lon, label: `${v.site} · ${time(v.checkIn)}` })),
    };
  }, [day, stopName]);

  if (denied) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Workforce" title="Field Tracking" />
        <EmptyState title="No access" description="Your role needs the Field Tracking permission (Admin › Roles)." />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Workforce"
        title="Field Tracking"
        description="Where field staff travelled while on duty — recorded only between punch-in and punch-out, for employees who agreed."
      />

      <Tabs<TabKey>
        tabs={[
          { key: 'live', label: 'Live', count: onDuty.length },
          { key: 'day', label: 'Day 360' },
          ...(canManage ? [{ key: 'manage' as const, label: 'Manage' }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'live' && (
        <>
          <RouteMap live={live} />
          <SectionCard title="Tracked employees" count={list?.length ?? 0} flush>
            {list && list.length === 0 ? (
              <EmptyState compact title="Nobody is tracked yet" description={canManage ? 'Switch tracking on for field staff in the Manage tab.' : 'Ask an administrator to switch tracking on for field staff.'} />
            ) : (
              <ul className="divide-y divide-[var(--border-main)]">
                {(list ?? []).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{e.name} <span className="font-normal text-[var(--text-muted)]">· {e.code}</span></p>
                      <p className="truncate text-xs text-[var(--text-muted)]">{[e.designation, e.department].filter(Boolean).join(' · ') || '—'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!e.consented && <StatusBadge tone="warning" size="xs">Not agreed yet</StatusBadge>}
                      <StatusBadge tone={e.onDuty ? 'success' : 'neutral'} dot size="xs">{e.onDuty ? 'On duty' : 'Off duty'}</StatusBadge>
                      <span className="w-24 text-right text-xs text-[var(--text-muted)]">{e.lastPosition ? ago(e.lastPosition.at) : 'no position'}</span>
                      <Button variant="secondary" size="sm" onClick={() => openDay(e.id)}>Day 360</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}

      {tab === 'day' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[260px] flex-1">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-muted)]">Employee</label>
              <SearchableSelect value={employeeId} options={employeeOptions} onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))} placeholder="Choose a tracked employee" />
            </div>
            <div className="w-44">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-muted)]">Date</label>
              <DateInput value={date} max={todayIso()} onChange={(e) => setDate(e.target.value || todayIso())} />
            </div>
          </div>

          {!employeeId ? (
            <EmptyState title="Choose an employee" description="Pick a tracked employee and a date to see their day." />
          ) : dayLoading && !day ? (
            <div className="h-[420px] animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
          ) : day ? (
            <>
              <KPIGrid columns={4}>
                <KPICard label="Km travelled (GPS)" value={day.km.toFixed(1)} suffix="km" subtitle={`${day.route.length} positions`} />
                <KPICard label="On duty" value={day.dutyMinutes != null ? hm(day.dutyMinutes) : day.punchIn ? 'In progress' : '—'} subtitle={day.punchIn ? `${time(day.punchIn.at)} → ${day.punchOut ? time(day.punchOut.at) : 'now'}` : 'No punch-in'} />
                <KPICard label="Stops / visits" value={`${day.stops.length} / ${day.siteVisits.length}`} subtitle="10+ min stops · site visits" />
                <KPICard
                  label="Petrol claimed"
                  value={day.petrol ? day.petrol.claimedKm.toFixed(1) : '—'}
                  suffix={day.petrol ? 'km' : undefined}
                  subtitle={day.petrol ? `${day.petrol.differenceKm > 0 ? '+' : ''}${day.petrol.differenceKm.toFixed(1)} km vs GPS · ${day.petrol.status}` : 'No claim for this day'}
                />
              </KPIGrid>

              <RouteMap {...mapProps} />

              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard title="Timeline">
                  <ol className="space-y-3 text-sm">
                    {timeline(day, stopName).map((t, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="w-14 shrink-0 text-xs font-semibold text-[var(--text-muted)]">{time(t.at)}</span>
                        <span className="mt-0.5 shrink-0 text-[var(--text-muted)]">{t.icon}</span>
                        <span className="text-[var(--text-primary)]">{t.text}</span>
                      </li>
                    ))}
                    {timeline(day, stopName).length === 0 &&<li className="text-[var(--text-muted)]">Nothing recorded for this day.</li>}
                  </ol>
                </SectionCard>
                <SectionCard title="Checks">
                  <dl className="space-y-3 text-sm">
                    <CheckRow label="Punch-in photo" punch={day.punchIn} />
                    <CheckRow label="Punch-out photo" punch={day.punchOut} />
                    <div className="flex justify-between gap-3">
                      <dt className="text-[var(--text-muted)]">Tracking gaps</dt>
                      <dd className="text-right text-[var(--text-primary)]">
                        {day.gaps.length === 0 ? 'None' : day.gaps.map((g) => `${time(g.from)}–${time(g.to)} (${g.minutes} min)`).join(', ')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[var(--text-muted)]">Consent</dt>
                      <dd className="text-right text-[var(--text-primary)]">{day.employee.consentAt ? `Agreed ${new Date(day.employee.consentAt).toLocaleDateString('en-IN')}` : 'Not agreed — no positions recorded'}</dd>
                    </div>
                  </dl>
                </SectionCard>
              </div>
            </>
          ) : null}
        </>
      )}

      {tab === 'manage' && canManage && (
        <SectionCard title="Who is tracked" description="Only employees switched on here are tracked, and only after they agree on their own screen." flush>
          <div className="border-b border-[var(--border-main)] p-3">
            <input
              value={manageSearch}
              onChange={(e) => { setManageSearch(e.target.value); void loadManage(e.target.value); }}
              placeholder="Search by name or code"
              className="h-9 w-full max-w-sm rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
            />
          </div>
          <ul className="divide-y divide-[var(--border-main)]">
            {manageList.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">{e.name} <span className="font-normal text-[var(--text-muted)]">· {e.code}</span></p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{[e.designation, e.department].filter(Boolean).join(' · ') || '—'}</p>
                </div>
                <div className="flex items-center gap-2">
                  {e.trackingEnabled && <StatusBadge tone={e.consented ? 'success' : 'warning'} size="xs">{e.consented ? 'Agreed' : 'Waiting for agreement'}</StatusBadge>}
                  <Button variant={e.trackingEnabled ? 'secondary' : 'primary'} size="sm" onClick={() => void toggle(e)}>
                    {e.trackingEnabled ? 'Stop tracking' : 'Track'}
                  </Button>
                </div>
              </li>
            ))}
            {manageList.length === 0 && <li className="px-4 py-6 text-sm text-[var(--text-muted)]">No employees match.</li>}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}

function CheckRow({ label, punch }: { label: string; punch: Punch | null }) {
  const p = punch?.photoCheck ? PHOTO_LABEL[punch.photoCheck] : null;
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[var(--text-muted)]">{label}</dt>
      <dd className="text-right">
        {!punch ? <span className="text-[var(--text-muted)]">No punch</span>
          : punch.source !== 'hrms' ? <span className="text-[var(--text-muted)]">{punch.source === 'biometric' ? 'Biometric' : 'App'} — no photo</span>
            : p ? <StatusBadge tone={p.tone} size="xs" title={punch.photoScore != null ? `Similarity ${punch.photoScore}` : undefined}>{p.text}{punch.photoScore != null ? ` · ${Math.round(punch.photoScore * 100)}%` : ''}</StatusBadge>
              : <span className="text-[var(--text-muted)]">Checking…</span>}
      </dd>
    </div>
  );
}

/** Cache key for a stop's area name — the position rounded to ~110 m, same as the server's. */
function stopKey(s: { lat: number; lon: number }) {
  return `${Math.round(s.lat * 1000) / 1000},${Math.round(s.lon * 1000) / 1000}`;
}

function timeline(day: Day360, stopName: (s: Day360['stops'][number]) => string | null) {
  const items: { at: string; text: string; icon: React.ReactNode }[] = [];
  if (day.punchIn) items.push({ at: day.punchIn.at, text: `Punch in (${day.punchIn.source === 'hrms' ? 'web' : day.punchIn.source})`, icon: <MapPin size={14} /> });
  for (const s of day.stops) {
    const name = stopName(s);
    items.push({ at: s.from, text: `Stopped ${s.minutes} min${name ? ` — ${name}` : ''}`, icon: <Timer size={14} /> });
  }
  for (const v of day.siteVisits) items.push({ at: v.checkIn, text: `Site visit: ${v.site} — ${v.purpose}${v.checkOut ? ` (until ${time(v.checkOut)})` : ''}`, icon: <Building2 size={14} /> });
  for (const g of day.gaps) items.push({ at: g.from, text: `No location for ${g.minutes} min (phone locked, browser closed or no signal)`, icon: <AlertTriangle size={14} /> });
  if (day.punchOut) items.push({ at: day.punchOut.at, text: `Punch out — ${day.km.toFixed(1)} km travelled`, icon: <RouteIcon size={14} /> });
  if (day.petrol) items.push({ at: day.punchOut?.at ?? day.punchIn?.at ?? `${day.date}T23:59:00Z`, text: `Petrol claim: ${day.petrol.claimedKm.toFixed(1)} km (${day.petrol.status})`, icon: <Fuel size={14} /> });
  return items.sort((a, b) => a.at.localeCompare(b.at));
}
