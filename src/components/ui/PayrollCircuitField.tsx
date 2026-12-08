'use client';

/**
 * PayrollCircuitField — login-page backdrop (2026-12-08).
 *
 * Our own Canvas 2D take on a "circuit flash" look: a dot-matrix field whose
 * regions slowly reshape, cells that twinkle, signals that run along the rows,
 * tracked points with bracket boxes, and rays carrying data into a central
 * HRMS CORE target.
 *
 * Edge points carry short module tags (EMPLOYEES 248, PAYROLL ₹42,500 …) and
 * "SUKI HRMS" lights up in the cells, clear of the sign-in card. The module
 * widgets themselves live on the card (HrmsModuleDeck).
 *
 * Every figure here is a fixed SAMPLE value. /login is public, so this
 * component never fetches or shows real company data.
 *
 * The target follows the pointer (listened for on window, so the wrapper can
 * stay pointer-events-none); a click on empty background sends a burst of
 * signals. prefers-reduced-motion draws one still frame.
 */

import { useEffect, useRef } from 'react';
import { MODULES, hash2, hexToRgb, inr, mix, mulberry32, noise2, rgba, type Rgb } from './hrmsModuleWidgets';

const fbm = (x: number, y: number, seed: number) =>
  noise2(x, y, seed) * 0.65 + noise2(x * 2.1 + 17.3, y * 2.1 + 9.1, seed + 1) * 0.35;

// ── Module tags on the edge points (sample figures only) ───────────────
type Fmt = 'inr' | 'pct' | 'hrs' | 'days' | 'num' | 'dec';
interface LabelDef {
  key: string;
  base: number;
  jitter: number;
  step: number;
  fmt: Fmt;
}

const LABELS: LabelDef[] = [
  { key: 'EMPLOYEES', base: 248, jitter: 2, step: 1, fmt: 'num' },
  { key: 'ATTENDANCE', base: 96, jitter: 2, step: 1, fmt: 'pct' },
  { key: 'PAYROLL', base: 42500, jitter: 1200, step: 50, fmt: 'inr' },
  { key: 'LEARNING', base: 72, jitter: 3, step: 1, fmt: 'pct' },
  { key: 'APPROVALS', base: 9, jitter: 2, step: 1, fmt: 'num' },
  { key: 'OT', base: 12.5, jitter: 2, step: 0.5, fmt: 'hrs' },
  { key: 'RECRUIT', base: 48, jitter: 3, step: 1, fmt: 'num' },
  { key: 'LEAVE', base: 3, jitter: 1, step: 1, fmt: 'days' },
  { key: 'RATING', base: 4.2, jitter: 0.2, step: 0.1, fmt: 'dec' },
  { key: 'PF', base: 1800, jitter: 0, step: 1, fmt: 'inr' },
  { key: 'VISITORS', base: 6, jitter: 2, step: 1, fmt: 'num' },
  { key: 'ASSETS', base: 312, jitter: 2, step: 1, fmt: 'num' },
];

function formatLabel(d: LabelDef, v: number) {
  switch (d.fmt) {
    case 'inr':
      return `${d.key} ${inr(v)}`;
    case 'pct':
      return `${d.key} ${Math.round(v)}%`;
    case 'hrs':
      return `${d.key} ${v.toFixed(1)} h`;
    case 'days':
      return `${d.key} ${Number.isInteger(v) ? v : v.toFixed(1)} d`;
    case 'num':
      return `${d.key} ${Math.round(v)}`;
    case 'dec':
      return `${d.key} ${v.toFixed(1)}`;
  }
}

