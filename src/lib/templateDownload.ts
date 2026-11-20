/**
 * Browser side of the drop-down templates (2026-11-20): a SheetJS workbook the
 * page built + which columns get a master-data drop-down → /api/templates/xlsx
 * → an .xlsx with in-cell drop-downs. If that request fails the plain SheetJS
 * file is used, so a download never breaks over the drop-downs.
 */

import * as XLSX from 'xlsx';
import type { DropdownRule } from '@/lib/xlsxDropdowns';

export type { DropdownRule };

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function sheetsOf(wb: XLSX.WorkBook, textCols: Record<string, number[]> = {}) {
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
    return {
      name,
      rows: rows.map((r) =>
        r.map((v): string | number | boolean | null =>
          v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : null,
        ),
      ),
      cols: (ws['!cols'] ?? []).map((c) => Math.min(255, Math.max(1, Number(c?.wch ?? c?.width ?? 18) || 18))),
      ...(textCols[name] ? { textCols: textCols[name] } : {}),
    };
  });
}

/** The workbook as an .xlsx Blob with drop-downs (plain file if the server can't add them). */
export async function templateBlobWithDropdowns(
  wb: XLSX.WorkBook,
  dropdowns: DropdownRule[],
  opts: { fileName?: string; textCols?: Record<string, number[]> } = {},
): Promise<Blob> {
  try {
    const res = await fetch('/api/templates/xlsx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: opts.fileName ?? 'template', sheets: sheetsOf(wb, opts.textCols), dropdowns }),
    });
    if (res.ok) return await res.blob();
  } catch {
    /* fall through to the plain file */
  }
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], { type: XLSX_TYPE });
}

/** Download the workbook with drop-downs. */
export async function downloadTemplateWithDropdowns(
  wb: XLSX.WorkBook,
  fileName: string,
  dropdowns: DropdownRule[],
  opts: { textCols?: Record<string, number[]> } = {},
): Promise<void> {
  const blob = await templateBlobWithDropdowns(wb, dropdowns, { fileName, textCols: opts.textCols });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
