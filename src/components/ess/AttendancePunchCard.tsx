'use client';

/**
 * In-app (HRMS) attendance punch in/out — a third capture method alongside
 * app/biometric sync (see src/lib/attendanceMerge.ts), gated per company by
 * the superadmin (Company.hrmsAttendancePunchEnabled, default off). Lives on
 * its own page (src/app/ess/attendance-punch/page.tsx) rather than embedded
 * in My Attendance — a clock-in style big timer deserves its own screen.
 *
 * Same GPS + camera-liveness pattern as src/app/ess/visit-log/page.tsx:
 * open CameraCapture → on capture, resolve GPS → POST. Neither punch is
 * sent without both a resolved location and a captured selfie — enforced
 * here AND again server-side (src/lib/attendancePunch.ts).
 *
 * An earlier day still checked in with no check-out (an "open day",
 * src/lib/lateCheckout.ts) shows only Check Out for that day; Punch In for
 * today appears once it is closed. An OT-eligible employee checking out
 * long after shift end picks "Worked late" or "Forgot to punch out" first.
 *
 * When today already has a check-in (the biometric device took it without
 * asking about yesterday), the open day is shown above today's own punch:
 * one Check Out closes it at its shift end, and today's buttons stay usable.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, CameraCapture, useToast } from '@/components/ui';
import { LogIn, LogOut, CheckCircle2, MapPin, Camera as CameraIcon } from 'lucide-react';

function captureGPS(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 15000, maximumAge: 0, enableHighAccuracy: true },
    );
  });
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

/** HH:MM:SS between two instants, floored at zero. */
function fmtElapsed(fromIso: string, toMs: number): string {
  const ms = Math.max(0, toMs - new Date(fromIso).getTime());
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

type OpenDay = {
  date: string;
  inTime: string;
  inSourceLabel: string;
  shiftEnd: string;
  otEligible: boolean;
  lateAfterMinutes: number;
  /** Today already has a check-in (device or app): the open day closes at shift end, beside today's punch. */
  todayCheckedIn?: boolean;
};
type Status = { inTime: string | null; outTime: string | null; inSourceLabel?: string | null; outSourceLabel?: string | null; openDay?: OpenDay | null } | null;
type CameraMode = 'in' | 'out' | 'checkout' | null;
type LateReason = 'worked' | 'forgot';

function fmtDay(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short' });
}

export default function AttendancePunchCard() {
  const toast = useToast();
  const [status, setStatus] = useState<Status>(null);
  const [statusLoadError, setStatusLoadError] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [lateReason, setLateReason] = useState<LateReason | null>(null);
  // Punch-out refused because a live On-Duty is still on away from its site (code LIVE_OD_ON):
  // the card offers End On-Duty, then Punch Out again.
  const [liveOdBlock, setLiveOdBlock] = useState<{ siteName: string } | null>(null);
  const [endingOd, setEndingOd] = useState(false);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Synchronous re-entrancy guard — `submitting` is React state (applied on
  // the next render), so a second near-simultaneous call to handleCapture
  // could otherwise read it as still false and fire a second request.
  const submittingRef = useRef(false);

  // Keeps the previous status on failure rather than silently resetting to
  // "not punched in" — defaulting that way on a transient network error
  // would let an already-punched-in employee see "Punch In" again and hit
  // a guaranteed 409 on the next attempt.
  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ess/attendance/punch-status');
      if (!res.ok) { setStatusLoadError(true); return; }
      const json = await res.json();
      setStatus({ inTime: json.inTime, outTime: json.outTime, inSourceLabel: json.inSourceLabel ?? null, outSourceLabel: json.outSourceLabel ?? null, openDay: json.openDay ?? null });
      setStatusLoadError(false);
    } catch {
      setStatusLoadError(true);
    }
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  const openDay = status?.openDay ?? null;
  // The open day holds today's punch back only while today has no check-in yet.
  const blocking = Boolean(openDay && !openDay.todayCheckedIn);
  // Live ticking timer while punched in and not yet punched out.
  const ongoing = !blocking && Boolean(status?.inTime) && !status?.outTime;
  useEffect(() => {
    if (!ongoing) {
      if (tickRef.current) clearInterval(tickRef.current);
      return;
    }
    tickRef.current = setInterval(() => setNow(Date.now()), 1000);
    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [ongoing]);

  const handleCapture = async (photo: string) => {
    const mode = cameraMode;
    if (!mode || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const gps = await captureGPS();
      if (!gps) {
        setError('Could not get your GPS location. Please enable Location in your browser settings and try again.');
        return;
      }
      const closing = mode === 'checkout' ? openDay : null;
      const res = await fetch(`/api/ess/attendance/punch-${mode === 'in' ? 'in' : 'out'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photo,
          ...gps,
          ...(closing ? { openDayDate: closing.date, ...(lateReason ? { lateReason } : {}) } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        // Resync from the authoritative server state the error carries
        // (see punch-in/punch-out route.ts) instead of leaving the old,
        // now-stale `status` on screen — this is what previously produced
        // a contradictory "ONGOING" timer next to "Already punched out".
        if ('inTime' in json || 'outTime' in json) {
          setStatus({ inTime: json.inTime ?? null, outTime: json.outTime ?? null });
        } else {
          await fetchStatus();
        }
        if (json.code === 'LIVE_OD_ON') setLiveOdBlock({ siteName: json.liveOd?.siteName ?? 'the On-Duty site' });
        setError(json.error ?? (mode === 'checkout' ? 'Check out failed.' : `Punch ${mode === 'in' ? 'in' : 'out'} failed.`));
        if (mode === 'checkout') await fetchStatus();
        return;
      }
      toast.success(
        mode === 'in'
          ? 'Punched in successfully.'
          : mode === 'checkout'
            ? closing?.todayCheckedIn
              ? `Checked out for ${fmtDay(closing.date)}. That day is closed.`
              : `Checked out for ${closing ? fmtDay(closing.date) : 'that day'}. You can punch in for today now.`
            : 'Punched out successfully.'
      );
      setLateReason(null);
      setLiveOdBlock(null);
      // Field tracking starts/stops with the punch (LocationTracker listens).
      window.dispatchEvent(new Event('hrms:punch'));
      setNow(Date.now());
      await fetchStatus();
    } catch {
      setError('An unexpected error occurred.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setCameraMode(null);
    }
  };

  const endOnDuty = async () => {
    if (endingOd) return;
    setEndingOd(true);
    setError('');
    try {
      const gps = await captureGPS();
      const res = await fetch('/api/ess/live-od', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'end', ...(gps ?? {}) }),
      });
      const json = await res.json().catch(() => ({}));
      // 409 "not on OD" means it has already ended: nothing left in the way of the punch-out.
      if (!res.ok && res.status !== 409) { setError(json.error ?? 'Could not end On-Duty.'); return; }
      setLiveOdBlock(null);
      toast.success('On-Duty ended. Now punch out.');
      await fetchStatus();
    } catch {
      setError('Could not end On-Duty.');
    } finally {
      setEndingOd(false);
    }
  };

  const punchedIn = Boolean(status?.inTime);
  const punchedOut = Boolean(status?.outTime);
  const done = punchedIn && punchedOut;

  const bigDigits = status?.inTime
    ? fmtElapsed(status.inTime, status.outTime ? new Date(status.outTime).getTime() : now)
    : '00:00:00';

  const stateLabel = blocking ? 'CHECK-OUT PENDING' : done ? 'COMPLETED' : ongoing ? 'ONGOING' : 'NOT PUNCHED IN';
  const stateColor = blocking ? 'var(--color-warning)' : done ? 'var(--color-success)' : ongoing ? 'var(--primary)' : 'var(--text-muted)';

  // A late check-out by an OT-eligible employee needs a reason before the camera opens.
  const lateForOt = Boolean(
    openDay?.otEligible && now - new Date(openDay.shiftEnd).getTime() > openDay.lateAfterMinutes * 60_000
  );
  const canCheckOut = !lateForOt || lateReason !== null;

  if (cameraMode) {
    return (
      <div className="card p-6">
        <div className="flex flex-col items-center gap-3 py-2">
          {submitting ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)]/30 border-t-[var(--primary)]" />
              <p className="text-sm text-[var(--text-secondary)]">
                {cameraMode === 'in' ? 'Punching in…' : cameraMode === 'checkout' ? 'Checking out…' : 'Punching out…'}
              </p>
            </div>
          ) : (
            <CameraCapture
              title={cameraMode === 'in' ? 'Punch In Verification' : cameraMode === 'checkout' ? 'Check Out Verification' : 'Punch Out Verification'}
              onCapture={handleCapture}
              onCancel={() => setCameraMode(null)}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-6">
      {/* Big clock card */}
      <div className="card flex w-full max-w-sm flex-col items-center gap-4 p-8 text-center">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: stateColor, backgroundColor: `color-mix(in srgb, ${stateColor} 12%, transparent)` }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stateColor }} />
          {stateLabel}
        </span>

        <div className="font-mono text-5xl font-bold tabular-nums tracking-tight" style={{ color: 'var(--text-primary)' }}>
          {bigDigits}
        </div>

        {openDay && (
          <>
            <Alert tone="warning" className="w-full text-left">
              You didn&apos;t check out on <strong>{fmtDay(openDay.date)}</strong> (punched in at {fmtTime(openDay.inTime)}
              {openDay.inSourceLabel ? ` via ${openDay.inSourceLabel}` : ''}).{' '}
              {openDay.todayCheckedIn
                ? `You are already checked in today, so that day will close at its shift end, ${fmtTime(openDay.shiftEnd)}, with no OT. If you worked later, raise a Mis-punch request instead.`
                : 'Check out to close that day, then punch in for today.'}
            </Alert>
            {lateForOt && (
              <div className="w-full text-left">
                <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Your shift ended at {fmtTime(openDay.shiftEnd)}. What happened?
                </p>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Reason for late check-out">
                  {([
                    ['worked', 'Worked late', 'Sent to your manager for OT approval'],
                    ['forgot', 'Forgot to punch out', `Day closes at ${fmtTime(openDay.shiftEnd)}, no OT`],
                  ] as const).map(([value, label, hint]) => {
                    const selected = lateReason === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setLateReason(value)}
                        className="rounded-lg border p-3 text-left transition-colors"
                        style={{
                          borderColor: selected ? 'var(--primary)' : 'var(--border)',
                          backgroundColor: selected ? 'color-mix(in srgb, var(--primary) 8%, transparent)' : 'transparent',
                        }}
                      >
                        <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{label}</span>
                        <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Button variant={blocking ? 'danger' : 'secondary'} disabled={submitting || !canCheckOut} onClick={() => setCameraMode('checkout')} className="w-full">
              <LogOut className="mr-2 h-4 w-4" /> Check Out for {fmtDay(openDay.date)}
            </Button>
          </>
        )}
        {!blocking && !punchedIn && (
          <Button variant="primary" disabled={submitting} onClick={() => setCameraMode('in')} className="w-full">
            <LogIn className="mr-2 h-4 w-4" /> Punch In
          </Button>
        )}
        {!blocking && punchedIn && !punchedOut && (
          <Button variant="danger" disabled={submitting} onClick={() => setCameraMode('out')} className="w-full">
            <LogOut className="mr-2 h-4 w-4" /> Punch Out
          </Button>
        )}
        {!blocking && done && (
          <>
            <div className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 className="h-4 w-4" /> Punched out{status?.outSourceLabel ? ` on ${status.outSourceLabel}` : ''} at {fmtTime(status?.outTime ?? null)}
            </div>
            <Button variant="secondary" disabled={submitting} onClick={() => setCameraMode('out')} className="w-full">
              <LogOut className="mr-2 h-4 w-4" /> Punch out again
            </Button>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Your first punch in and last punch out of the day are the ones that count.
            </p>
          </>
        )}

        <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          <MapPin className="h-3 w-3" /> Location and
          <CameraIcon className="h-3 w-3" /> a quick camera check are required for every punch.
        </p>

        {error && (
          <p className="text-xs" style={{ color: 'var(--color-danger)' }}>{error}</p>
        )}
        {liveOdBlock && (
          <Button variant="secondary" disabled={endingOd || submitting} onClick={endOnDuty} className="w-full">
            <MapPin className="mr-2 h-4 w-4" /> {endingOd ? 'Ending On-Duty…' : `End On-Duty at ${liveOdBlock.siteName}`}
          </Button>
        )}
        {statusLoadError && !error && (
          <button
            onClick={() => fetchStatus()}
            className="text-xs font-medium underline"
            style={{ color: 'var(--color-danger)' }}
          >
            Couldn&apos;t load today&apos;s status — tap to retry
          </button>
        )}
      </div>

      {/* Today's in/out tiles */}
      <div className="grid w-full max-w-sm grid-cols-2 gap-3">
        <div className="card flex flex-col items-center gap-1 p-4">
          <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            <LogIn className="h-3 w-3" /> Punched In
          </span>
          <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{fmtTime(status?.inTime ?? null)}</span>
          {status?.inTime && status.inSourceLabel && (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>via {status.inSourceLabel}</span>
          )}
        </div>
        <div className="card flex flex-col items-center gap-1 p-4">
          <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            <LogOut className="h-3 w-3" /> Punched Out
          </span>
          <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{fmtTime(status?.outTime ?? null)}</span>
          {status?.outTime && status.outSourceLabel && (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>via {status.outSourceLabel}</span>
          )}
        </div>
      </div>
    </div>
  );
}
