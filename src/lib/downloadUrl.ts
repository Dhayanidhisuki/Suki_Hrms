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
 * Client-side CSV export of already-loaded report rows — for pages whose
 * endpoints have no ?format=csv variant. Values containing commas or
 * quotes are RFC-4180 quoted.
 */
export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
