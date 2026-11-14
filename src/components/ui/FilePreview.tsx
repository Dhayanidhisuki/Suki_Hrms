/**
 * Preview any downloadable file in place — the one Preview button that sits
 * next to every Download button in the app (documents, letters, payslips,
 * passes, payroll files, report exports).
 *
 * The file is fetched once as a blob, so it works for any endpoint whatever
 * its Content-Disposition, and the Download button in the preview saves that
 * same blob instead of asking the server again. What is shown depends on the
 * file itself (Content-Type, else the file-name extension):
 *   PDF → its pages drawn with pdf.js · image → the image · CSV / Excel → a table
 *   (first 500 rows per sheet) · Word (.docx) → its text and layout ·
 *   plain text / bank files → monospaced text · anything else → a note and Download.
 *
 * `source` is a URL, or a function returning a Blob for files the page builds
 * in the browser (jsPDF exports).
 */

'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { saveBlob } from '@/lib/downloadUrl';
import { Download, Eye, FileWarning } from 'lucide-react';
import Button, { type ButtonSize, type ButtonVariant } from './Button';
import { OverlayModal } from './OverlayModal';
import { RowAction } from './DataTable';

export type PreviewSource = string | (() => Promise<Blob>);

type Kind = 'pdf' | 'image' | 'csv' | 'sheet' | 'docx' | 'html' | 'text' | 'none';

const MAX_ROWS = 500;

const EXT_KIND: Record<string, Kind> = {
  pdf: 'pdf',
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', gif: 'image', svg: 'image', bmp: 'image',
  csv: 'csv',
  xlsx: 'sheet', xls: 'sheet', xlsm: 'sheet', ods: 'sheet',
  docx: 'docx',
  html: 'html', htm: 'html',
  txt: 'text', text: 'text', log: 'text', json: 'text', xml: 'text', ecr: 'text', dat: 'text', prn: 'text', tsv: 'text',
};

const extOf = (name: string | null | undefined) => (name ?? '').split('?')[0].split('.').pop()?.toLowerCase() ?? '';

function kindOf(mime: string, fileName: string): Kind {
  const m = mime.split(';')[0].trim().toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('image/')) return 'image';
  if (m === 'text/csv' || m === 'application/csv') return 'csv';
  if (m.includes('spreadsheetml') || m === 'application/vnd.ms-excel' || m.includes('opendocument.spreadsheet')) return 'sheet';
  if (m.includes('wordprocessingml')) return 'docx';
  if (m === 'text/html') return 'html';
  const byExt = EXT_KIND[extOf(fileName)];
  if (byExt) return byExt;
  if (m.startsWith('text/') || m === 'application/json' || m === 'application/xml') return 'text';
  return 'none';
}

function fileNameFrom(disposition: string | null, fallback: string): string {
  const d = disposition ?? '';
  const encoded = d.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      /* fall through to the plain name */
    }
  }
  return d.match(/filename="?([^";]+)"?/i)?.[1] ?? fallback;
}

type Loaded = { blob: Blob; url: string; name: string; kind: Kind; sheets?: Array<{ name: string; rows: string[][]; more: number }>; html?: string; text?: string };

async function toRows(data: ArrayBuffer | string, isText: boolean) {
  const XLSX = await import('xlsx');
  const wb = isText ? XLSX.read(data as string, { type: 'string', raw: true }) : XLSX.read(data as ArrayBuffer, { type: 'array' });
  return wb.SheetNames.map((name) => {
    const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    const rows = all.slice(0, MAX_ROWS).map((r) => r.map((c) => String(c ?? '')));
    return { name, rows, more: Math.max(0, all.length - MAX_ROWS) };
  });
}

async function load(source: PreviewSource, fallbackName: string): Promise<Loaded> {
  let blob: Blob;
  let name = fallbackName;
  if (typeof source === 'string') {
    const res = await fetch(source);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('You do not have access to this file.');
      throw new Error((body as { error?: string }).error ?? `Could not load the file (${res.status})`);
    }
    name = fileNameFrom(res.headers.get('Content-Disposition'), fallbackName);
    blob = await res.blob();
  } else {
    blob = await source();
  }
  const kind = kindOf(blob.type, name);
  const out: Loaded = { blob, url: '', name, kind };
  if (kind === 'csv') out.sheets = await toRows(await blob.text(), true);
  else if (kind === 'sheet') out.sheets = await toRows(await blob.arrayBuffer(), false);
  else if (kind === 'docx') {
    const mammoth = await import('mammoth');
    out.html = (await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() })).value;
  } else if (kind === 'html') out.html = await blob.text();
  else if (kind === 'text') out.text = await blob.text();
  // PDF and images render from an object URL; the PDF one is typed so the viewer opens it even when the server sent octet-stream.
  if (kind === 'pdf' || kind === 'image') {
    out.url = URL.createObjectURL(kind === 'pdf' && blob.type !== 'application/pdf' ? new Blob([blob], { type: 'application/pdf' }) : blob);
  }
  return out;
}

