/**
 * The reporting-structure image (PNG), drawn straight onto a canvas.
 *
 * Drawing it — rather than taking a picture of the on-screen chart — keeps the
 * text sharp, prints in black on white whatever the app theme is, and shows
 * names in full where the screen cuts them off. Geometry: orgChartLayout.ts.
 * Runs in the browser.
 */

import { CARD_H, CARD_W, layoutOrgChart, type OrgLayoutNode } from './orgChartLayout';
import { getReportBrand } from './reportBrandingClient';

export interface OrgImageNode extends OrgLayoutNode {
  name: string;
  empId: string;
  designation: string | null;
  department: string | null;
  directReports: OrgImageNode[];
}

const PAD = 48;
const HEADER_H = 108;
/** Sharpness wanted, and the canvas sizes every current browser can save. */
const SCALE = 2.5;
const MAX_SIDE = 16000;
const MAX_PIXELS = 100_000_000;

const INK = '#0F172A';
const MUTED = '#475569';
const LINE = '#64748B';
const BORDER = '#94A3B8';

/** Department → chip colour; the same list the on-screen chart uses. */
const CHIPS = [
  { bg: '#E0F2FE', fg: '#0369A1' },
  { bg: '#D1FAE5', fg: '#047857' },
  { bg: '#FEF3C7', fg: '#B45309' },
  { bg: '#EDE9FE', fg: '#6D28D9' },
  { bg: '#FCE7F3', fg: '#BE185D' },
  { bg: '#FEE2E2', fg: '#B91C1C' },
  { bg: '#E0E7FF', fg: '#4338CA' },
];

function chip(label: string) {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return CHIPS[h % CHIPS.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.charAt(0) ?? ''}${parts.length > 1 ? parts[parts.length - 1].charAt(0) : ''}`.toUpperCase();
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Up to two lines, broken at spaces; only a name too long for both is shortened. */
function twoLines(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  if (ctx.measureText(text).width <= max) return [text];
  const words = text.split(/\s+/);
  let first = '';
  while (words.length > 1 && ctx.measureText(first ? `${first} ${words[0]}` : words[0]).width <= max) {
    first = first ? `${first} ${words.shift()}` : words.shift()!;
  }
  if (!first) return [ellipsize(ctx, text, max)];
  return [first, ellipsize(ctx, words.join(' '), max)];
}

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

export interface OrgImageOptions {
  /** Ids whose reports stay hidden; leave out for the whole structure. */
  collapsed?: ReadonlySet<number>;
}

export async function orgChartPng(roots: OrgImageNode[], opts: OrgImageOptions = {}): Promise<Blob> {
  const layout = layoutOrgChart<OrgImageNode>(roots, opts.collapsed);
  if (layout.cards.length === 0) throw new Error('No employees to draw');
  const brand = await getReportBrand();
  const logo = brand?.logo ? await loadImage(`data:image/${brand.logo.extension};base64,${brand.logo.base64}`) : null;
  await document.fonts?.ready;
  const family = getComputedStyle(document.body).fontFamily || 'Arial, sans-serif';

  const title = 'Reporting Structure';
  const subtitle = `${layout.cards.length} employee${layout.cards.length === 1 ? '' : 's'} · ${layout.levels} level${layout.levels === 1 ? '' : 's'} · ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;

  // Room for the header text on a small chart.
  const width = Math.max(layout.width, 760) + PAD * 2;
  const height = layout.height + HEADER_H + PAD * 2;
  const scale = Math.min(SCALE, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the image');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'alphabetic';

  // Header: logo, company, title, counts.
  let textX = PAD;
  if (logo) {
    const h = 64;
    const w = Math.min(200, (logo.naturalWidth / logo.naturalHeight) * h);
    const drawH = (logo.naturalHeight / logo.naturalWidth) * w;
    ctx.drawImage(logo, PAD, PAD - 12 + (h - drawH) / 2, w, drawH);
    textX += w + 24;
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `700 26px ${family}`;
  ctx.fillText(ellipsize(ctx, brand?.name || title, width - textX - PAD), textX, PAD + 12);
  ctx.fillStyle = MUTED;
  ctx.font = `500 16px ${family}`;
  ctx.fillText(ellipsize(ctx, brand?.name ? `${title}  ·  ${subtitle}` : subtitle, width - textX - PAD), textX, PAD + 40);
  ctx.fillStyle = brand?.accentColor && /^#[0-9a-f]{6}$/i.test(brand.accentColor) ? brand.accentColor : '#1E3A8A';
  ctx.fillRect(PAD, PAD + 66, width - PAD * 2, 3);

  ctx.translate(PAD + Math.max(0, (width - PAD * 2 - layout.width) / 2), PAD + HEADER_H);

  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const line of layout.lines) {
    ctx.beginPath();
    line.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }

  for (const { node, x, y, teamSize } of layout.cards) {
    const manager = teamSize > 0;
    ctx.beginPath();
    ctx.roundRect(x, y, CARD_W, CARD_H, 12);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = manager ? '#1E3A8A' : BORDER;
    ctx.lineWidth = manager ? 2 : 1.25;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + 34, y + 34, 20, 0, Math.PI * 2);
    ctx.fillStyle = manager ? '#1E3A8A' : '#E2E8F0';
    ctx.fill();
    ctx.fillStyle = manager ? '#FFFFFF' : INK;
    ctx.font = `600 14px ${family}`;
    ctx.textAlign = 'center';
    ctx.fillText(initials(node.name), x + 34, y + 39);

    ctx.textAlign = 'left';
    const tx = x + 64;
    const tw = CARD_W - 64 - 12;
    ctx.fillStyle = INK;
    ctx.font = `600 15px ${family}`;
    const name = twoLines(ctx, node.name, tw);
    name.forEach((t, i) => ctx.fillText(t, tx, y + 26 + i * 18));
    ctx.fillStyle = MUTED;
    ctx.font = `500 12.5px ${family}`;
    const about = [node.empId !== '-' ? node.empId : '', node.designation ?? ''].filter(Boolean).join(' · ');
    ctx.fillText(ellipsize(ctx, about, tw), tx, y + 26 + name.length * 18 - 1);

    const baseY = y + CARD_H - 30;
    let right = x + CARD_W - 12;
    if (manager) {
      ctx.font = `600 12px ${family}`;
      const label = `${node.directReports.length} direct · ${teamSize} total`;
      const w = ctx.measureText(label).width + 16;
      right -= w;
      ctx.beginPath();
      ctx.roundRect(right, baseY, w, 20, 6);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.fillText(label, right + 8, baseY + 14);
      right -= 8;
    }
    if (node.department) {
      const c = chip(node.department);
      ctx.font = `600 11.5px ${family}`;
      const label = ellipsize(ctx, node.department, right - x - 12 - 16);
      const w = ctx.measureText(label).width + 16;
      ctx.beginPath();
      ctx.roundRect(x + 12, baseY, w, 20, 6);
      ctx.fillStyle = c.bg;
      ctx.fill();
      ctx.fillStyle = c.fg;
      ctx.fillText(label, x + 20, baseY + 14);
    }
  }

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be created'))), 'image/png'),
  );
}
