'use client';

/**
 * Gate scan box (BRD §4): Security scans/pastes a QR token — a keyboard-wedge
 * scanner types it and hits Enter — the pass is verified live and the
 * matching gate action (check-in / check-out) is one click. Every attempt,
 * success or denial, lands in VisitorScanLog server-side.
 */

import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui';

interface VerifiedPass {
  id: number;
  gatePassNo: string;
  visitorName: string;
  mobileNo: string;
  visitorTypeValue: string | null;
  purposeValue: string | null;
  personToMeet: string;
  status: string;
  isWalkIn: boolean;
  photoUrl?: string | null;
  validFrom: string;
  validTo: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  scansLeft: number;
}

interface VerifyResponse {
  ok: boolean;
  reason?: string;
  watchlist?: string | null;
  pass?: VerifiedPass;
}

export default function GateScanBox({ mode, onDone }: { mode: 'check-in' | 'check-out'; onDone?: () => void }) {
  const toast = useToast();
  const [token, setToken] = useState('');
  const [gate, setGate] = useState('');
  const [gates, setGates] = useState<{ label: string; value: string }[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResponse | null>(null);
  const [acting, setActing] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoRequired, setPhotoRequired] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/masters/gate-locations?limit=100&status=active')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setGates((j.data as { name: string }[]).map((g) => ({ label: g.name, value: g.name }))))
      .catch(() => {});
    if (mode === 'check-in') {
      fetch('/api/visitor/config')
        .then((r) => (r.ok ? r.json() : {}))
        .then((cfg: { photoRequiredOnCheckIn?: boolean }) => setPhotoRequired(!!cfg.photoRequiredOnCheckIn))
        .catch(() => {});
    }
    inputRef.current?.focus();
  }, [mode]);

  const verify = async () => {
    const t = token.trim();
    if (!t) return;
    setVerifying(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes/verify?token=${encodeURIComponent(t)}${gate ? `&gate=${encodeURIComponent(gate)}` : ''}`);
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
    setActing(true);
    try {
      // Photo first when captured or required — check-in validates it.
      if (mode === 'check-in' && photoFile) {
        const fd = new FormData();
        fd.append('file', photoFile);
        const up = await fetch(`/api/visitor/gate-passes/${result.pass.id}/photo`, { method: 'POST', body: fd });
        if (!up.ok) {
          const err = await up.json().catch(() => ({}));
          toast.error(err.error ?? 'Photo upload failed');
          return;
        }
      }
      const res = await fetch(`/api/visitor/gate-passes/${result.pass.id}/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gate: gate || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Action failed');
        return;
      }
      toast.success(mode === 'check-in' ? `${result.pass.visitorName} checked in` : `${result.pass.visitorName} checked out`);
      reset();
      onDone?.();
    } finally {
      setActing(false);
    }
  };

  const reset = () => {
    setToken('');
    setResult(null);
    setPhotoFile(null);
    inputRef.current?.focus();
  };

  const pass = result?.pass;
  const actionAllowed =
    !!pass &&
    !!result?.ok &&
    (mode === 'check-in' ? pass.status === 'APPROVED' : pass.status === 'CHECKED_IN');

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
            className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
          />
        </div>
        <select
          value={gate}
          onChange={(e) => setGate(e.target.value)}
          className="rounded-lg border px-3 py-2 text-sm"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
        >
          <option value="">— Gate —</option>
          {gates.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
        <button
          onClick={() => void verify()}
          disabled={verifying || !token.trim()}
          className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          {verifying ? 'Verifying…' : 'Verify'}
        </button>
        {result && (
          <button onClick={reset} className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
            Clear
          </button>
        )}
      </div>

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
              <p style={{ color: 'var(--text-muted)' }}>
                Valid: {new Date(pass.validFrom).toLocaleString()} → {new Date(pass.validTo).toLocaleString()} · Status: {pass.status}
              </p>
              {result.watchlist && (
                <p className="font-medium" style={{ color: 'var(--color-danger)' }}>Watchlist match: {result.watchlist}</p>
              )}
              {!result.ok && (
                <p className="font-medium" style={{ color: 'var(--color-danger)' }}>{result.reason}</p>
              )}
              {mode === 'check-in' && pass.status === 'APPROVED' && (
                <div className="pt-1">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    Visitor photo {photoRequired ? '(required)' : '(optional)'}
                  </label>
                  <div className="mt-1 flex items-center gap-3">
                    {pass.photoUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pass.photoUrl} alt="Visitor" className="h-12 w-12 rounded-lg object-cover" />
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
              )}
            </div>
            <button
              onClick={() => void act()}
              disabled={!actionAllowed || acting}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--color-success, var(--primary))' }}
            >
              {acting ? 'Saving…' : mode === 'check-in' ? 'Check In' : 'Check Out'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
