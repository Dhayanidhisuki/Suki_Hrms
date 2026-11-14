/**
 * Trigger a download of a server-side URL in-place — no blank tab, unlike
 * window.open(url, '_blank'), which leaves an about:blank window open while
 * the response is being generated. Relies on the endpoint's
 * Content-Disposition: attachment header for the filename.
 */
export function downloadUrl(url: string) {
  const link = document.createElement('a');
  link.href = url;
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Download a server file via fetch so a failure can be reported to the user.
 * downloadUrl() navigates the browser to the endpoint, so a 403/404 JSON body
 * would replace the page with raw text; this throws an Error with a readable
 * message instead and only saves the file on success.
 */
export async function downloadFile(url: string, fallbackName = 'download'): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('You do not have access to this document. Ask an administrator to grant document access to your role.');
    throw new Error(body.error ?? `Download failed (${res.status})`);
  }
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disposition.match(/filename="([^"]+)"/i)?.[1];
  let name = plain ?? fallbackName;
  if (encoded) {
    try {
      name = decodeURIComponent(encoded);
    } catch {
      /* keep the plain filename */
    }
  }
  saveBlob(await res.blob(), name);
}

/**
 * Save a Blob as a file. The temporary blob: link is released a minute later,
 * not straight after the click — Safari starts the download asynchronously
 * and cancels it if the link is revoked at once (nothing saves).
 */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Client-side CSV export of already-loaded report rows — for pages whose
 * endpoints have no ?format=csv variant. Values containing commas or
 * quotes are RFC-4180 quoted.
 */
export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  saveBlob(csvTableBlob(headers, rows), filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

/** The CSV exportCsv saves, as a Blob — for the Preview button (src/components/ui/FilePreview.tsx). */
export function csvTableBlob(headers: string[], rows: Array<Array<string | number | null | undefined>>): Blob {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  return new Blob([csv], { type: 'text/csv;charset=utf-8' });
}
