'use client';

/**
 * Guided capture of the five enrollment photos (straight, turned left,
 * turned right, chin up, chin down) for the punch photo check.
 *
 * Layout: progress bar with % complete on top; camera with the current
 * pose's instruction on the left; the five steps (thumbnail + status, click
 * to retake) and tips on the right; Cancel / Save photos always visible at
 * the bottom — Save is enabled once all five photos are good.
 *
 * One camera stream for the whole set. Each shot is checked on the server
 * as soon as it is taken (POST /api/ess/face/check — one live face, big
 * enough) so a bad shot is retaken there and then. If the server still
 * rejects some on save (it checks again), those poses are reopened.
 *
 * Used by ESS (src/app/ess/attendance-punch/face/page.tsx) and by HR
 * capturing in person (Workforce › Face Enrollment).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, AlertCircle, Loader2, Sun, Glasses, Users, Smartphone, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ScanFace } from 'lucide-react';
import { Button } from '@/components/ui';
import { ENROLL_POSES, POSE_HINT, POSE_LABEL, type EnrollPose } from '@/lib/faceScoring';

type Shot = { photo: string; state: 'checking' | 'ok' | 'bad'; message?: string };
export type SubmitOutcome = { ok: true } | { ok: false; error?: string; problems?: Partial<Record<EnrollPose, string>> | null };

interface Props {
  /** Sends the five photos; resolve with the server's per-pose problems to reopen those shots. */
  onSubmit: (photos: { pose: EnrollPose; photo: string }[]) => Promise<SubmitOutcome>;
  onCancel: () => void;
  submitLabel?: string;
}

/** Direction shown on the guide for each pose (as the person sees the mirrored preview). */
const POSE_ICON: Record<EnrollPose, typeof ArrowLeft | null> = { front: null, left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown };

const TIPS = [
  { icon: Sun, text: 'Face a window or light — not with the light behind you.' },
  { icon: Glasses, text: 'Wear glasses if you usually wear them. Take off cap or mask.' },
  { icon: Users, text: 'Only you in the frame.' },
  { icon: Smartphone, text: 'Hold the camera at eye level, about an arm’s length away.' },
];

