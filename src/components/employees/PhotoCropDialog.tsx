/**
 * Frame-the-photo dialog — after a file is picked, the user drags to
 * position and slides to zoom inside a circular preview frame, then
 * confirms. The visible circle region is drawn to a 512×512 canvas and
 * handed back as a blob for upload.
 *
 * Self-contained (no cropper dependency): pointer events for drag, a range
 * input for zoom, canvas for the crop.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { OverlayModal } from '@/components/ui/OverlayModal';

const VIEWPORT = 280; // px — the square preview window
const OUTPUT = 512; // px — the saved square image
const MAX_ZOOM = 3;

interface Props {
  file: File;
  onConfirm: (blob: Blob) => void;
  onCancel: () => void;
}

export default function PhotoCropDialog({ file, onConfirm, onCancel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);

  // Load the picked file into an <img>.
  useEffect(() => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      imgRef.current = img;
      setReady(true);
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Redraw the preview whenever inputs move.
  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const base = VIEWPORT / Math.min(img.naturalWidth, img.naturalHeight);
    const scale = base * zoom;
    ctx.clearRect(0, 0, VIEWPORT, VIEWPORT);
    ctx.save();
    ctx.translate(VIEWPORT / 2 + offset.x, VIEWPORT / 2 + offset.y);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
  }, [zoom, offset, ready]);

  const clampOffset = useCallback(
    (ox: number, oy: number) => {
      const img = imgRef.current;
      if (!img) return { x: ox, y: oy };
      const base = VIEWPORT / Math.min(img.naturalWidth, img.naturalHeight);
      const maxX = Math.max(0, (img.naturalWidth * base * zoom - VIEWPORT) / 2);
      const maxY = Math.max(0, (img.naturalHeight * base * zoom - VIEWPORT) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, ox)), y: Math.min(maxY, Math.max(-maxY, oy)) };
    },
    [zoom]
  );

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    setOffset(clampOffset(drag.current.ox + dx, drag.current.oy + dy));
  };
  const onPointerUp = () => { drag.current = null; };

  const crop = () => {
    const img = imgRef.current;
    if (!img) return;
    const out = document.createElement('canvas');
    out.width = out.height = OUTPUT;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    const base = VIEWPORT / Math.min(img.naturalWidth, img.naturalHeight);
    const scale = base * zoom * (OUTPUT / VIEWPORT);
    ctx.translate(OUTPUT / 2 + offset.x * (OUTPUT / VIEWPORT), OUTPUT / 2 + offset.y * (OUTPUT / VIEWPORT));
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    out.toBlob((blob) => {
      if (blob) onConfirm(blob);
    }, 'image/jpeg', 0.92);
  };

  return (
    <OverlayModal open onClose={onCancel} title="Frame your photo" size="md">
      <div className="space-y-4 pb-4">
        {/* Draggable preview — the circle ring shows exactly what will be saved. */}
        <div className="flex justify-center">
          <div
            className="relative touch-none overflow-hidden rounded-full border-2"
            style={{ width: VIEWPORT, height: VIEWPORT, borderColor: 'var(--primary)', cursor: 'grab' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <canvas ref={canvasRef} width={VIEWPORT} height={VIEWPORT} className="block h-full w-full" />
          </div>
        </div>
        <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          Drag to reposition · use the slider to zoom
        </p>

        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(e) => {
            const z = Number(e.target.value);
            setZoom(z);
            setOffset((o) => clampOffset(o.x, o.y));
          }}
          aria-label="Zoom"
          className="w-full accent-[var(--primary)]"
        />

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border px-4 py-2 text-sm"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={crop}
            disabled={!ready}
            className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            Set Photo
          </button>
        </div>
      </div>
    </OverlayModal>
  );
}
