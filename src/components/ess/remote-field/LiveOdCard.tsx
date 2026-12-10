/**
 * Live On-Duty card (ESS › Remote & Field Work › On-Duty): Start OD after
 * checking in, End OD on return. Punching out while on OD ends it too.
 * Server: /api/ess/live-od (src/lib/liveOnDuty.ts).
 */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Briefcase, Fingerprint, MapPin, Undo2 } from 'lucide-react';
import { Button, CameraCapture, SectionCard, useToast } from '@/components/ui';
import { LIVE_OD_ENDED_LABEL, LIVE_OD_STATE_LABEL, liveOdState, liveOdTimeStyle, odDuration, odHm } from '@/lib/liveOdDisplay';

type LiveOd = {
  id: number;
  odOutAt: string | null;
  odInAt: string | null;
  odEndedBy: string | null;
  status: string;
  location: string;
  purpose: string;
  siteId: number | null;
  site: { id: number; code: string; name: string; radiusMeters: number | null } | null;
};
type LiveState = { checkedInAt: string | null; checkedInSource: string | null; /** Not checked in, but this company lets Start OD check them in. */ startChecksIn?: boolean; /** Start OD is refused without the phone's location. */ locationRequired?: boolean; open: LiveOd | null; today: LiveOd[] };
type Site = { id: number; code: string; name: string; city: string | null };

const OTHERS = 'others';
const SOURCE_LABEL: Record<string, string> = { biometric: 'Biometric', app: 'App', hrms: 'Web', daily: 'Attendance' };

type Fix = { latitude: number; longitude: number; accuracy: number };
/** The phone's position, or why there is none (shown to the employee). */
type LocationResult = { fix: Fix; problem: null } | { fix: null; problem: string };

function captureLocation(): Promise<LocationResult> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return resolve({ fix: null, problem: 'This browser cannot give your location.' });
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ fix: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }, problem: null }),
      (err) => resolve({
        fix: null,
        problem: err.code === err.PERMISSION_DENIED
          ? 'Location is blocked. Allow location for this site in your browser or phone settings.'
          : err.code === err.TIMEOUT
            ? 'Your location took too long to find. Turn on GPS or move to an open area.'
            : 'Your location could not be found. Turn on GPS or location services.',
      }),
      // A fresh high-accuracy fix: the reading is compared with the site, so a minute-old one is not good enough.
      { timeout: 10000, maximumAge: 15000, enableHighAccuracy: true },
    );
  });
}

/** Wall-clock "now" in IST as the server stores it, for the running timer. */
function nowWall(): Date {
  return new Date(Date.now() + 330 * 60_000);
}

