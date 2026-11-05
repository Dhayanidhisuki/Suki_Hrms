'use client';

/**
 * Gate scan box (BRD §4): Security scans/pastes a QR token — a keyboard-wedge
 * scanner types it and hits Enter — the pass is verified live and the
 * matching gate action (check-in / check-out) is one click. Every attempt,
 * success or denial, lands in VisitorScanLog server-side.
 */

import { useEffect, useRef, useState } from 'react';
import { DoorOpen } from 'lucide-react';
import { PreviewButton, useToast } from '@/components/ui';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import LiveCameraCapture from './LiveCameraCapture';
import QrCameraScanner from './QrCameraScanner';

interface VerifiedPass {
  id: number;
  gatePassNo: string;
  visitorName: string;
  mobileNo: string;
  visitorTypeValue: string | null;
  purposeValue: string | null;
  personToMeet: string;
  status: string;
  gateName?: string | null;
  isWalkIn: boolean;
  photoUrl?: string | null;
  validFrom: string;
  validTo: string;
  plannedInTime?: string | null;
  plannedOutTime?: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  scansLeft: number;
  qrExpired?: boolean;
  qrExtensionPending?: boolean;
}

interface VerifyResponse {
  ok: boolean;
  reason?: string;
  watchlist?: string | null;
  /** Company setting "Photo required at check-in". */
  photoRequired?: boolean;
  pass?: VerifiedPass;
}