export default function FaceEnrollCapture({ onSubmit, onCancel, submitLabel = 'Save photos' }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [shots, setShots] = useState<Partial<Record<EnrollPose, Shot>>>({});
  const [current, setCurrent] = useState<EnrollPose | null>('front');
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [flash, setFlash] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (streamRef.current) {
      // Re-attach to a freshly mounted <video> (e.g. after the summary view).
      if (videoRef.current && videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        await videoRef.current.play().catch(() => {});
      }
      return;
    }
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    } catch {
      setCameraError('Camera access was denied. Allow the camera for this site in your browser (the camera icon in the address bar) and try again.');
    }
  }, []);

  // Camera on while a pose is being taken, off once all five are in.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (current) void startCamera();
    else stopCamera();
  }, [current, startCamera, stopCamera]);
  useEffect(() => stopCamera, [stopCamera]);

  const nextOpenPose = (s: Partial<Record<EnrollPose, Shot>>, after: EnrollPose | null): EnrollPose | null => {
    const start = after ? ENROLL_POSES.indexOf(after) + 1 : 0;
    for (let k = 0; k < ENROLL_POSES.length; k++) {
      const p = ENROLL_POSES[(start + k) % ENROLL_POSES.length]!;
      if (s[p]?.state !== 'ok' && s[p]?.state !== 'checking') return p;
    }
    return null;
  };

  const take = useCallback(async () => {
    const pose = current;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!pose || !video || !canvas || !cameraReady) return;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    const photo = canvas.toDataURL('image/jpeg', 0.85);
    setFlash(true);
    setTimeout(() => setFlash(false), 180);

    const afterTake: Partial<Record<EnrollPose, Shot>> = { ...shots, [pose]: { photo, state: 'checking' } };
    setShots((prev) => ({ ...prev, [pose]: { photo, state: 'checking' } }));
    setSendError('');
    // Move on straight away; the check result comes back while the next pose is lined up.
    setCurrent(nextOpenPose(afterTake, pose));

    let result: Shot;
    try {
      const res = await fetch('/api/ess/face/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photo }) });
      const json = await res.json().catch(() => ({}));
      result = res.ok && json.ok ? { photo, state: 'ok' } : { photo, state: 'bad', message: json.message ?? json.error ?? 'This photo could not be checked. Take it again.' };
    } catch {
      result = { photo, state: 'bad', message: 'No connection. Take it again.' };
    }
    setShots((prev) => (prev[pose]?.photo === photo ? { ...prev, [pose]: result } : prev));
    if (result.state === 'bad') setCurrent((c) => c ?? pose);
  }, [current, cameraReady, shots]);

  // Space or Enter takes the photo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      if ((e.key === ' ' || e.key === 'Enter') && current && cameraReady) { e.preventDefault(); void take(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, cameraReady, take]);

  const retake = (pose: EnrollPose) => {
    setShots((prev) => { const n = { ...prev }; delete n[pose]; return n; });
    setCurrent(pose);
  };

  const okCount = ENROLL_POSES.filter((p) => shots[p]?.state === 'ok').length;
  const pct = Math.round((okCount / ENROLL_POSES.length) * 100);
  const allOk = okCount === ENROLL_POSES.length;
  const checking = ENROLL_POSES.some((p) => shots[p]?.state === 'checking');
  const badCount = ENROLL_POSES.filter((p) => shots[p]?.state === 'bad').length;

  const send = async () => {
    if (!allOk || sending) return;
    setSending(true);
    setSendError('');
    try {
      const outcome = await onSubmit(ENROLL_POSES.map((pose) => ({ pose, photo: shots[pose]!.photo })));
      if (!outcome.ok) {
        const problems = outcome.problems ?? {};
        const bad = Object.keys(problems) as EnrollPose[];
        if (bad.length) {
          setShots((prev) => {
            const n = { ...prev };
            for (const p of bad) n[p] = { photo: prev[p]!.photo, state: 'bad', message: problems[p] };
            return n;
          });
          setCurrent(bad[0]!);
        }
        setSendError(outcome.error ?? 'The photos could not be saved.');
      }
    } finally {
      setSending(false);
    }
  };

  const currentShot = current ? shots[current] : undefined;
  const PoseIcon = current ? POSE_ICON[current] : null;

  const statusOf = (pose: EnrollPose): { text: string; color: string } => {
    const s = shots[pose];
    if (!s) return current === pose ? { text: 'Now', color: 'var(--primary)' } : { text: 'Waiting', color: 'var(--text-muted)' };
    if (s.state === 'checking') return { text: 'Checking…', color: 'var(--text-muted)' };
    if (s.state === 'ok') return { text: 'Done', color: 'var(--color-success)' };
    return { text: 'Retake', color: 'var(--color-danger)' };
  };

  return (
    <div className="space-y-5">
      {/* Progress */}
      <div>
        <div className="mb-2 flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {allOk ? 'All photos done' : current ? `Photo ${ENROLL_POSES.indexOf(current) + 1} of ${ENROLL_POSES.length}` : checking ? 'Checking your photos…' : 'Some photos need retaking'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">{okCount} of {ENROLL_POSES.length} photos done{badCount ? ` · ${badCount} to retake` : ''}</p>
          </div>
          <span className="text-2xl font-bold tabular-nums" style={{ color: allOk ? 'var(--color-success)' : 'var(--primary)' }}>{pct}%</span>
        </div>
        <div className="flex gap-1.5" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Photos completed">
          {ENROLL_POSES.map((pose) => {
            const s = shots[pose];
            const bg = s?.state === 'ok' ? 'var(--color-success)' : s?.state === 'bad' ? 'var(--color-danger)' : s?.state === 'checking' ? 'var(--color-warning)' : 'var(--bg-subtle)';
            return (
              <span
                key={pose}
                className={`h-2 flex-1 rounded-full transition-colors ${s?.state === 'checking' ? 'animate-pulse' : ''}`}
                style={{ backgroundColor: bg, outline: current === pose ? '2px solid var(--primary)' : undefined, outlineOffset: 1 }}
              />
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* Camera / summary */}
        <div className="flex flex-col items-center gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          {current ? (
            <>
              <div className="flex items-center gap-2 text-center">
                <span className="flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ backgroundColor: 'var(--primary)' }}>
                  {PoseIcon ? <PoseIcon className="h-4 w-4" /> : <ScanFace className="h-4 w-4" />}
                </span>
                <div className="text-left">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{POSE_LABEL[current]}</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{POSE_HINT[current]}</p>
                </div>
              </div>

              {cameraError ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <AlertCircle className="h-8 w-8 text-[var(--color-danger)]" />
                  <p className="max-w-xs text-sm text-[var(--text-secondary)]">{cameraError}</p>
                  <Button size="sm" onClick={() => void startCamera()}><Camera className="mr-1.5 h-3.5 w-3.5" /> Try again</Button>
                </div>
              ) : (
                <div className="relative w-full max-w-[440px] overflow-hidden rounded-xl border-2 bg-black shadow-sm" style={{ aspectRatio: '4 / 3', borderColor: currentShot?.state === 'bad' ? 'var(--color-danger)' : 'var(--primary)' }}>
                  <video ref={videoRef} className="h-full w-full object-cover" style={{ transform: 'scaleX(-1)' }} muted playsInline />
                  {/* Oval guide with the direction to turn */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="rounded-[50%] border-[3px] border-dashed border-white/80" style={{ width: '44%', height: '74%' }} />
                  </div>
                  {PoseIcon && (
                    <span
                      className="pointer-events-none absolute flex h-10 w-10 animate-pulse items-center justify-center rounded-full bg-black/55 text-white"
                      style={current === 'left' ? { left: 12, top: '45%' } : current === 'right' ? { right: 12, top: '45%' } : current === 'up' ? { top: 10, left: 'calc(50% - 20px)' } : { bottom: 10, left: 'calc(50% - 20px)' }}
                      aria-hidden
                    >
                      <PoseIcon className="h-5 w-5" />
                    </span>
                  )}
                  {flash && <div className="pointer-events-none absolute inset-0 bg-white/70" />}
                  {!cameraReady && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
                      <Camera className="h-7 w-7 animate-pulse text-white" />
                      <p className="text-xs text-white">Starting camera…</p>
                    </div>
                  )}
                </div>
              )}

              {currentShot?.state === 'bad' && (
                <div className="flex w-full max-w-[440px] items-start gap-2 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg, rgba(220,38,38,0.06))', color: 'var(--color-danger)' }}>
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{currentShot.message}</span>
                </div>
              )}

              <Button disabled={!cameraReady} onClick={() => void take()} className="w-full max-w-[440px]">
                <Camera className="mr-1.5 h-4 w-4" /> Take photo
              </Button>
              <p className="text-[11px] text-[var(--text-muted)]">Tip: press Space to take the photo.</p>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              {checking ? (
                <Loader2 className="h-10 w-10 animate-spin text-[var(--primary)]" />
              ) : allOk ? (
                <span className="flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--color-success)' }}><Check className="h-7 w-7 text-white" /></span>
              ) : (
                <AlertCircle className="h-10 w-10 text-[var(--color-danger)]" />
              )}
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {checking ? 'Checking your photos…' : allOk ? 'All five photos look good.' : 'Some photos need to be taken again.'}
              </p>
              <p className="max-w-xs text-xs text-[var(--text-muted)]">
                {allOk ? `Click “${submitLabel}” below. To redo one, click it in the list.` : 'Click a photo marked Retake in the list.'}
              </p>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Steps + tips */}
        <div className="space-y-4">
          <ol className="space-y-1.5">
            {ENROLL_POSES.map((pose, i) => {
              const s = shots[pose];
              const st = statusOf(pose);
              const active = current === pose;
              return (
                <li key={pose}>
                  <button
                    type="button"
                    onClick={() => retake(pose)}
                    title={s?.state === 'bad' ? s.message : s ? `${POSE_LABEL[pose]} — click to take again` : POSE_LABEL[pose]}
                    className="flex w-full items-center gap-3 rounded-lg border px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                    style={{ borderColor: active ? 'var(--primary)' : s?.state === 'bad' ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: active ? 'var(--primary-light)' : undefined }}
                  >
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-[var(--bg-subtle)]" style={{ borderColor: 'var(--border-main)' }}>
                      {s ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.photo} alt="" className="h-full w-full object-cover" style={{ transform: 'scaleX(-1)' }} />
                      ) : (
                        <span className="text-xs font-semibold text-[var(--text-muted)]">{i + 1}</span>
                      )}
                      {s?.state === 'checking' && <span className="absolute inset-0 flex items-center justify-center bg-black/40"><Loader2 className="h-4 w-4 animate-spin text-white" /></span>}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[var(--text-primary)]">{POSE_LABEL[pose]}</span>
                      <span className="block truncate text-[11px]" style={{ color: st.color }}>
                        {s?.state === 'bad' ? s.message : st.text}
                      </span>
                    </span>
                    {s?.state === 'ok' && <Check className="h-4 w-4 shrink-0 text-[var(--color-success)]" />}
                    {s?.state === 'bad' && <RefreshCw className="h-4 w-4 shrink-0 text-[var(--color-danger)]" />}
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">For a good match</p>
            <ul className="space-y-1.5">
              {TIPS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" /> {text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Actions — always visible */}
      <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: 'var(--border-main)' }}>
        <p className="text-xs" style={{ color: sendError ? 'var(--color-danger)' : 'var(--text-muted)' }}>
          {sendError || (allOk ? 'All five photos are ready to save.' : `Take all ${ENROLL_POSES.length} photos to save (${okCount}/${ENROLL_POSES.length} done).`)}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => { stopCamera(); onCancel(); }} disabled={sending}>Cancel</Button>
          <Button onClick={() => void send()} disabled={!allOk || sending}>
            {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
            {sending ? 'Saving…' : submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
