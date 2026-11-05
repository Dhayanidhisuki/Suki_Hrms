'use client';

/**
 * "Export" for a dashboard page: the visible dashboard as a PNG or a PDF
 * (A4 landscape, split across pages when long). Rendered with html2canvas +
 * jsPDF, both already used elsewhere in the app.
 *
 * html2canvas cannot parse modern colour functions (color-mix(), color(),
 * oklch()) that the theme uses, so on the cloned document every element's
 * computed colours are rewritten to plain rgb first, and gradients / shadows
 * built from them are dropped. The live page is never touched.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Download, Eye, FileImage, FileText } from 'lucide-react';
import { FilePreviewModal, useToast } from '@/components/ui';

const MODERN = /color-mix|color\(|oklch|oklab|lab\(|lch\(/;

/**
 * Any CSS colour → plain rgba(). The canvas's own fillStyle getter can hand
 * back color(srgb …) for these, so one pixel is painted and read back.
 */
function rgbConverter() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cache = new Map<string, string>();
  return (c: string) => {
    if (!ctx || !c || !MODERN.test(c)) return c;
    let hit = cache.get(c);
    if (hit === undefined) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      hit = `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
      cache.set(c, hit);
    }
    return hit;
  };
}

const COLOR_PROPS = [
  'color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'outline-color', 'text-decoration-color', 'caret-color', 'column-rule-color', 'fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color',
  '-webkit-text-fill-color', '-webkit-text-stroke-color', 'accent-color',
] as const;

/**
 * Pairs each cloned element with its original through a `data-xid` index
 * (the clone drops the export-skipped controls, so walking both trees in
 * step would drift) and copies plain-rgb colours onto it.
 */
function flattenColours(originals: HTMLElement[], clone: HTMLElement) {
  const toRgb = rgbConverter();
  const view = clone.ownerDocument.defaultView ?? window;
  const dst = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))];
  for (const el of dst) {
    // Paired by index when possible; anything html2canvas created itself
    // (its pseudo-element stand-ins carry copied inline colours) is read
    // from its own computed style in the clone.
    const xid = el.getAttribute('data-xid');
    const src = xid !== null ? originals[Number(xid)] : undefined;
    const cs = src ? getComputedStyle(src) : view.getComputedStyle(el);
    const st = el.style;
    if (!st) continue;
    for (const prop of COLOR_PROPS) {
      const v = cs.getPropertyValue(prop);
      if (v) st.setProperty(prop, toRgb(v));
    }
    if (MODERN.test(cs.backgroundImage)) st.setProperty('background-image', 'none');
    if (MODERN.test(cs.boxShadow)) st.setProperty('box-shadow', 'none');
    if (MODERN.test(cs.textShadow)) st.setProperty('text-shadow', 'none');
  }
}

async function capture(node: HTMLElement) {
  const html2canvas = (await import('html2canvas')).default;
  const bg = getComputedStyle(document.body).backgroundColor || '#ffffff';
  const originals = [node, ...Array.from(node.querySelectorAll<HTMLElement>('*'))];
  originals.forEach((el, i) => el.setAttribute('data-xid', String(i)));
  try {
    return await render(html2canvas, node, bg, originals);
  } finally {
    originals.forEach((el) => el.removeAttribute('data-xid'));
  }
}

function render(html2canvas: typeof import('html2canvas').default, node: HTMLElement, bg: string, originals: HTMLElement[]) {
  return html2canvas(node, {
    scale: 2,
    useCORS: true,
    backgroundColor: rgbConverter()(bg),
    // Skip the − / + / view-data buttons and anything marked for screen only.
    ignoreElements: (el) => el.hasAttribute('data-export-skip'),
    onclone: (doc, cloned) => {
      flattenColours(originals, cloned);
      // Pseudo-elements can't take inline styles; their decorative colours
      // are neutralised instead so html2canvas never meets color-mix() there.
      const style = doc.createElement('style');
      style.textContent =
        '*::before,*::after{color:inherit!important;background-color:transparent!important;background-image:none!important;' +
        'border-color:transparent!important;box-shadow:none!important;text-shadow:none!important;outline-color:transparent!important}';
      doc.head.appendChild(style);
    },
  });
}

/** The capture as an A4-landscape PDF, split across pages when long. Export and Preview share it. */
async function buildPdf(canvas: HTMLCanvasElement) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const w = pw - margin * 2;
  const pageSlicePx = Math.floor(((ph - margin * 2) / w) * canvas.width);
  // Slice the tall capture into page-height strips.
  for (let y = 0, page = 0; y < canvas.height; y += pageSlicePx, page++) {
    const h = Math.min(pageSlicePx, canvas.height - y);
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = h;
    part.getContext('2d')?.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (page > 0) pdf.addPage();
    pdf.addImage(part.toDataURL('image/png'), 'PNG', margin, margin, w, (h / canvas.width) * w);
  }
  return pdf;
}

export function DashboardExport({ targetRef, fileName }: { targetRef: RefObject<HTMLElement | null>; fileName: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const stamp = new Date().toISOString().slice(0, 10);
  const run = async (kind: 'png' | 'pdf') => {
    const node = targetRef.current;
    if (!node) return;
    setOpen(false);
    setBusy(true);
    try {
      const canvas = await capture(node);
      if (kind === 'png') {
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `${fileName}-${stamp}.png`;
        a.click();
      } else {
        (await buildPdf(canvas)).save(`${fileName}-${stamp}.pdf`);
      }
      toast.success(`Dashboard exported as ${kind.toUpperCase()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export the dashboard');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={boxRef} className="relative" data-export-skip>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition hover:bg-[var(--bg-hover)] disabled:cursor-wait disabled:opacity-60"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
      >
        <Download size={14} aria-hidden="true" />
        {busy ? 'Exporting…' : 'Export'}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1 w-44 overflow-hidden rounded-xl border shadow-lg"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setPreviewOpen(true); }} className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-primary)' }}>
            <Eye size={14} aria-hidden="true" /> Preview
          </button>
          <button role="menuitem" type="button" onClick={() => run('png')} className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-primary)' }}>
            <FileImage size={14} aria-hidden="true" /> Download as image
          </button>
          <button role="menuitem" type="button" onClick={() => run('pdf')} className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-primary)' }}>
            <FileText size={14} aria-hidden="true" /> Download as PDF
          </button>
        </div>
      )}
      {previewOpen && (
        <FilePreviewModal
          open
          onClose={() => setPreviewOpen(false)}
          title="Dashboard"
          fileName={`${fileName}-${stamp}.pdf`}
          source={async () => {
            const node = targetRef.current;
            if (!node) throw new Error('Nothing to preview');
            return (await buildPdf(await capture(node))).output('blob');
          }}
        />
      )}
    </div>
  );
}
