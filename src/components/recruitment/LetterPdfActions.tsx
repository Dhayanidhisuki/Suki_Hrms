/**
 * Preview / Download / Generate PDF controls for an offer letter or
 * appointment order row. The PDF lives in the Document Module; `pdfUrl` is
 * its download link (`?inline=1` renders it in the preview iframe).
 */

'use client';

import { useState } from 'react';
import { Download, Eye, FileText } from 'lucide-react';
import { Button, OverlayModal, RowAction } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';

export default function LetterPdfActions({
  pdfUrl,
  title,
  onGenerate,
  generating = false,
  canGenerate = true,
}: {
  pdfUrl: string | null | undefined;
  /** Modal title, e.g. "Offer Letter HRM/OFL/2026/0004". */
  title: string;
  /** Renders (or re-renders) the PDF from the document template. */
  onGenerate: () => void | Promise<void>;
  generating?: boolean;
  /** False while the row has no letter yet (e.g. a proposal awaiting approval). */
  canGenerate?: boolean;
}) {
  const [viewing, setViewing] = useState(false);

  if (!pdfUrl) {
    if (!canGenerate) return null;
    return (
      <button
        type="button"
        onClick={() => void onGenerate()}
        disabled={generating}
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
        title="Render the PDF from the document template"
      >
        <FileText size={13} />
        {generating ? 'Generating…' : 'Generate PDF'}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-0.5">
      <RowAction label="Preview PDF" onClick={() => setViewing(true)}><Eye size={15} /></RowAction>
      <RowAction label="Download PDF" onClick={() => downloadUrl(pdfUrl)}><Download size={15} /></RowAction>
      {viewing && (
        <OverlayModal
          open
          onClose={() => setViewing(false)}
          title={title}
          size="lg"
          footer={
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => void onGenerate()} disabled={generating} leftIcon={<FileText size={14} />}>
                {generating ? 'Regenerating…' : 'Regenerate from template'}
              </Button>
              <Button variant="primary" onClick={() => downloadUrl(pdfUrl)} leftIcon={<Download size={14} />}>
                Download
              </Button>
            </div>
          }
        >
          <iframe
            src={`${pdfUrl}${pdfUrl.includes('?') ? '&' : '?'}inline=1`}
            title={title}
            className="h-[70vh] w-full rounded-lg border"
            style={{ borderColor: 'var(--border-main)' }}
          />
        </OverlayModal>
      )}
    </div>
  );
}
