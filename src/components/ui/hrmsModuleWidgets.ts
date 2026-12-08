/**
 * Shared canvas helpers for the login page's circuit look, plus the HRMS
 * module "units": one small dot-matrix widget per module (Employees,
 * Attendance, ESS punch, Shifts, Leave, Payroll, Statutory, Approvals,
 * Recruitment, Learning, Performance, Reports, Visitor, Assets).
 *
 * Every figure is a fixed SAMPLE value — these render on the public /login
 * page, before sign-in, and never fetch or show real company data.
 */

export type Rgb = [number, number, number];

export const hexToRgb = (hex: string): Rgb => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * k),
  Math.round(a[1] + (b[1] - a[1]) * k),
  Math.round(a[2] + (b[2] - a[2]) * k),
];
export const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const easeOut = (k: number) => 1 - (1 - k) ** 3;

/** Integer hash → [0, 1). */
export function hash2(x: number, y: number, seed: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1]. */
export function noise2(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export const mono = (px: number, w = 500) => `${w} ${px}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

// ── Module units ────────────────────────────────────────────────────────
type WidgetKind =
  | 'donut'
  | 'grid'
  | 'clock'
  | 'timeline'
  | 'kv'
  | 'bars'
  | 'list'
  | 'funnel'
  | 'progress'
  | 'stars'
  | 'spark'
  | 'pass';

export interface ModuleDef {
  unit: string;
  metric: string;
  kind: WidgetKind;
  items?: [string, number][];
  rows?: string[];
  /** kv values are rupees. */
  inr?: boolean;
}

export const MODULES: ModuleDef[] = [
  { unit: 'EMPLOYEES', metric: '248 ACTIVE', kind: 'donut', items: [['PRODUCTION', 42], ['SALES', 22], ['ADMIN', 18], ['OTHERS', 18]] },
  { unit: 'PAYROLL', metric: 'NET ₹42.6L', kind: 'bars', items: [['PRD', 42500], ['HR', 38000], ['FIN', 61200], ['QA', 33750], ['STR', 28900], ['MNT', 36400]] },
  { unit: 'ATTENDANCE', metric: '96% PRESENT', kind: 'grid' },
  { unit: 'LEARNING', metric: 'SKILL L3 → L4', kind: 'progress', items: [['SAFETY OJT', 72], ['CNC OPERATION', 45]] },
  { unit: 'APPROVALS', metric: 'PENDING', kind: 'list', rows: ['LEAVE REQUEST', 'OT CLAIM', 'SALARY REVISION'] },
  { unit: 'RECRUITMENT', metric: '3 OFFERS', kind: 'funnel', items: [['APPLIED', 48], ['SCREENED', 21], ['INTERVIEW', 9], ['OFFER', 3]] },
  { unit: 'ESS · PUNCH', metric: 'GEO-FENCED', kind: 'clock' },
  { unit: 'PERFORMANCE', metric: 'APPRAISAL', kind: 'stars', items: [['GOALS MET', 80]] },
  { unit: 'SHIFTS', metric: 'A · B · C', kind: 'timeline' },
  { unit: 'STATUTORY', metric: 'MONTHLY', kind: 'kv', inr: true, items: [['PF', 1800], ['ESI', 150], ['PT', 200]] },
  { unit: 'LEAVE', metric: 'BALANCE', kind: 'kv', items: [['CL', 4], ['SL', 6], ['EL', 12]] },
  { unit: 'REPORTS', metric: '91 READY', kind: 'spark' },
  { unit: 'VISITOR', metric: '6 ON SITE', kind: 'pass' },
  { unit: 'ASSETS', metric: '312 UNITS', kind: 'kv', items: [['ISSUED', 268], ['STOCK', 41], ['REPAIR', 3]] },
];

/** Height a widget is drawn at, in CSS px. */
export const WIDGET_H = 74;

/**
 * A painter bound to one canvas context and palette. `draw` paints module
 * `mod` in the box (x, y, w, h); `since` is when it locked in (drives the
 * bracket lock-on, the scan-line reveal and values growing in).
 */
export function createWidgetPainter(ctx: CanvasRenderingContext2D, signalHex: string, accentHex: string, seed: number) {
  const SIGNAL = hexToRgb(signalHex);
  const ACCENT = hexToRgb(accentHex);
  const INK = mix(SIGNAL, [255, 255, 255], 0.72);
  const HOT = mix(ACCENT, [255, 255, 255], 0.45);
  const PANEL: Rgb = [2, 8, 28];
  const RED: Rgb = [248, 113, 113];
  const AMBER: Rgb = [251, 191, 36];
  let t = 0;

  function txt(s: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = 'left', weight = 500) {
    ctx.font = mono(px, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  function rectBrackets(x0: number, y0: number, x1: number, y1: number, l: number, color: string) {
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const cx = Math.round(sx < 0 ? x0 : x1) + 0.5;
      const cy = Math.round(sy < 0 ? y0 : y1) + 0.5;
      ctx.moveTo(cx, cy - sy * l);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx - sx * l, cy);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function track(x: number, y: number, w: number, k: number, color: Rgb) {
    ctx.fillStyle = rgba(INK, 0.1);
    ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = rgba(color, 0.85);
    ctx.fillRect(x, y, w * k, 5);
    // A glint running along the filled part.
    const g = ((t * 0.6) % 1) * w * k;
    ctx.fillStyle = rgba(HOT, 0.9);
    ctx.fillRect(x + g, y, 3, 5);
  }

  function starPath(cx: number, cy: number, R: number) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 === 0 ? R : R * 0.45;
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawBody(m: ModuleDef, bx: number, by: number, bw: number, bh: number, grow: number) {
    const items = m.items ?? [];
    switch (m.kind) {
      case 'donut': {
        const cx = bx + 21;
        const cy = by + bh / 2;
        const total = items.reduce((s, [, v]) => s + v, 0);
        const shades: [Rgb, number][] = [[ACCENT, 0.95], [SIGNAL, 0.9], [INK, 0.55], [mix(SIGNAL, PANEL, 0.45), 0.9]];
        let a0 = -Math.PI / 2 + t * 0.15;
        items.forEach(([name, v], i) => {
          const [c, al] = shades[i % shades.length];
          const a1 = a0 + (v / total) * Math.PI * 2 * grow;
          ctx.beginPath();
          ctx.arc(cx, cy, 15, a0 + 0.05, Math.max(a0 + 0.05, a1 - 0.05));
          ctx.strokeStyle = rgba(c, al);
          ctx.lineWidth = 6;
          ctx.stroke();
          ctx.lineWidth = 1;
          a0 = a1;
          const ly = by + 5 + i * 11;
          ctx.fillStyle = rgba(c, al);
          ctx.fillRect(bx + 48, ly - 3, 6, 6);
          txt(name, bx + 58, ly, 8, rgba(INK, 0.85));
          txt(`${v}%`, bx + bw, ly, 8, rgba(HOT, 0.95), 'right', 700);
        });
        break;
      }
      case 'grid': {
        // A month of attendance: P present, L leave, A absent, WO week off.
        const s = 9;
        const today = 19;
        let P = 0;
        let L = 0;
        let A = 0;
        let O = 0;
        for (let i = 0; i < 28; i++) {
          const c = i % 7;
          const r = Math.floor(i / 7);
          const x = bx + c * (s + 2);
          const y = by + r * (s + 2) + 1;
          if (i / 28 > grow) break;
          if (i > today) {
            ctx.strokeStyle = rgba(INK, 0.15);
            ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
            continue;
          }
          const h = hash2(i, 3, seed);
          const st = c === 6 ? 'O' : h < 0.05 ? 'A' : h < 0.12 ? 'L' : 'P';
          if (st === 'P') P++;
          else if (st === 'L') L++;
          else if (st === 'A') A++;
          else O++;
          const col: [Rgb, number] =
            st === 'P' ? [SIGNAL, 0.6] : st === 'L' ? [ACCENT, 0.95] : st === 'A' ? [RED, 0.85] : [INK, 0.14];
          ctx.fillStyle = rgba(col[0], col[1]);
          ctx.fillRect(x, y, s, s);
          if (i === today) {
            const on = Math.floor(t * 2) % 2 === 0;
            ctx.strokeStyle = rgba(HOT, on ? 1 : 0.3);
            ctx.strokeRect(x - 1.5, y - 1.5, s + 3, s + 3);
          }
        }
        const lx = bx + 7 * (s + 2) + 10;
        const legend: [string, number, Rgb, number][] = [
          ['PRESENT', P, SIGNAL, 0.6],
          ['LEAVE', L, ACCENT, 0.95],
          ['ABSENT', A, RED, 0.85],
          ['WEEK OFF', O, INK, 0.3],
        ];
        legend.forEach(([name, n, c, al], i) => {
          const ly = by + 5 + i * 11;
          ctx.fillStyle = rgba(c, al);
          ctx.fillRect(lx, ly - 3, 6, 6);
          txt(name, lx + 10, ly, 8, rgba(INK, 0.85));
          txt(String(n), bx + bw, ly, 8, rgba(HOT, 0.95), 'right', 700);
        });
        break;
      }
      case 'clock': {
        const d = new Date();
        const p2 = (n: number) => String(n).padStart(2, '0');
        txt(`${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`, bx, by + 12, 16, rgba(HOT, 1), 'left', 700);
        txt('IN 09:02 · ON SITE', bx, by + 32, 8, rgba(INK, 0.85));
        const gx = bx + bw - 20;
        const gy = by + bh / 2;
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(gx, gy, 17, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(INK, 0.45);
        ctx.stroke();
        ctx.restore();
        const k = (t * 0.8) % 1;
        ctx.beginPath();
        ctx.arc(gx, gy, 3 + k * 14, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(ACCENT, 1 - k);
        ctx.stroke();
        ctx.fillStyle = rgba(HOT, 1);
        ctx.fillRect(gx - 5, gy + 1, 4, 4);
        break;
      }
      case 'timeline': {
        const y = by + 16;
        const hx = (h: number) => bx + (h / 24) * bw;
        ctx.fillStyle = rgba(INK, 0.08);
        ctx.fillRect(bx, y, bw, 9);
        const blocks: [number, number, string, Rgb, number][] = [
          [6, 14, 'A', SIGNAL, 0.75],
          [14, 22, 'B', ACCENT, 0.7],
          [22, 24, 'C', INK, 0.4],
          [0, 6, '', INK, 0.4],
        ];
        for (const [a, b, name, c, al] of blocks) {
          ctx.fillStyle = rgba(c, al * grow);
          ctx.fillRect(hx(a) + 1, y, hx(b) - hx(a) - 2, 9);
          if (name) txt(name, (hx(a) + hx(b)) / 2, y - 7, 8, rgba(INK, 0.85), 'center', 700);
        }
        [0, 6, 12, 18, 24].forEach((h) =>
          txt(String(h).padStart(2, '0'), hx(h), y + 19, 7, rgba(INK, 0.6), h === 0 ? 'left' : h === 24 ? 'right' : 'center'),
        );
        const now = hx((9 + t * 0.5) % 24);
        ctx.fillStyle = rgba(HOT, 1);
        ctx.fillRect(Math.round(now), y - 3, 1.5, 15);
        break;
      }
      case 'kv': {
        const colW = bw / items.length;
        items.forEach(([k, v], i) => {
          const cx = bx + colW * i + colW / 2;
          const val = m.inr ? inr(v) : String(Math.round(v * grow));
          txt(val, cx, by + 15, 14, rgba(HOT, 1), 'center', 700);
          txt(k, cx, by + 33, 8, rgba(INK, 0.75), 'center');
          if (i > 0) {
            ctx.fillStyle = rgba(INK, 0.12);
            ctx.fillRect(Math.round(bx + colW * i), by + 4, 1, bh - 8);
          }
        });
        break;
      }
      case 'bars': {
        const n = items.length;
        const gap = 5;
        const bwid = (bw - gap * (n - 1)) / n;
        const max = Math.max(...items.map(([, v]) => v));
        const hl = Math.floor(t / 1.4) % n;
        items.forEach(([k, v], i) => {
          const wob = 0.92 + 0.08 * Math.sin(t * 1.3 + i * 1.7);
          const h = (v / max) * 20 * grow * wob;
          const x = bx + i * (bwid + gap);
          ctx.fillStyle = i === hl ? rgba(HOT, 0.95) : rgba(SIGNAL, 0.6);
          ctx.fillRect(x, by + 31 - h, bwid, h);
          txt(k, x + bwid / 2, by + 39, 7, rgba(INK, i === hl ? 0.95 : 0.6), 'center');
        });
        txt(`${items[hl][0]} ${inr(items[hl][1])}`, bx + bw, by + 3, 8, rgba(HOT, 0.95), 'right', 700);
        break;
      }
      case 'list': {
        const rowsL = m.rows ?? [];
        const done = 1 + (Math.floor(t / 2.2) % rowsL.length);
        rowsL.forEach((r, i) => {
          const y = by + 7 + i * 14;
          const ok = i < done;
          if (ok) {
            ctx.beginPath();
            ctx.moveTo(bx, y);
            ctx.lineTo(bx + 3, y + 3);
            ctx.lineTo(bx + 8, y - 3);
            ctx.strokeStyle = rgba(ACCENT, 1);
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.lineWidth = 1;
          } else {
            const on = Math.floor(t * 2.4 + i) % 2 === 0;
            ctx.fillStyle = rgba(AMBER, on ? 1 : 0.35);
            ctx.fillRect(bx + 1, y - 3, 6, 6);
          }
          txt(r, bx + 14, y, 8, rgba(INK, 0.9));
          txt(ok ? 'APPROVED' : 'PENDING', bx + bw, y, 7, ok ? rgba(ACCENT, 0.95) : rgba(AMBER, 0.95), 'right', 700);
        });
        break;
      }
      case 'funnel': {
        const max = items[0]?.[1] ?? 1;
        items.forEach(([k, v], i) => {
          const y = by + 5 + i * 11;
          txt(k, bx, y, 8, rgba(INK, 0.8));
          const x0 = bx + 58;
          const wmax = bw - 58 - 22;
          ctx.fillStyle = rgba(mix(SIGNAL, ACCENT, i / Math.max(1, items.length - 1)), 0.85);
          ctx.fillRect(x0, y - 3, Math.max(2, (v / max) * wmax * grow), 6);
          txt(String(v), bx + bw, y, 8, rgba(HOT, 1), 'right', 700);
        });
        break;
      }
      case 'progress': {
        items.forEach(([k, v], i) => {
          const y = by + 4 + i * 21;
          txt(k, bx, y, 8, rgba(INK, 0.85));
          txt(`${Math.round(v * grow)}%`, bx + bw, y, 8, rgba(HOT, 1), 'right', 700);
          track(bx, y + 7, bw, (v / 100) * grow, i === 0 ? ACCENT : SIGNAL);
        });
        break;
      }
      case 'stars': {
        const rating = 4.2;
        for (let k = 0; k < 5; k++) {
          const cx = bx + 7 + k * 17;
          const cy = by + 9;
          starPath(cx, cy, 7);
          ctx.strokeStyle = rgba(INK, 0.4);
          ctx.stroke();
          const f = clamp01(rating * grow - k);
          if (f > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(cx - 8, cy - 8, 16 * f, 16);
            ctx.clip();
            starPath(cx, cy, 7);
            ctx.fillStyle = rgba(HOT, 1);
            ctx.fill();
            ctx.restore();
          }
        }
        txt(`${(rating * grow).toFixed(1)} / 5`, bx + bw, by + 9, 10, rgba(HOT, 1), 'right', 700);
        const [gk, gv] = items[0] ?? ['GOALS', 0];
        txt(gk, bx, by + 27, 8, rgba(INK, 0.85));
        txt(`${Math.round((gv / 10) * grow)} / 10`, bx + bw, by + 27, 8, rgba(HOT, 1), 'right', 700);
        track(bx, by + 34, bw, (gv / 100) * grow, ACCENT);
        break;
      }
      case 'spark': {
        const names = ['HEADCOUNT', 'OT HOURS', 'ATTRITION', 'PF REGISTER', 'SALARY COST'];
        const ni = Math.floor(t / 2.6) % names.length;
        txt(names[ni], bx, by + 3, 8, rgba(INK, 0.85));
        txt('MONTHLY', bx + bw, by + 3, 7, rgba(INK, 0.55), 'right');
        const n = 24;
        const shown = Math.max(2, Math.round(grow * (n - 1)) + 1);
        const pts: [number, number][] = [];
        for (let i = 0; i < shown; i++) {
          const v = 0.5 + 0.28 * Math.sin(i * 0.55 + t * 0.9 + ni) + 0.18 * (noise2(i * 0.4, ni * 3.1 + t * 0.15, seed) - 0.5) * 2;
          pts.push([bx + (i / (n - 1)) * bw, by + bh - 3 - clamp01(v) * (bh - 16)]);
        }
        ctx.beginPath();
        ctx.moveTo(pts[0][0], by + bh - 2);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.lineTo(pts[pts.length - 1][0], by + bh - 2);
        ctx.closePath();
        ctx.fillStyle = rgba(SIGNAL, 0.16);
        ctx.fill();
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.strokeStyle = rgba(ACCENT, 0.95);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.lineWidth = 1;
        const [lx, ly] = pts[pts.length - 1];
        ctx.fillStyle = rgba(HOT, 1);
        ctx.fillRect(lx - 1.5, ly - 1.5, 3, 3);
        break;
      }
      case 'pass': {
        // A visitor pass with a dot-matrix QR block.
        const q = 5;
        const id = 1040 + (Math.floor(t / 3.5) % 9);
        const finder = (r: number, c: number) => (r < 2 && c < 2) || (r < 2 && c > 4) || (r > 4 && c < 2);
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 7; c++) {
            const on = finder(r, c) || hash2(c + id, r, seed) > 0.5;
            if (!on) continue;
            ctx.fillStyle = rgba(finder(r, c) ? HOT : INK, finder(r, c) ? 0.95 : 0.75);
            ctx.fillRect(bx + c * q, by + 4 + r * q, q - 1, q - 1);
          }
        }
        txt(`V-${id}`, bx + 46, by + 9, 12, rgba(HOT, 1), 'left', 700);
        txt('HOST · HR DESK', bx + 46, by + 24, 8, rgba(INK, 0.85));
        ctx.strokeStyle = rgba(ACCENT, 0.8);
        ctx.strokeRect(Math.round(bx + 46) + 0.5, Math.round(by + 32) + 0.5, 52, 11);
        txt('IN 10:15', bx + 72, by + 38, 7, rgba(ACCENT, 1), 'center', 700);
        break;
      }
    }
  }

  function draw(mod: number, x: number, y: number, w: number, h: number, now: number, since: number) {
    t = now;
    const age = t - since;
    if (age < 0) return;
    const reveal = easeOut(clamp01(age / 0.45));
    const grow = easeOut(clamp01(age / 1.1));
    const m = MODULES[mod];
    const base = ctx.globalAlpha;
    ctx.globalAlpha = base * clamp01(age / 0.2);

    // Panel and locking brackets (close in from wider as it appears).
    ctx.fillStyle = rgba(PANEL, 0.8);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = rgba(INK, 0.16);
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    const spread = (1 - reveal) * 12;
    rectBrackets(x - 3 - spread, y - 3 - spread, x + w + 3 + spread, y + h + 3 + spread, 7, rgba(HOT, 0.6 + 0.4 * (1 - reveal)));

    // Header: unit name and its headline figure.
    const on = Math.floor(t * 1.6 + mod) % 2 === 0;
    ctx.fillStyle = rgba(ACCENT, on ? 1 : 0.35);
    ctx.fillRect(x + 9, y + 8, 4, 4);
    txt(m.unit, x + 17, y + 10.5, 9, rgba(HOT, 1), 'left', 700);
    const metric = m.kind === 'list' ? `${10 - (1 + (Math.floor(t / 2.2) % (m.rows?.length ?? 1)))} PENDING` : m.metric;
    txt(metric, x + w - 9, y + 10.5, 8, rgba(INK, 0.8), 'right');
    ctx.fillStyle = rgba(INK, 0.1);
    ctx.fillRect(x + 9, y + 19, w - 18, 1);

    // Body, revealed top to bottom behind a scan line.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h * reveal);
    ctx.clip();
    drawBody(m, x + 9, y + 25, w - 18, h - 31, grow);
    ctx.restore();
    if (reveal < 1) {
      ctx.fillStyle = rgba(HOT, 0.9);
      ctx.fillRect(x, y + h * reveal - 1, w, 2);
    }
    ctx.globalAlpha = base;
  }

  return { draw };
}