/**
 * PDF pages drawn with pdf.js onto canvases, instead of the browser's own PDF
 * viewer in an iframe. The app's Content-Security-Policy has object-src
 * 'none', and Safari (and some Chrome setups) treat a framed PDF as plugin
 * content — the preview then stays a blank grey box. Canvases need no plugin.
 * The worker is served from this site (/pdf.worker.min.mjs, allowed by
 * worker-src 'self').
 */
const MAX_PDF_PAGES = 50;
function PdfPages({ blob, title }: { blob: Blob; title: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [more, setMore] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
        destroy = () => void doc.destroy();
        const host = hostRef.current;
        if (cancelled || !host) return;
        host.replaceChildren();
        const width = Math.max(320, host.clientWidth - 24);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
        for (let i = 1; i <= pages; i++) {
          const page = await doc.getPage(i);
          if (cancelled) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
          canvas.style.maxWidth = '100%';
          canvas.style.display = 'block';
          canvas.style.margin = '0 auto 12px';
          canvas.style.background = '#fff';
          canvas.style.boxShadow = '0 1px 3px rgba(0,0,0,0.15)';
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', `${title} — page ${i} of ${doc.numPages}`);
          host.appendChild(canvas);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas not available');
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (i === 1 && !cancelled) setState('ready');
        }
        if (!cancelled) {
          setMore(doc.numPages - pages);
          setState('ready');
        }
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [blob, title]);

  return (
    <div className="h-[70vh] overflow-auto rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      {state === 'loading' && (
        <div className="flex min-h-[200px] items-center justify-center">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }} />
        </div>
      )}
      {state === 'error' && <Empty message="This PDF could not be shown here — use Download to open it." icon={<FileWarning className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />} />}
      <div ref={hostRef} />
      {more > 0 && (
        <p className="py-2 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {more} more page{more === 1 ? '' : 's'} — download to see the full file.
        </p>
      )}
    </div>
  );
}

