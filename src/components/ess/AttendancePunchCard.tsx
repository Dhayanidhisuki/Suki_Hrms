'use client';

/**
 * In-app (HRMS) attendance punch in/out — a third capture method alongside
 * app/biometric sync (see src/lib/attendanceMerge.ts), gated per company by
 * the superadmin (Company.hrmsAttendancePunchEnabled, default off). Only
 * rendered by the ESS attendance page when the signed-in user's company has
 * opted in — see fetchCurrentUser().hrmsAttendancePunchEnabled.
 *
 * Same GPS + camera-liveness pattern as src/app/ess/visit-log/page.tsx:
 * open CameraCapture → on capture, resolve GPS → POST. Neither punch is
 * sent without both a resolved location and a captured selfie — enforced
 * here AND again server-side (src/lib/attendancePunch.ts).
 */

import { useCallback, useEffect, useState } from 'react';
import { Button, CameraCapture, SectionCard, useToast } from '@/components/ui';
import { LogIn, LogOut, CheckCircle2 } from 'lucide-react';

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

type Status = { inTime: string | null; outTime: string | null } | null;
type CameraMode = 'in' | 'out' | null;

export default function AttendancePunchCard() {
  const toast = useToast();
  const [status, setStatus] = useState<Status>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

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
      fetchStatus();
    } catch {
      setError('An unexpected error occurred.');
      setCameraMode(null);
    } finally {
      setSubmitting(false);
    }
  };

  if (cameraMode) {
    return (
      <SectionCard title="HRMS Attendance Punch">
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
      </SectionCard>
    );
  }

  const punchedIn = Boolean(status?.inTime);
  const punchedOut = Boolean(status?.outTime);

  return (
    <SectionCard
      title="HRMS Attendance Punch"
      description="Punch in/out from here — location and a quick camera check are required."
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 text-sm">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <LogIn className="h-4 w-4" /> In: <span className="font-semibold">{fmtTime(status?.inTime ?? null)}</span>
          </span>
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <LogOut className="h-4 w-4" /> Out: <span className="font-semibold">{fmtTime(status?.outTime ?? null)}</span>
          </span>
          {punchedIn && punchedOut && (
            <span className="flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Done for today
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={punchedIn}
            onClick={() => setCameraMode('in')}
          >
            <LogIn className="mr-1.5 h-3.5 w-3.5" /> Punch In
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!punchedIn || punchedOut}
            onClick={() => setCameraMode('out')}
          >
            <LogOut className="mr-1.5 h-3.5 w-3.5" /> Punch Out
          </Button>
        </div>
      </div>
      {error && (
        <p className="mt-3 text-xs" style={{ color: 'var(--color-danger)' }}>{error}</p>
      )}
    </SectionCard>
  );
}
