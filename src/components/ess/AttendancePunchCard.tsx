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
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, CameraCapture, useToast } from '@/components/ui';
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

type Status = { inTime: string | null; outTime: string | null } | null;
type CameraMode = 'in' | 'out' | null;

export default function AttendancePunchCard() {
  const toast = useToast();
  const [status, setStatus] = useState<Status>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ess/attendance/punch-status');
      if (!res.ok) return;
      const json = await res.json();
      setStatus({ inTime: json.inTime, outTime: json.outTime });
    } catch {
      // Silent — the card still renders with its buttons; a retry happens on next punch attempt.
    }
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  // Live ticking timer while punched in and not yet punched out.
  const ongoing = Boolean(status?.inTime) && !status?.outTime;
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
    if (!mode) return;
    setSubmitting(true);
    setError('');
    try {
      const gps = await captureGPS();
      if (!gps) {
        setError('Could not get your GPS location. Please enable Location in your browser settings and try again.');
        setSubmitting(false);
        setCameraMode(null);
        return;
      }
      const res = await fetch(`/api/ess/attendance/punch-${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo, ...gps }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? `Punch ${mode === 'in' ? 'in' : 'out'} failed.`);
        setSubmitting(false);
        setCameraMode(null);
        return;
      }
      toast.success(mode === 'in' ? 'Punched in successfully.' : 'Punched out successfully.');
      setCameraMode(null);
      setNow(Date.now());
      fetchStatus();
    } catch {
      setError('An unexpected error occurred.');
      setCameraMode(null);
    } finally {
      setSubmitting(false);
    }
  };

  const punchedIn = Boolean(status?.inTime);
  const punchedOut = Boolean(status?.outTime);
  const done = punchedIn && punchedOut;

  const bigDigits = punchedIn
    ? ongoing
      ? fmtElapsed(status!.inTime as string, now)
      : fmtElapsed(status!.inTime as string, new Date(status!.outTime as string).getTime())
    : '00:00:00';

  const stateLabel = done ? 'COMPLETED' : ongoing ? 'ONGOING' : 'NOT PUNCHED IN';
  const stateColor = done ? 'var(--color-success)' : ongoing ? 'var(--primary)' : 'var(--text-muted)';

  if (cameraMode) {
    return (
      <div className="card p-6">
        <div className="flex flex-col items-center gap-3 py-2">
          {submitting ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--primary)]/30 border-t-[var(--primary)]" />
              <p className="text-sm text-[var(--text-secondary)]">
                {cameraMode === 'in' ? 'Punching in…' : 'Punching out…'}
              </p>
            </div>
          ) : (
            <CameraCapture
              title={cameraMode === 'in' ? 'Punch In Verification' : 'Punch Out Verification'}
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

        {!punchedIn && (
          <Button variant="primary" onClick={() => setCameraMode('in')} className="w-full">
            <LogIn className="mr-2 h-4 w-4" /> Punch In
          </Button>
        )}
        {punchedIn && !punchedOut && (
          <Button variant="danger" onClick={() => setCameraMode('out')} className="w-full">
            <LogOut className="mr-2 h-4 w-4" /> Punch Out
          </Button>
        )}
        {done && (
          <div className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--color-success)' }}>
            <CheckCircle2 className="h-4 w-4" /> All done for today
          </div>
        )}

        <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          <MapPin className="h-3 w-3" /> Location and
          <CameraIcon className="h-3 w-3" /> a quick camera check are required for every punch.
        </p>

        {error && (
          <p className="text-xs" style={{ color: 'var(--color-danger)' }}>{error}</p>
        )}
      </div>

      {/* Today's in/out tiles */}
      <div className="grid w-full max-w-sm grid-cols-2 gap-3">
        <div className="card flex flex-col items-center gap-1 p-4">
          <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            <LogIn className="h-3 w-3" /> Punched In
          </span>
          <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{fmtTime(status?.inTime ?? null)}</span>
        </div>
        <div className="card flex flex-col items-center gap-1 p-4">
          <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            <LogOut className="h-3 w-3" /> Punched Out
          </span>
          <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{fmtTime(status?.outTime ?? null)}</span>
        </div>
      </div>
    </div>
  );
}
