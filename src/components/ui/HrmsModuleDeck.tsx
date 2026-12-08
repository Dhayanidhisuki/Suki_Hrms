'use client';

/**
 * HrmsModuleDeck — the "units at work" strip on the login card (2026-12-08).
 *
 * Fills its box with as many HRMS module widgets as fit (one row or two,
 * one column per ~170px), and rotates through all 14 modules one widget at a
 * time; a click on a widget brings in the next module. Sample figures only
 * (see hrmsModuleWidgets.ts). prefers-reduced-motion draws one still frame.
 */

import { useEffect, useRef } from 'react';
import { MODULES, WIDGET_H, createWidgetPainter } from './hrmsModuleWidgets';

export interface HrmsModuleDeckProps {
  /** [signal, accent] — widget colours. */
  colors?: [string, string];
  /** Delay (s) before the first widgets lock in, e.g. to follow the card's entrance. */
  delay?: number;
  seed?: number;
  className?: string;
}

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  mod: number;
  since: number;
}

export default function HrmsModuleDeck({ colors = ['#3b82f6', '#22d3ee'], delay = 0.9, seed = 7, className }: HrmsModuleDeckProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [signalHex, accentHex] = colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const painter = createWidgetPainter(ctx, signalHex, accentHex, seed);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const GAP = 12;
    const PAD = 5; // room for the lock-on brackets
    const MIN_W = 168;

    let W = 0;
    let H = 0;
    let slots: Slot[] = [];
    let t = 0;
    let raf = 0;
    let last = 0;
    let nextSwap = delay + 3.5;
    let swapTurn = 0;
    let nextMod = 0;

    function takeNextMod(used: Set<number>) {
      for (let k = 0; k < MODULES.length; k++) {
        const m = (nextMod + k) % MODULES.length;
        if (!used.has(m)) {
          nextMod = (m + 1) % MODULES.length;
          return m;
        }
      }
      return 0;
    }

    function swapSlot(k: number) {
      const used = new Set(slots.map((s) => s.mod));
      slots[k].mod = takeNextMod(used);
      slots[k].since = t;
    }

    function layout() {
      // Layout size, not getBoundingClientRect: the card scales in on load,
      // and a transform must not change how many units fit.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, canvas!.clientWidth);
      H = Math.max(1, canvas!.clientHeight);
      canvas!.width = Math.round(W * dpr);
      canvas!.height = Math.round(H * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      const iw = W - PAD * 2;
      const ih = H - PAD * 2;
      const cols = Math.max(1, Math.floor((iw + GAP) / (MIN_W + GAP)));
      const rows = Math.max(1, Math.floor((ih + GAP) / (WIDGET_H + GAP)));
      const w = (iw - (cols - 1) * GAP) / cols;
      const keep = slots.map((s) => s.mod);
      const used = new Set<number>();
      const next: Slot[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const k = r * cols + c;
          const prev = keep[k];
          const reuse = prev !== undefined && !used.has(prev);
          const mod = reuse ? prev : takeNextMod(used);
          used.add(mod);
          next.push({
            x: PAD + c * (w + GAP),
            y: PAD + r * (WIDGET_H + GAP),
            w,
            h: WIDGET_H,
            mod,
            since: reuse ? -10 : reduceMotion ? -10 : delay + k * 0.15,
          });
        }
      }
      slots = next;
    }

    function draw() {
      ctx!.clearRect(0, 0, W, H);
      for (const s of slots) painter.draw(s.mod, s.x, s.y, s.w, s.h, t, s.since);
    }

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (now - last < 32) return; // ~30 fps
      t += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (slots.length && t > nextSwap) {
        swapSlot(swapTurn % slots.length);
        swapTurn += slots.length > 2 ? 3 : 1;
        nextSwap = t + 2.8;
      }
      draw();
    }

    function start() {
      if (raf || reduceMotion) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    }

    layout();
    if (reduceMotion) {
      t = 6;
      draw();
    } else start();

    const ro = new ResizeObserver(() => {
      layout();
      draw();
    });
    ro.observe(canvas);

    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);

    const onDown = (e: PointerEvent) => {
      if (reduceMotion) return;
      const r = canvas.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const py = ((e.clientY - r.top) / r.height) * H;
      const hit = slots.findIndex((s) => px >= s.x && px <= s.x + s.w && py >= s.y && py <= s.y + s.h);
      if (hit >= 0) swapSlot(hit);
    };
    canvas.addEventListener('pointerdown', onDown);

    return () => {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointerdown', onDown);
    };
  }, [signalHex, accentHex, delay, seed]);

  return <canvas ref={canvasRef} aria-hidden className={className} style={{ display: 'block', width: '100%', height: '100%' }} />;
}
