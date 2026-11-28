'use client';

/**
 * "Export Excel" for reports: builds the formatted workbook (src/lib/reportXlsx.ts)
 * and saves it, with a spinner while it builds and a toast if it fails.
 *
 * `source` is either a report endpoint returning CSV (its `format=csv` URL),
 * or a function returning the [headers, rows] a page already holds — the
 * same pair the old exportCsv/csvTableBlob calls took.
 */

import { useState } from 'react';
import Button, { type ButtonSize, type ButtonVariant } from './Button';
import { useToast } from './Toast';
import Icon from '@/components/layout/NavIcons';
import { downloadReportXlsx, exportReportXlsx, reportXlsxBlob, reportXlsxFromUrl, type Cell, type ReportXlsxMeta } from '@/lib/reportXlsx';

export type ReportTableSource = string | (() => readonly [string[], Cell[][]]);

/** A PreviewButton `source` that previews the same formatted workbook. */
export function xlsxPreviewSource(source: ReportTableSource, meta: ReportXlsxMeta): () => Promise<Blob> {
  return () => {
    if (typeof source === 'string') return reportXlsxFromUrl(source, meta);
    const [headers, rows] = source();
    return reportXlsxBlob(headers, rows, meta);
  };
}

interface Props extends ReportXlsxMeta {
  source: ReportTableSource;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  label?: string;
}

export default function ExportExcelButton({ source, title, subtitle, fileName, filters, match, arrange, variant = 'primary', size = 'sm', disabled, label = 'Export Excel' }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const meta = { title, subtitle, fileName, filters, match, arrange };
      if (typeof source === 'string') await downloadReportXlsx(source, meta);
      else {
        const [headers, rows] = source();
        await exportReportXlsx(headers, rows, meta);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button data-tour-auto="export" variant={variant} size={size} onClick={run} loading={busy} disabled={disabled} leftIcon={<Icon name="export" size={14} />}>
      {label}
    </Button>
  );
}