/** 5×7 dot-matrix glyphs for the "SUKI HRMS" flash. */
const GLYPHS: Record<string, string[]> = {
  S: ['.###.', '#...#', '#....', '.###.', '....#', '#...#', '.###.'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
};

interface WordLayout {
  cells: { c: number; r: number }[];
  cols: number;
  rows: number;
}

/** Lays lines of text out in grid cells: 6 columns per letter, 4 per space, 2 rows between lines. */
function layoutWord(lines: string[]): WordLayout {
  const cells: { c: number; r: number }[] = [];
  let cols = 0;
  lines.forEach((line, li) => {
    let x = 0;
    for (const ch of line) {
      const g = GLYPHS[ch];
      if (g) {
        g.forEach((row, r) => {
          for (let c = 0; c < row.length; c++) if (row[c] === '#') cells.push({ c: x + c, r: li * 9 + r });
        });
        x += 6;
      } else {
        x += 4;
      }
    }
    cols = Math.max(cols, x - 1);
  });
  return { cells, cols, rows: lines.length * 9 - 2 };
}

const WORD_STACKED = layoutWord(['SUKI', 'HRMS']);
const WORD_LINE = layoutWord(['SUKI HRMS']);

interface Point {
  x: number;
  y: number;
  phase: number;
  /** Index into LABELS, or -1 for an unlabelled point. */
  label: number;
  /** Which side its label sits on. */
  side: 1 | -1;
  cluster: 0 | 1 | 2;
}

interface Signal {
  r: number;
  c: number;
  dir: 1 | -1;
  born: number;
  len: number;
  speed: number;
  life: number;
}

interface Twinkle {
  idx: number;
  born: number;
  life: number;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PayrollCircuitFieldProps {
  /** [signal, accent] — cell colour and highlight colour. */
  colors?: [string, string];
  /** Optional solid fill; leave unset to show the parent's background. */
  backgroundColor?: string;
  /** Overall animation speed. */
  speed?: number;
  /** Target follows the pointer; clicks on empty background send a burst. */
  interactive?: boolean;
  /** Horizontal cell spacing in CSS px. */
  cellSize?: number;
  seed?: number;
  /** Boot sequence on first render: a scan ring reveals the field, then the points lock on one by one. */
  intro?: boolean;
  /** Element the word and module widgets must not sit under (e.g. the sign-in card). */
  avoidSelector?: string;
  /** Texture only: the dot matrix, twinkles and row signals — no tracked points, tags, rays, target, status or lit word. */
  ambient?: boolean;
  className?: string;
}

export default function PayrollCircuitField({
  colors = ['#3b82f6', '#22d3ee'],
  backgroundColor,
  speed = 1,
  interactive = true,
  cellSize = 9,
  seed = 7,
  intro = true,
  avoidSelector = '[data-circuit-avoid]',
  ambient = false,
  className,
}: PayrollCircuitFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [signalHex, accentHex] = colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const SIGNAL = hexToRgb(signalHex);
    const ACCENT = hexToRgb(accentHex);
    const INK = mix(SIGNAL, [255, 255, 255], 0.72);
    const HOT = mix(ACCENT, [255, 255, 255], 0.45);
    const PANEL: Rgb = [2, 8, 28];
    const FONT = '500 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const introOn = intro && !reduceMotion;
    const INTRO = 1.7; // seconds for the scan ring to cross the screen
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const easeOut = (k: number) => 1 - (1 - k) ** 3;
    // HUD (rays, sectors, target, status) fades in after the scan.
    const hudAlpha = () => (introOn ? clamp01((t - 1.2) / 0.6) : 1);
    // Each point locks on in turn.
    const pointAlpha = (i: number) => (introOn ? clamp01((t - (0.8 + i * 0.07)) / 0.35) : 1);

    const cw = cellSize;
    const ch = cellSize * 1.33;

    let W = 0;
    let H = 0;
    let cols = 0;
    let rows = 0;
    let level = new Float32Array(0);
    let variance = new Float32Array(0);
    let points: Point[] = [];
    const values = LABELS.map((d) => d.base);

    let t = 0;
    let raf = 0;
    let last = 0;
    let lastTick = 0;
    let nextFocus = 1.5;
    let focus = { idx: -1, start: -10 };
    let signalSpawn = 0;
    const signals: Signal[] = [];
    const twinkles: Twinkle[] = [];
    const target = { x: 0, y: 0, ready: false };
    const origin = { x: 0, y: 0 };
    // "SUKI HRMS" spelled in lit cells, clear of the card; lights up once and stays.
    let word: { lay: WordLayout; c0: number; r0: number; start: number } | null = null;
    const wordAt = introOn ? 1.1 : -10;
    const pointer = { x: 0, y: 0, at: -1e9 };
    const rand = mulberry32(seed * 7919 + 13);

    // ── Layout ────────────────────────────────────────────────────────
    /**
     * The avoided element's box in canvas coordinates, from its layout
     * offsets — unlike getBoundingClientRect this ignores the card's
     * entrance transform, so the layout is right from the first frame.
     */
    function avoidRect(): Rect | null {
      const el = avoidSelector ? document.querySelector<HTMLElement>(avoidSelector) : null;
      if (!el || !el.offsetWidth) return null;
      let x = 0;
      let y = 0;
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft;
        y += n.offsetTop;
      }
      const cr = canvas!.getBoundingClientRect();
      const ox = cr.left + window.scrollX;
      const oy = cr.top + window.scrollY;
      return { x0: x - ox, y0: y - oy, x1: x - ox + el.offsetWidth, y1: y - oy + el.offsetHeight };
    }

    function layout() {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, Math.round(rect.width));
      H = Math.max(1, Math.round(rect.height));
      canvas!.width = Math.round(W * dpr);
      canvas!.height = Math.round(H * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.ceil(W / cw);
      rows = Math.ceil(H / ch);
      level = new Float32Array(cols * rows);
      variance = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = hash2(c, r, seed + 99);
          variance[r * cols + c] = h > 0.93 ? 1.7 : h < 0.25 ? 0.6 : 1;
        }
      }

      const av = avoidRect() ?? { x0: W / 2, y0: H / 2, x1: W / 2, y1: H / 2 };
      word = placeWord(av, word?.start ?? wordAt);

      const lr = mulberry32(seed * 31 + 5);
      {
        // A left cluster (low), a right cluster (high) and a few strays;
        // labelled points hug the edges with short module tags.
        const n = Math.max(12, Math.min(24, Math.round(18 * Math.sqrt((W * H) / (1280 * 720)))));
        const labelled = Math.min(LABELS.length, Math.ceil(n * 0.6));
        const pts: Point[] = [];
        const perSide = [0, 0];
        const labelsPerSide = [Math.ceil(labelled / 2), Math.floor(labelled / 2)];
        for (let i = 0; i < n; i++) {
          const cluster: 0 | 1 | 2 = i % 5 === 4 ? 2 : ((i % 2) as 0 | 1);
          const label = i < labelled ? i : -1;
          let x: number;
          let y: number;
          if (cluster === 2) {
            x = W * (0.04 + lr() * 0.92);
            y = H * (lr() < 0.5 ? 0.04 + lr() * 0.06 : 0.9 + lr() * 0.06);
          } else {
            const left = cluster === 0;
            const k = perSide[cluster]++;
            const yTop = left ? 0.38 : 0.1;
            const ySpan = 0.52;
            if (label >= 0) {
              const slotsN = Math.max(1, labelsPerSide[cluster]);
              const slot = Math.min(k, slotsN - 1);
              y = H * (yTop + ((slot + 0.5) / slotsN) * ySpan) + (lr() - 0.5) * 10;
              const edge = 22 + lr() * Math.min(28, W * 0.03);
              x = left ? edge : W - edge;
            } else {
              y = H * (yTop + lr() * ySpan);
              const edge = W * (0.02 + lr() * 0.12);
              x = left ? edge : W - edge;
            }
          }
          pts.push({ x, y, phase: lr() * Math.PI * 2, label, side: x < W / 2 ? 1 : -1, cluster });
        }
        points = pts;
      }

      if (!target.ready) {
        target.x = W * 0.5;
        target.y = H * 0.46;
        target.ready = true;
        origin.x = target.x;
        origin.y = target.y;
      }
    }

    /**
     * Fixed spot for SUKI HRMS, clear of the card, first that fits: one line
     * centred below it, one line above it, then stacked at the top of the left
     * or right strip.
     */
    function placeWord(av: Rect, start: number) {
      const top = 44; // clear of the status tag
      const m = cw * 2;
      const fits = (lay: WordLayout, x: number, y: number) =>
        x >= m && y >= top && x + lay.cols * cw <= W - m && y + lay.rows * ch <= H - m;
      const L = WORD_LINE;
      const S = WORD_STACKED;
      const midX = (lay: WordLayout) => (W - lay.cols * cw) / 2;
      const spots = [
        { lay: L, x: midX(L), y: av.y1 + (H - av.y1 - L.rows * ch) / 2 },
        { lay: L, x: midX(L), y: top + (av.y0 - top - L.rows * ch) / 2 },
        { lay: S, x: (av.x0 - S.cols * cw) / 2, y: 64 },
        { lay: S, x: av.x1 + (W - av.x1 - S.cols * cw) / 2, y: 64 },
      ];
      const s = spots.find((p) => fits(p.lay, p.x, p.y));
      return s ? { lay: s.lay, c0: Math.round(s.x / cw), r0: Math.round(s.y / ch), start } : null;
    }

    const pointPos = (p: Point) => ({
      x: p.x + Math.sin(t * 0.35 + p.phase) * 5,
      y: p.y + Math.cos(t * 0.28 + p.phase * 1.3) * 4,
    });

    // ── Field ─────────────────────────────────────────────────────────
    function computeField() {
      const coverage = 0.62;
      const th = 0.75 - coverage * 0.5;
      const sx = cw / 170;
      const sy = ch / 170;
      const driftY = t * 0.035;
      const driftX = t * 0.018;
      for (let r = 0; r < rows; r++) {
        const ny = r * sy - driftY;
        for (let c = 0; c < cols; c++) {
          const f = fbm(c * sx + driftX, ny, seed);
          level[r * cols + c] = f > th ? (f - th) / (1 - th) : 0;
        }
      }
    }

    function drawCells() {
      const BUCKETS = 6;
      const paths: Path2D[] = Array.from({ length: BUCKETS }, () => new Path2D());
      const w = cw * 0.56;
      const h = ch * 0.56;
      const ox = (cw - w) / 2;
      const oy = (ch - h) / 2;
      // Intro: only cells inside the growing scan ring are drawn; the ring's
      // leading edge burns bright.
      const scanning = introOn && t < INTRO;
      const R = scanning ? easeOut(t / INTRO) * Math.hypot(W, H) : Infinity;
      const front = new Path2D();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const l = level[i];
          if (l <= 0) continue;
          if (scanning) {
            const d = Math.hypot(c * cw - origin.x, r * ch - origin.y);
            if (d > R) continue;
            if (R - d < 36) {
              front.rect(c * cw + ox, r * ch + oy, w, h);
              continue;
            }
          }
          const a = Math.min(0.62, (0.07 + l * 0.75) * variance[i]);
          const b = Math.min(BUCKETS - 1, Math.floor(a * 10));
          paths[b].rect(c * cw + ox, r * ch + oy, w, h);
        }
      }
      for (let b = 0; b < BUCKETS; b++) {
        ctx!.fillStyle = rgba(SIGNAL, b * 0.1 + 0.06);
        ctx!.fill(paths[b]);
      }
      if (scanning) {
        ctx!.fillStyle = rgba(HOT, 0.85);
        ctx!.fill(front);
      }
    }

    function drawGrid() {
      const step = cw * 8;
      const stepY = ch * 6;
      ctx!.beginPath();
      for (let x = step; x < W; x += step) {
        ctx!.moveTo(Math.round(x) + 0.5, 0);
        ctx!.lineTo(Math.round(x) + 0.5, H);
      }
      for (let y = stepY; y < H; y += stepY) {
        ctx!.moveTo(0, Math.round(y) + 0.5);
        ctx!.lineTo(W, Math.round(y) + 0.5);
      }
      ctx!.strokeStyle = rgba(INK, 0.035);
      ctx!.lineWidth = 1;
      ctx!.stroke();
    }

    const bar = (c: number, r: number) => {
      const w = cw * 0.3;
      ctx!.fillRect(c * cw + (cw - w) / 2, r * ch + ch * 0.07, w, ch * 0.86);
    };

    function drawFlashes() {
      ctx!.save();
      ctx!.shadowBlur = 7;
      ctx!.shadowColor = rgba(ACCENT, 0.9);

      // Twinkles: short single-cell flashes.
      for (let k = twinkles.length - 1; k >= 0; k--) {
        const tw = twinkles[k];
        const age = (t - tw.born) / tw.life;
        if (age >= 1) {
          twinkles.splice(k, 1);
          continue;
        }
        ctx!.fillStyle = rgba(HOT, (1 - age) * 0.85);
        bar(tw.idx % cols, Math.floor(tw.idx / cols));
      }

      // Signals: runs along a row with a fading tail.
      for (let k = signals.length - 1; k >= 0; k--) {
        const s = signals[k];
        const age = t - s.born;
        if (age >= s.life) {
          signals.splice(k, 1);
          continue;
        }
        const fade = Math.min(1, (s.life - age) / 0.4);
        const head = Math.round(s.c + s.dir * age * s.speed);
        for (let j = 0; j < s.len; j++) {
          const c = head - s.dir * j;
          if (c < 0 || c >= cols) continue;
          const a = (1 - j / s.len) * fade;
          ctx!.fillStyle = j === 0 ? rgba(HOT, a) : rgba(SIGNAL, Math.min(1, a * 1.2));
          bar(c, s.r);
        }
      }
      ctx!.restore();
    }

    function spawn(dt: number) {
      if (introOn && t < INTRO * 0.8) return;
      const total = cols * rows;
      // Twinkles on lit cells.
      let want = total * 0.00022 * (dt * 30);
      while (want > 0) {
        if (want < 1 && rand() > want) break;
        want -= 1;
        const idx = Math.floor(rand() * total);
        if (level[idx] > 0.12) twinkles.push({ idx, born: t, life: 0.28 + rand() * 0.3 });
      }
      // Row signals.
      signalSpawn += dt * 2.2 * Math.sqrt(total / 8000);
      while (signalSpawn >= 1) {
        signalSpawn -= 1;
        const idx = Math.floor(rand() * total);
        if (level[idx] <= 0.08) continue;
        addSignal(idx % cols, Math.floor(idx / cols), rand() < 0.5 ? 1 : -1, 18 + rand() * 14);
      }
    }

    function addSignal(c: number, r: number, dir: 1 | -1, spd: number) {
      const len = 4 + Math.floor(rand() * 7);
      const travel = len * 2.5 + rand() * 12;
      signals.push({ c, r, dir, born: t, len, speed: spd, life: travel / spd });
    }

    function burst(px: number, py: number) {
      const c = Math.floor(px / cw);
      const r = Math.floor(py / ch);
      for (let dr = -3; dr <= 3; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        addSignal(c, rr, 1, 24 + rand() * 10);
        addSignal(c, rr, -1, 24 + rand() * 10);
      }
      let best = -1;
      let bestD = Infinity;
      points.forEach((p, i) => {
        const q = pointPos(p);
        const d = (q.x - px) ** 2 + (q.y - py) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best >= 0) focus = { idx: best, start: t };
    }

    // ── SUKI HRMS flash ───────────────────────────────────────────────
    function drawWord() {
      if (!word) return;
      const age = t - word.start;
      if (age <= 0) return;
      const w = cw * 0.66;
      const h = ch * 0.66;
      ctx!.save();
      ctx!.shadowBlur = 9;
      ctx!.shadowColor = rgba(ACCENT, 0.95);
      for (const cell of word.lay.cells) {
        // Sweeps in left to right, then stays lit.
        const a = clamp01((age - cell.c * 0.03) / 0.12);
        if (a <= 0) continue;
        const flick = 0.85 + 0.15 * Math.sin(t * 9 + cell.c * 1.7 + cell.r);
        ctx!.fillStyle = rgba(HOT, a * flick);
        const c = word.c0 + cell.c;
        const r = word.r0 + cell.r;
        ctx!.fillRect(c * cw + (cw - w) / 2, r * ch + (ch - h) / 2, w, h);
      }
      ctx!.restore();
    }

    // ── HUD ───────────────────────────────────────────────────────────
    function tag(text: string, x: number, y: number, align: 'left' | 'right', strong = false) {
      ctx!.font = FONT;
      const w = ctx!.measureText(text).width + 10;
      const h = 16;
      const left = align === 'left' ? x : x - w;
      ctx!.fillStyle = rgba(PANEL, 0.72);
      ctx!.fillRect(left, y - h / 2, w, h);
      ctx!.strokeStyle = rgba(strong ? ACCENT : INK, strong ? 0.7 : 0.28);
      ctx!.lineWidth = 1;
      ctx!.strokeRect(Math.round(left) + 0.5, Math.round(y - h / 2) + 0.5, Math.round(w), h);
      ctx!.fillStyle = rgba(strong ? HOT : INK, 0.92);
      ctx!.textBaseline = 'middle';
      ctx!.textAlign = 'left';
      ctx!.fillText(text, left + 5, y + 0.5);
      return w;
    }

    function brackets(x: number, y: number, hb: number, color: string) {
      rectBrackets(x - hb, y - hb, x + hb, y + hb, Math.max(4, hb * 0.55), color);
    }

    function rectBrackets(x0: number, y0: number, x1: number, y1: number, l: number, color: string) {
      ctx!.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const cx = Math.round(sx < 0 ? x0 : x1) + 0.5;
        const cy = Math.round(sy < 0 ? y0 : y1) + 0.5;
        ctx!.moveTo(cx, cy - sy * l);
        ctx!.lineTo(cx, cy);
        ctx!.lineTo(cx - sx * l, cy);
      }
      ctx!.strokeStyle = color;
      ctx!.lineWidth = 1;
      ctx!.stroke();
    }

    const rayAnchors = (pos: { x: number; y: number }[]) => pos.map((q, i) => ({ x: q.x, y: q.y, phase: points[i].phase }));

    function drawRays(anchors: { x: number; y: number; phase: number }[]) {
      ctx!.beginPath();
      for (const q of anchors) {
        ctx!.moveTo(q.x, q.y);
        ctx!.lineTo(target.x, target.y);
      }
      ctx!.strokeStyle = rgba(INK, 0.075);
      ctx!.lineWidth = 1;
      ctx!.stroke();
      // Data flowing into the core.
      ctx!.fillStyle = rgba(ACCENT, 0.75);
      for (const q of anchors) {
        const k = (t * 0.22 + q.phase / (Math.PI * 2)) % 1;
        ctx!.fillRect(q.x + (target.x - q.x) * k - 1, q.y + (target.y - q.y) * k - 1, 2, 2);
      }
    }

    function drawSectors(pos: { x: number; y: number }[]) {
      const names = ['SECTOR · PEOPLE & TIME', 'SECTOR · PAY & GROWTH'];
      for (const cl of [0, 1] as const) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        points.forEach((p, i) => {
          if (p.cluster !== cl) return;
          x0 = Math.min(x0, pos[i].x);
          y0 = Math.min(y0, pos[i].y);
          x1 = Math.max(x1, pos[i].x);
          y1 = Math.max(y1, pos[i].y);
        });
        if (!Number.isFinite(x0)) continue;
        const pad = cellSize * 3;
        x0 = Math.max(6, x0 - pad);
        y0 = Math.max(30, y0 - pad);
        x1 = Math.min(W - 6, x1 + pad);
        y1 = Math.min(H - 6, y1 + pad);
        ctx!.save();
        ctx!.setLineDash([3, 4]);
        ctx!.strokeStyle = rgba(INK, 0.22);
        ctx!.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
        ctx!.restore();
        if (cl === 0) tag(names[cl], x0, y0 - 11, 'left');
        else tag(names[cl], x1, y0 - 11, 'right');
      }
    }

    function drawPoints(pos: { x: number; y: number }[]) {
      const base = cellSize * 1.45;
      const fp = focus.idx >= 0 ? (t - focus.start) / 1.8 : 1;
      const fs = fp >= 0 && fp < 1 ? Math.sin(Math.PI * fp) : 0;

      points.forEach((p, i) => {
        const { x, y } = pos[i];
        const pa = pointAlpha(i);
        if (pa <= 0) return;
        ctx!.globalAlpha = pa;
        const focused = i === focus.idx && fs > 0;
        // Locking on: the box closes in from 3x as it appears.
        const hb = base * (focused ? 1 + fs : 1) * (1 + (1 - easeOut(pa)) * 2);

        if (focused) {
          // Light the cells inside the box in the accent colour.
          ctx!.fillStyle = rgba(ACCENT, 0.2 + 0.55 * fs);
          const c0 = Math.max(0, Math.floor((x - hb) / cw));
          const c1 = Math.min(cols - 1, Math.floor((x + hb) / cw));
          const r0 = Math.max(0, Math.floor((y - hb) / ch));
          const r1 = Math.min(rows - 1, Math.floor((y + hb) / ch));
          for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) bar(c, r);
        }

        brackets(x, y, hb, rgba(focused ? HOT : INK, focused ? 0.95 : 0.7));
        ctx!.fillStyle = rgba(ACCENT, 0.95);
        ctx!.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);

        if (p.label >= 0) {
          // Edge points hang their tag just below the box, pinned to the
          // screen edge, so it stays clear of the sign-in card.
          const d = LABELS[p.label];
          const text = formatLabel(d, values[p.label]);
          const lx = p.side === 1 ? Math.max(8, x - base) : Math.min(W - 8, x + base);
          const ly = y + base + 13;
          ctx!.beginPath();
          ctx!.moveTo(Math.round(x) + 0.5, y + hb);
          ctx!.lineTo(Math.round(x) + 0.5, ly - 8);
          ctx!.strokeStyle = rgba(INK, 0.35);
          ctx!.stroke();
          tag(text, lx, ly, p.side === 1 ? 'left' : 'right', focused);
        }
        ctx!.globalAlpha = 1;
      });
    }

    function drawTarget() {
      const label = 'HRMS CORE';
      ctx!.font = FONT;
      const w = ctx!.measureText(label).width + 16;
      const h = 20;
      const x = Math.round(target.x - w / 2);
      const y = Math.round(target.y - h / 2);
      // Crosshair arms.
      ctx!.beginPath();
      ctx!.moveTo(x - 12, target.y);
      ctx!.lineTo(x, target.y);
      ctx!.moveTo(x + w, target.y);
      ctx!.lineTo(x + w + 12, target.y);
      ctx!.moveTo(target.x, y - 10);
      ctx!.lineTo(target.x, y);
      ctx!.moveTo(target.x, y + h);
      ctx!.lineTo(target.x, y + h + 10);
      ctx!.strokeStyle = rgba(HOT, 0.75);
      ctx!.lineWidth = 1;
      ctx!.stroke();
      ctx!.fillStyle = rgba(PANEL, 0.82);
      ctx!.fillRect(x, y, w, h);
      ctx!.strokeStyle = rgba(HOT, 0.9);
      ctx!.strokeRect(x + 0.5, y + 0.5, w, h);
      ctx!.fillStyle = rgba(HOT, 1);
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      ctx!.fillText(label, target.x, target.y + 0.5);
      // Pulsing outer brackets.
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      brackets(target.x, target.y, w / 2 + 8 + pulse * 4, rgba(ACCENT, 0.35 + pulse * 0.3));
    }

    function drawStatus() {
      const text = `SUKI HRMS · ${MODULES.length} MODULES · ONE PLATFORM`;
      tag(text, 26, 20, 'left', true);
      const on = reduceMotion || Math.floor(t * 1.6) % 2 === 0;
      ctx!.fillStyle = rgba(ACCENT, on ? 1 : 0.25);
      ctx!.fillRect(14, 17, 6, 6);
    }

    // ── Frame ─────────────────────────────────────────────────────────
    function update(dt: number, now: number) {
      t += dt;
      if (!reduceMotion) spawn(dt);

      // Tags tick so the figures look live.
      if (t - lastTick > 1.3) {
        lastTick = t;
        for (let k = 0; k < 2; k++) {
          const i = Math.floor(rand() * LABELS.length);
          const d = LABELS[i];
          const raw = d.base + (rand() * 2 - 1) * d.jitter;
          values[i] = Math.max(0, Math.round(raw / d.step) * d.step);
        }
      }

      // Random focus.
      if (t > nextFocus && points.length) {
        focus = { idx: Math.floor(rand() * points.length), start: t };
        nextFocus = t + 2.4 + rand() * 1.6;
      }

      // Target: follow the pointer while it moves, otherwise glide.
      const active = interactive && now - pointer.at < 2500;
      const gx = active ? pointer.x : W * (0.5 + 0.36 * Math.sin(t * 0.09));
      const gy = active ? pointer.y : H * (0.5 + 0.3 * Math.sin(t * 0.13 + 1));
      const k = 1 - Math.exp(-dt * (active ? 6 : 1.5));
      target.x += (gx - target.x) * k;
      target.y += (gy - target.y) * k;
    }

    function draw() {
      if (backgroundColor) {
        ctx!.fillStyle = backgroundColor;
        ctx!.fillRect(0, 0, W, H);
      } else {
        ctx!.clearRect(0, 0, W, H);
      }
      computeField();
      drawGrid();
      drawCells();
      drawFlashes();
      if (ambient) return;
      drawWord();
      const pos = points.map(pointPos);
      const hud = hudAlpha();
      if (hud > 0) {
        ctx!.globalAlpha = hud;
        drawRays(rayAnchors(pos));
        drawSectors(pos);
        ctx!.globalAlpha = 1;
      }
      drawPoints(pos);
      if (hud > 0) {
        ctx!.globalAlpha = hud;
        drawTarget();
        drawStatus();
        ctx!.globalAlpha = 1;
      }
    }

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (now - last < 32) return; // ~30 fps is plenty for a backdrop
      const dt = Math.min(0.1, (now - last) / 1000) * speed;
      last = now;
      update(dt, now);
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

    function still() {
      // One representative frame for reduced motion.
      t = 6;
      update(0, -1e9);
      target.x = W * 0.5;
      target.y = H * 0.46;
      draw();
    }

    layout();
    if (reduceMotion) still();
    else start();

    const ro = new ResizeObserver(() => {
      layout();
      if (reduceMotion) still();
      else draw();
    });
    ro.observe(canvas);
    // The card can change size without the canvas resizing (fonts, breakpoints).
    const card = avoidSelector ? document.querySelector(avoidSelector) : null;
    if (card) ro.observe(card);

    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);

    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      pointer.x = p.x;
      pointer.y = p.y;
      pointer.at = performance.now();
    };
    const onLeave = (e: PointerEvent) => {
      if (!e.relatedTarget) pointer.at = -1e9;
    };
    const onDown = (e: PointerEvent) => {
      // Only clicks on empty background — never on the card, form or links.
      const el = e.target as Element | null;
      if (el?.closest('section, form, a, button, input, label, select, textarea, [role="dialog"]')) return;
      const p = local(e);
      burst(p.x, p.y);
    };
    if (interactive && !reduceMotion) {
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerout', onLeave, { passive: true });
      window.addEventListener('pointerdown', onDown, { passive: true });
    }

    return () => {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerout', onLeave);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [signalHex, accentHex, backgroundColor, speed, interactive, cellSize, seed, intro, avoidSelector, ambient]);

  return <canvas ref={canvasRef} aria-hidden className={className} style={{ display: 'block', width: '100%', height: '100%' }} />;
}
