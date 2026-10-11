'use client';

/**
 * Live camera capture for the security desk — getUserMedia preview, one-click
 * snapshot to a File for the pass's /photo upload. Falls back cleanly when the
 * device has no camera or permission is denied (caller keeps its file input).
 */

import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw } from 'lucide-react';

export default function LiveCameraCapture({
  onCapture,
}: {
  onCapture: (file: File | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLive(false);
  };

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setLive(true);
    } catch {
      setError('Camera not available — use the file picker instead');
      setLive(false);
    }
  };

  const snap = () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `gate-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
      onCapture(file);
      setPreview(URL.createObjectURL(blob));
      stop();
    }, 'image/jpeg', 0.85);
  };

  const retake = () => {
    setPreview(null);
    onCapture(null);
    void start();
  };

  // Auto-start the camera on mount; setState happens inside the async
  // getUserMedia callback, not synchronously in the effect body.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await start();
    })();
    return () => { cancelled = true; stop(); };
    // start/stop read only refs and stable setters — mount-only is correct.
  }, []);

  return (
    <div className="space-y-2">
      <div
        className="relative flex h-40 w-56 items-center justify-center overflow-hidden rounded-lg border"
        style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-app)' }}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Captured" className="h-full w-full object-cover" />
        ) : live ? (
          <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            <CameraOff className="h-5 w-5" />
            {error ?? 'Starting camera…'}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {preview ? (
          <button
            type="button"
            onClick={retake}
            className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retake
          </button>
        ) : live ? (
          <button
            type="button"
            onClick={snap}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            <Camera className="h-3.5 w-3.5" /> Capture photo
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void start()}
            className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            <Camera className="h-3.5 w-3.5" /> Retry camera
          </button>
        )}
      </div>
    </div>
  );
}
