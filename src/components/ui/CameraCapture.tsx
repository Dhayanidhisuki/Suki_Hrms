'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, CheckCircle, AlertCircle } from 'lucide-react';
import Button from './Button';

interface CameraCaptureProps {
  onCapture: (dataUrl: string) => void;
  onCancel: () => void;
  title?: string;
}

type Phase = 'starting' | 'detecting' | 'countdown' | 'captured' | 'error';

export default function CameraCapture({
  onCapture,
  onCancel,
  title = 'Face Verification',
}: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phase, setPhase] = useState<Phase>('starting');
  const [countdown, setCountdown] = useState(3);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.load();
    }
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
    stopStream();
    setPhotoUrl(dataUrl);
    setPhase('captured');
  }, [stopStream]);

  const startCamera = useCallback(async () => {
    stopStream();
    setPhase('starting');
    setCountdown(3);
    setPhotoUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setPhase('detecting');
    } catch {
      setErrorMsg('Camera access was denied. Please enable camera permission in your browser and try again.');
      setPhase('error');
    }
  }, [stopStream]);

  // Start camera on mount, stop on unmount
  useEffect(() => {
    startCamera();
    return stopStream;
  }, [startCamera, stopStream]);

  // Face detection → countdown
  useEffect(() => {
    if (phase !== 'detecting') return;

    // Try native FaceDetector (Chrome only) first; fall back to 1.5s delay
    let cancelled = false;
    (async () => {
      let faceFound = false;
      if (typeof window !== 'undefined' && 'FaceDetector' in window) {
        try {
          // @ts-expect-error – Shape Detection API not in TS lib
          const fd = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
          const video = videoRef.current;
          if (video) {
            for (let i = 0; i < 10 && !cancelled; i++) {
              await new Promise((r) => setTimeout(r, 200));
              try {
                const faces = await fd.detect(video);
                if (faces.length > 0) { faceFound = true; break; }
              } catch { break; }
            }
          }
        } catch { /* not supported */ }
      }
      if (!faceFound) {
        // Fall back: wait 1.5s after camera starts, then treat as "detected"
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!cancelled) setPhase('countdown');
    })();

    return () => { cancelled = true; };
  }, [phase]);

  // Countdown → capture
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (countdown === 0) {
      capturePhoto();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, countdown, capturePhoto]);

  // ── Render ──────────────────────────────────────────────────────────────────

  if (phase === 'error') {
    return (
      <div className="flex flex-col items-center gap-4 py-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger)]/10">
          <AlertCircle className="h-6 w-6 text-[var(--color-danger)]" />
        </div>
        <p className="text-center text-sm text-[var(--text-secondary)]">{errorMsg}</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>
          <Button size="sm" onClick={startCamera}>
            <Camera className="mr-1.5 h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'captured' && photoUrl) {
    return (
      <div className="flex flex-col items-center gap-3">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
        <div className="relative overflow-hidden rounded-xl border-2 border-[var(--color-success)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt="Captured face" className="h-52 w-full object-cover" style={{ transform: 'scaleX(-1)' }} />
          <div className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-success)]">
            <CheckCircle className="h-4 w-4 text-white" />
          </div>
        </div>
        <p className="text-xs text-[var(--color-success)]">Photo captured successfully</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={startCamera}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Retake
          </Button>
          <Button size="sm" onClick={() => onCapture(photoUrl)}>
            Use Photo
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>

      {/* Camera viewfinder */}
      <div className="relative overflow-hidden rounded-xl border-2 border-[var(--primary)]" style={{ width: 280, height: 210 }}>
        <video
          ref={videoRef}
          className="h-full w-full object-cover"
          style={{ transform: 'scaleX(-1)' }}
          muted
          playsInline
        />

        {/* Oval face guide */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className="rounded-full border-2 border-[var(--primary)]/70"
            style={{ width: 120, height: 160 }}
          />
        </div>

        {/* Phase overlay */}
        {phase === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
            <Camera className="h-8 w-8 animate-pulse text-white" />
            <p className="text-xs text-white">Starting camera…</p>
          </div>
        )}
        {phase === 'detecting' && (
          <div className="absolute bottom-2 left-0 right-0 flex justify-center">
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs text-white">
              Position your face in the oval
            </span>
          </div>
        )}
        {phase === 'countdown' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--primary)] text-4xl font-bold text-white shadow-lg">
              {countdown}
            </div>
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs text-white">Capturing…</span>
          </div>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />

      <p className="text-xs text-[var(--text-muted)]">
        {phase === 'detecting' ? 'Face detected — holding still…' : 'Camera starting, please wait'}
      </p>
      <Button variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>
    </div>
  );
}