export function LiveOdCard({ sites, onChanged }: { sites: Site[]; onChanged?: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<LiveState | null>(null);
  const [siteChoice, setSiteChoice] = useState('');
  const [place, setPlace] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch('/api/ess/live-od');
    if (!res.ok) return setState(null);
    const json = (await res.json()) as { data: LiveState };
    setState(json.data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Keep the "on OD for …" timer moving.
  useEffect(() => {
    if (!state?.open) return;
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, [state?.open]);

  const pickedSite = siteChoice && siteChoice !== OTHERS ? sites.find((s) => String(s.id) === siteChoice) : null;

  // Start OD is also the check-in when the employee has none and the company allows it: face check first.
  const needsCheckInPhoto = !state?.checkedInAt && Boolean(state?.startChecksIn);

  const start = async () => {
    setError(null);
    if (!siteChoice) return setError('Pick where you are going.');
    if (siteChoice === OTHERS && !place.trim()) return setError('Enter the place you are going to.');
    if (!purpose.trim()) return setError('Enter the purpose.');
    if (needsCheckInPhoto) {
      // A check-in always needs the location: say so before the face check, not after it.
      setBusy(true);
      const { problem } = await captureLocation();
      setBusy(false);
      if (problem) return setError(`${problem} Then start OD again.`);
      return setCameraOpen(true);
    }
    await submitStart();
  };

  const submitStart = async (photo?: string) => {
    setBusy(true);
    try {
      const { fix: gps, problem } = await captureLocation();
      if (problem && (state?.locationRequired || photo)) return setError(`${problem} Then start OD again.`);
      const res = await fetch('/api/ess/live-od', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          siteId: pickedSite ? pickedSite.id : null,
          location: pickedSite ? null : place.trim(),
          purpose: purpose.trim(),
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          accuracy: gps?.accuracy ?? null,
          ...(photo ? { photo } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) return setError(json.error ?? 'Could not start OD.');
      toast.success(`OD started${json.geo?.label ? ` — ${json.geo.label}` : ''}. Your approver has been told.`);
      if (problem) toast.warning(`OD was saved without your location. ${problem}`);
      setSiteChoice('');
      setPlace('');
      setPurpose('');
      await load();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    setError(null);
    setBusy(true);
    try {
      const { fix: gps, problem } = await captureLocation();
      const res = await fetch('/api/ess/live-od', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'end', latitude: gps?.latitude ?? null, longitude: gps?.longitude ?? null, accuracy: gps?.accuracy ?? null }),
      });
      const json = await res.json();
      if (!res.ok) return setError(json.error ?? 'Could not end OD.');
      toast.success(`OD ended${json.geo?.label ? ` — ${json.geo.label}` : ''}. Punch out at your site as usual.`);
      if (problem) toast.warning(`OD end was saved without your location. ${problem}`);
      await load();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  if (cameraOpen) {
    return (
      <SectionCard title="Check in and start OD" description="A face check, as for a normal punch-in. Starting OD also checks you in.">
        {busy ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Starting OD…</p>
        ) : (
          <CameraCapture
            title="Check-in Verification"
            onCapture={async (photo) => { await submitStart(photo); setCameraOpen(false); }}
            onCancel={() => setCameraOpen(false)}
          />
        )}
      </SectionCard>
    );
  }
  const open = state.open;
  const finished = state.today.filter((o) => o.id !== open?.id);

  return (
    <SectionCard title="On-Duty now" description="Going out for work after you have checked in? Start OD here; end it when you are back.">
      <div className="space-y-3 text-sm">
        <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
          <Fingerprint size={16} aria-hidden="true" />
          {state.checkedInAt
            ? <>Checked in {odHm(state.checkedInAt)}{state.checkedInSource && SOURCE_LABEL[state.checkedInSource] ? ` (${SOURCE_LABEL[state.checkedInSource]})` : ''}</>
            : state.startChecksIn
              ? 'Not checked in yet today — Start OD will also check you in (face check).'
              : 'Not checked in yet today — check in first, then you can start OD.'}
        </div>

        {open ? (
          <div className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--color-danger)', background: 'var(--color-danger-bg)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Briefcase size={15} className="inline mr-1" aria-hidden="true" />
                On OD — {open.location}
              </span>
              <span className="text-xs font-semibold" style={liveOdTimeStyle(liveOdState(open.status))}>
                {LIVE_OD_STATE_LABEL[liveOdState(open.status)]}
              </span>
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              OD out <span style={liveOdTimeStyle(liveOdState(open.status))}>{odHm(open.odOutAt)}</span>
              {' · '}{odDuration(open.odOutAt, nowWall().toISOString())} so far · {open.purpose}
            </div>
            <div className="text-xs flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <MapPin size={13} aria-hidden="true" />
              {open.siteId
                ? `You can punch out at ${open.location} (within ${open.site?.radiusMeters ?? 200} m) or at your usual site.`
                : 'You can punch out from anywhere while on OD.'}
              {' '}Punching out also ends OD.
            </div>
            <Button variant="secondary" leftIcon={<Undo2 size={15} />} onClick={end} loading={busy}>
              End OD (back at site)
            </Button>
          </div>
        ) : state.checkedInAt || state.startChecksIn ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Where are you going?</span>
              <select className="form-control w-full" value={siteChoice} onChange={(e) => setSiteChoice(e.target.value)}>
                <option value="">Select…</option>
                {sites.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.city ? `${s.name} — ${s.city}` : s.name}</option>
                ))}
                <option value={OTHERS}>Others (any location)</option>
              </select>
            </label>
            {siteChoice === OTHERS && (
              <label className="space-y-1">
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Place</span>
                <input className="form-control w-full" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Customer office, Hosur" maxLength={200} />
              </label>
            )}
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Purpose</span>
              <input className="form-control w-full" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Site inspection" maxLength={500} />
            </label>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <Button variant="primary" leftIcon={<Briefcase size={15} />} onClick={start} loading={busy}>Start OD</Button>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {siteChoice === OTHERS
                  ? 'Punch out from anywhere while on OD.'
                  : pickedSite
                    ? `Punch out within ${pickedSite.name}'s range while on OD.`
                    : needsCheckInPhoto ? 'Your face is checked, and you are checked in for the day.' : 'Your approver is told as soon as you start.'}
              </span>
            </div>
          </div>
        ) : null}

        {error && <div className="text-xs" style={{ color: 'var(--color-danger)' }}>{error}</div>}

        {finished.length > 0 && (
          <div className="space-y-1">
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Earlier today</div>
            {finished.map((o) => {
              const st = liveOdState(o.status);
              return (
                <div key={o.id} className="flex flex-wrap items-center gap-x-3 text-xs">
                  <span>OD out <span style={liveOdTimeStyle(st)}>{odHm(o.odOutAt)}</span></span>
                  <span>OD in <span style={liveOdTimeStyle(st)}>{odHm(o.odInAt)}</span></span>
                  <span style={{ color: 'var(--text-secondary)' }}>{o.location}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{LIVE_OD_STATE_LABEL[st]}{o.odEndedBy ? ` · ${LIVE_OD_ENDED_LABEL[o.odEndedBy] ?? ''}` : ''}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