export default function GateScanBox({ mode = 'auto', onDone, autoToken }: { mode?: 'check-in' | 'check-out' | 'auto'; onDone?: () => void; /** A token to load and verify straight away — set by the walk-in form. */ autoToken?: string | null }) {
  const toast = useToast();
  const [token, setToken] = useState('');
  // The gate is no longer picked here: a gate login is tied to one gate (the
  // server enforces it), and the Security Lead scans any pass at any gate.
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResponse | null>(null);
  const [acting, setActing] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [extending, setExtending] = useState(false);
  const [checkedInPass, setCheckedInPass] = useState<{ id: number; gatePassNo: string; visitorName: string; email: string | null } | null>(null);
  const [scanning, setScanning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchCurrentUser().then(setMe).catch(() => {});
    inputRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (!autoToken) return;
    setToken(autoToken);
    void verify(autoToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoToken]);

  const verify = async (tokenOverride?: string) => {
    const t = (tokenOverride ?? token).trim();
    if (!t) return;
    setVerifying(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes/verify?token=${encodeURIComponent(t)}`);
      const json: VerifyResponse = await res.json().catch(() => ({} as VerifyResponse));
      if (!res.ok) {
        setResult({ ok: false, reason: (json as { error?: string }).error ?? 'Verification failed' });
        return;
      }
      setResult(json);
    } finally {
      setVerifying(false);
    }
  };

  const act = async () => {
    if (!result?.pass) return;
    // Auto mode: the pass status picks the action — APPROVED scans check in,
    // CHECKED_IN scans check out. A checked-out pass never verifies again.
    const action = mode === 'auto'
      ? (result.pass.status === 'CHECKED_IN' ? 'check-out' : 'check-in')
      : mode;
    setActing(true);
    try {
      // Photo first when captured or required — check-in validates it.
      if (action === 'check-in' && photoFile) {
        const fd = new FormData();
        fd.append('file', photoFile);
        const up = await fetch(`/api/visitor/gate-passes/${result.pass.id}/photo`, { method: 'POST', body: fd });
        if (!up.ok) {
          const err = await up.json().catch(() => ({}));
          toast.error(err.error ?? 'Photo upload failed');
          return;
        }
      }
      const res = await fetch(`/api/visitor/gate-passes/${result.pass.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Action failed');
        return;
      }
      toast.success(action === 'check-in' ? `${result.pass.visitorName} checked in` : `${result.pass.visitorName} checked out`);
      // Check-in leaves the pass card up with a Print-mini-pass offer — the
      // mini pass PDF carries the gate photo that was just captured.
      if (action === 'check-in') {
        setCheckedInPass({ id: result.pass.id, gatePassNo: result.pass.gatePassNo, visitorName: result.pass.visitorName, email: (json as { email?: string }).email ?? null });
        setResult(null);
        setPhotoFile(null);
        setToken('');
        inputRef.current?.focus();
      } else {
        reset();
      }
      onDone?.();
    } finally {
      setActing(false);
    }
  };

  const requestExtension = async () => {
    if (!pass) return;
    setExtending(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes/${pass.id}/extend-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes: 120 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Extension request failed');
        return;
      }
      toast.success('Extension requested — the pass approver has been notified');
      setResult({ ...result!, pass: { ...pass, qrExtensionPending: true } });
    } finally {
      setExtending(false);
    }
  };

  const reset = () => {
    setToken('');
    setResult(null);
    setPhotoFile(null);
    setScanning(false);
    inputRef.current?.focus();
  };

  const pass = result?.pass;
  // Auto: APPROVED → check-in (photo mandatory — it lands on the mini pass),
  // CHECKED_IN → check-out.
  const isCheckIn = mode === 'auto' ? pass?.status === 'APPROVED' : mode === 'check-in';
  const photoRequired = result?.photoRequired !== false;
  const photoReady = !isCheckIn || !photoRequired || !!photoFile || !!pass?.photoUrl;
  const actionAllowed =
    !!pass &&
    !!result?.ok &&
    photoReady &&
    (isCheckIn ? pass.status === 'APPROVED' : pass.status === 'CHECKED_IN');

  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <input
            ref={inputRef}
            value={token}
            onChange={(e) => { setToken(e.target.value); setResult(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void verify(); } }}
            placeholder="Scan or paste visitor QR token, then Enter"
            className="w-full rounded-lg border px-3 py-3 text-base font-medium focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
          />
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
          title={me?.roleCode === 'security' ? 'This login only scans passes issued for its own gate' : 'Scan any pass at any gate'}
        >
          <DoorOpen className="h-4 w-4" style={{ color: 'var(--primary)' }} />
          {me?.roleCode === 'security' ? (me.gateName ?? 'No gate assigned') : 'All gates'}
        </span>
        <button
          onClick={() => void verify()}
          disabled={verifying || !token.trim()}
          className="rounded-lg px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          {verifying ? 'Verifying…' : 'Verify'}
        </button>
        <button
          type="button"
          onClick={() => setScanning((s) => !s)}
          className="rounded-lg px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--primary)' }}
          title="Scan the QR code with the camera"
        >
          {scanning ? 'Close camera' : 'Scan QR'}
        </button>
        {result && (
          <button onClick={reset} className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
            Clear
          </button>
        )}
      </div>

      {scanning && (
        <QrCameraScanner
          onDetect={(t) => {
            setScanning(false);
            setToken(t);
            setResult(null);
            void verify(t);
          }}
          onClose={() => setScanning(false)}
        />
      )}

      {result && !pass && (
        <p className="mt-3 text-sm font-medium" style={{ color: 'var(--color-danger)' }}>
          {result.reason ?? 'Verification failed'}
        </p>
      )}

      {pass && (
        <div className="mt-4 rounded-lg border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {pass.visitorName} <span style={{ color: 'var(--text-muted)' }}>({pass.gatePassNo}{pass.isWalkIn ? ' · walk-in' : ''})</span>
              </p>
              <p style={{ color: 'var(--text-muted)' }}>
                To meet: {pass.personToMeet} · {pass.purposeValue ?? '—'} · {pass.visitorTypeValue ?? '—'}
              </p>
              <p style={{ color: 'var(--text-muted)' }}>Gate: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{pass.gateName ?? 'Not assigned'}</span></p>
              <p style={{ color: 'var(--text-muted)' }}>
                Valid: {new Date(pass.validFrom).toLocaleString()} → {new Date(pass.validTo).toLocaleString()} · Status: {pass.status}
              </p>
              {(pass.plannedInTime || pass.plannedOutTime) && (
                <p style={{ color: 'var(--text-muted)' }}>
                  Planned: in {pass.plannedInTime ?? '—'} · out {pass.plannedOutTime ?? '—'}
                </p>
              )}
              {result.watchlist && (
                <p className="font-medium" style={{ color: 'var(--color-danger)' }}>Watchlist match: {result.watchlist}</p>
              )}
              {!result.ok && (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium" style={{ color: 'var(--color-danger)' }}>{result.reason}</p>
                  {pass.qrExpired && !pass.qrExtensionPending && (
                    <button
                      type="button"
                      onClick={() => void requestExtension()}
                      disabled={extending}
                      className="rounded-lg border px-3 py-1 text-xs font-semibold disabled:opacity-50"
                      style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}
                    >
                      {extending ? 'Requesting…' : 'Request QR extension (+2h)'}
                    </button>
                  )}
                  {pass.qrExtensionPending && (
                    <span className="text-xs font-medium" style={{ color: 'var(--color-warning)' }}>
                      Extension pending with approver
                    </span>
                  )}
                </div>
              )}
              {isCheckIn && pass.status === 'APPROVED' && (
                <div className="pt-1">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    Visitor photo <span style={{ color: 'var(--color-danger)' }}>(required — goes on the mini pass)</span>
                  </label>
                  <div className="mt-1.5 flex flex-wrap items-start gap-4">
                    <LiveCameraCapture onCapture={setPhotoFile} />
                    <div className="space-y-1.5">
                      {pass.photoUrl && !photoFile && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={pass.photoUrl} alt="Visitor" className="h-16 w-16 rounded-lg object-cover" />
                      )}
                      {photoFile && (
                        <p className="text-xs font-medium" style={{ color: 'var(--color-success)' }}>
                          Photo captured — will be saved on check-in
                        </p>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                        className="text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => void act()}
              disabled={!actionAllowed || acting}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-success, var(--primary))' }}
            >
              {acting ? 'Saving…' : isCheckIn ? 'Check In' : 'Check Out'}
            </button>
          </div>
        </div>
      )}

      {isCheckIn && !photoReady && pass?.status === 'APPROVED' && result?.ok && (
        <p className="mt-2 text-xs" style={{ color: 'var(--color-warning)' }}>
          Capture a photo to enable Check In
        </p>
      )}

      {checkedInPass && (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
          style={{ borderColor: 'var(--color-success)', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="text-sm">
            <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {checkedInPass.visitorName} checked in — {checkedInPass.gatePassNo}
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {checkedInPass.email
                ? `Mini pass emailed to ${checkedInPass.email}`
                : 'No visitor email on the pass — print the mini pass to hand over'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PreviewButton
              size="md"
              source={`/api/visitor/gate-passes/${checkedInPass.id}/mini-pass.pdf`}
              title={`Mini pass — ${checkedInPass.gatePassNo}`}
              fileName={`mini-pass-${checkedInPass.gatePassNo}.pdf`}
            />
            <a
              href={`/api/visitor/gate-passes/${checkedInPass.id}/mini-pass.pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Print mini pass
            </a>
            <button
              type="button"
              onClick={() => setCheckedInPass(null)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
