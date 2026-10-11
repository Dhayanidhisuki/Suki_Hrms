'use client';

/**
 * Camera QR scanner for the Security Desk — streams the gate webcam and
 * decodes QR codes in-browser with jsQR (no external service, no uploads).
 * On decode it returns the raw token to onDetect; the parent feeds it into
 * the same verify flow a scanner gun or paste would use.
 */

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export default function QrCameraScanner({ onDetect, onClose }: { onDetect: (token: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scan = () => {
          if (stopped) return;
          if (video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx?.drawImage(video, 0, 0);
            const frame = ctx?.getImageData(0, 0, canvas.width, canvas.height);
            if (frame) {
              const code = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
              if (code?.data) {
                stopped = true;
                onDetect(code.data);
                return;
              }
            }
          }
          raf = requestAnimationFrame(scan);
        };
        raf = requestAnimationFrame(scan);
      } catch {
        setError('Camera unavailable — allow camera access, or paste the token / use a scanner gun.');
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // onDetect is memoized by the parent's intent (fire-and-forget per mount)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mt-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
          Point the camera at the visitor&rsquo;s QR code
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border px-3 py-1 text-xs font-medium"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
        >
          Cancel
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>
      ) : (
        <div className="relative mt-2 overflow-hidden rounded-lg" style={{ backgroundColor: '#000' }}>
          <video ref={videoRef} muted playsInline className="mx-auto block max-h-64 w-full object-contain" />
          <div
            className="pointer-events-none absolute inset-0 m-auto h-40 w-40 rounded-lg"
            style={{ border: '3px solid var(--primary)', boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)' }}
          />
        </div>
      )}
      <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        Works on the emailed QR image or a printed copy. Detection auto-verifies the pass.
      </p>
    </div>
  );
}