function SheetTable({ sheets }: { sheets: NonNullable<Loaded['sheets']> }) {
  const [active, setActive] = useState(0);
  const sheet = sheets[active] ?? sheets[0];
  if (!sheet || sheet.rows.length === 0) return <Empty message="This file has no rows." />;
  const [head, ...body] = sheet.rows;
  return (
    <div className="space-y-2">
      {sheets.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActive(i)}
              className="cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium"
              style={{
                borderColor: i === active ? 'var(--primary)' : 'var(--border-main)',
                color: i === active ? 'var(--primary)' : 'var(--text-primary)',
                backgroundColor: i === active ? 'var(--primary-light)' : 'var(--bg-card)',
              }}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[65vh] overflow-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
        <table className="min-w-full text-xs">
          <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <tr>
              {head.map((h, i) => (
                <th key={i} className="whitespace-nowrap border-b px-3 py-2 text-left font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, ri) => (
              <tr key={ri} className="border-b last:border-0" style={{ borderColor: 'var(--border-main)' }}>
                {head.map((_, ci) => (
                  <td key={ci} className="whitespace-nowrap px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {r[ci] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.more > 0 && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Showing the first {MAX_ROWS} rows — {sheet.more} more in the downloaded file.
        </p>
      )}
    </div>
  );
}

function Empty({ message, icon }: { message: string; icon?: ReactNode }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 p-6 text-center">
      {icon}
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{message}</p>
    </div>
  );
}

export function FilePreviewModal({
  open,
  onClose,
  title,
  source,
  fileName,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  /** Modal heading, e.g. "Payslip — Oct 2026". */
  title: string;
  source: PreviewSource;
  /** Name to save under, and the type hint when the server sends no Content-Type. */
  fileName?: string;
  /** Overrides the footer Download (default: save the previewed file). */
  onDownload?: () => void | Promise<void>;
}) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let objectUrl = '';
    load(source, fileName ?? 'download')
      .then((f) => {
        objectUrl = f.url;
        if (cancelled) {
          if (f.url) URL.revokeObjectURL(f.url);
          return;
        }
        setFile(f);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the file');
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setFile(null);
      setError(null);
    };
    // The source function is usually an inline closure; reloading on its identity would refetch on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, typeof source === 'string' ? source : null, fileName]);

  const download = async () => {
    if (onDownload) await onDownload();
    else if (file) saveBlob(file.blob, file.name);
  };

  let body: ReactNode;
  if (error) {
    body = <Empty message={error} icon={<FileWarning className="h-8 w-8" style={{ color: 'var(--color-danger)' }} />} />;
  } else if (!file) {
    body = (
      <div className="flex min-h-[240px] flex-col items-center justify-center gap-2">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }} />
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading preview…</p>
      </div>
    );
  } else if (file.kind === 'pdf') {
    // Pages fitted to the width, drawn with pdf.js (see PdfPages).
    body = <PdfPages blob={file.blob} title={title} />;
  } else if (file.kind === 'image') {
    // eslint-disable-next-line @next/next/no-img-element -- a fetched blob, not a static asset
    body = <img src={file.url} alt={title} className="mx-auto max-h-[70vh] max-w-full rounded-lg object-contain" />;
  } else if (file.sheets) {
    body = <SheetTable sheets={file.sheets} />;
  } else if (file.html != null) {
    // Sandboxed with no permissions: the file's markup is shown, never run.
    body = <iframe sandbox="" srcDoc={file.html} title={title} className="h-[70vh] w-full rounded-lg border bg-white" style={{ borderColor: 'var(--border-main)' }} />;
  } else if (file.text != null) {
    body = (
      <pre className="max-h-[70vh] overflow-auto whitespace-pre rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
        {file.text || '(empty file)'}
      </pre>
    );
  } else {
    body = <Empty message="This file type can't be shown in the browser — download it to open." icon={<FileWarning className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />} />;
  }

  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      title={title}
      size="5xl"
      // Usually opened from a page, drawer or form dialog — stay above it, and let Escape close only the preview.
      layer="nested"
      footer={
        <Button variant="primary" onClick={() => void download()} disabled={!file && !onDownload} leftIcon={<Download size={14} />}>
          Download
        </Button>
      }
    >
      {body}
    </OverlayModal>
  );
}

/**
 * The Preview button. `variant="icon"` is the table row-action form (eye icon
 * with a tooltip), `"chip"` the small outlined pill used beside file names;
 * otherwise a regular Button (`iconOnly` drops its text, for a row whose
 * Download is an icon-only Button).
 *
 * No `source` hides it — there is no file. `disabled` keeps it on screen but
 * greyed out, matching a Download button that is disabled on the same row.
 */
export function PreviewButton({
  source,
  title,
  fileName,
  onDownload,
  label = 'Preview',
  variant = 'secondary',
  size = 'sm',
  iconOnly = false,
  disabled,
  className,
}: {
  source: PreviewSource | null | undefined;
  title: string;
  fileName?: string;
  onDownload?: () => void | Promise<void>;
  label?: string;
  variant?: ButtonVariant | 'icon' | 'chip';
  size?: ButtonSize;
  iconOnly?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!source && !disabled) return null;
  const off = disabled || !source;
  const trigger =
    variant === 'icon' ? (
      off ? (
        <button type="button" disabled title={label} aria-label={label} className="inline-flex h-7 w-7 shrink-0 cursor-not-allowed items-center justify-center rounded-md text-[var(--text-muted)] opacity-40">
          <Eye size={15} />
        </button>
      ) : (
        <RowAction label={label} onClick={() => setOpen(true)}>
          <Eye size={15} />
        </RowAction>
      )
    ) : iconOnly ? (
      <Button variant={variant === 'chip' ? 'secondary' : variant} size={size} onClick={() => setOpen(true)} disabled={off} title={label} aria-label={label} leftIcon={<Eye size={13} />} className={className} />
    ) : variant === 'chip' ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={off}
        className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${className ?? ''}`}
      >
        <Eye size={13} /> {label}
      </button>
    ) : (
      <Button variant={variant} size={size} onClick={() => setOpen(true)} disabled={off} leftIcon={<Eye size={14} />} className={className}>
        {label}
      </Button>
    );
  return (
    <>
      {trigger}
      {open && source && <FilePreviewModal open onClose={() => setOpen(false)} title={title} source={source} fileName={fileName} onDownload={onDownload} />}
    </>
  );
}
