/**
 * Preview + Download buttons for one stored file — an uploaded candidate
 * document, an offer letter, an appointment order. `url` is the file endpoint
 * (it serves the file as a download, and in the browser with `?inline=1`).
 * PDFs, images and text open in a preview window; Word / Excel files have no
 * browser preview, so only Download is offered for them.
 */

'use client';

import { useState } from 'react';
import { Download, Eye } from 'lucide-react';
import { Button, OverlayModal, useToast } from '@/components/ui';
import { downloadFile } from '@/lib/downloadUrl';
import { previewKind } from '@/lib/recruitment/file-types';

const chip =
  'inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50';

const withInline = (url: string) => `${url}${url.includes('?') ? '&' : '?'}inline=1`;

export default function FileActions({
  url,
  fileName,
  title,
}: {
  /** Endpoint that serves the file; null / empty → nothing stored. */
  url: string | null | undefined;
  /** Used to pick the preview type and to name the download, e.g. "PAN.jpg". */
  fileName: string | null | undefined;
  /** Preview window heading, e.g. "PAN Card". */
  title: string;
}) {
  const toast = useToast();
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!url) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No file</span>;

  const kind = previewKind(fileName);
  const download = async () => {
    setBusy(true);
    try {
      await downloadFile(url, fileName ?? 'document');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      {kind && (
        <button type="button" onClick={() => setViewing(true)} className={chip}>
          <Eye size={13} /> Preview
        </button>
      )}
      <button type="button" onClick={() => void download()} disabled={busy} className={chip}>
        <Download size={13} /> {busy ? 'Downloading…' : 'Download'}
      </button>
      {viewing && kind && (
        <OverlayModal
          open
          onClose={() => setViewing(false)}
          title={title}
          size="lg"
          footer={
            <Button variant="primary" onClick={() => void download()} disabled={busy} leftIcon={<Download size={14} />}>
              Download
            </Button>
          }
        >
          {kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element -- an authenticated API stream, not a static asset
            <img src={withInline(url)} alt={title} className="mx-auto max-h-[70vh] max-w-full rounded-lg object-contain" />
          ) : (
            <iframe
              src={withInline(url)}
              title={title}
              className="h-[70vh] w-full rounded-lg border"
              style={{ borderColor: 'var(--border-main)' }}
            />
          )}
        </OverlayModal>
      )}
    </div>
  );
}
