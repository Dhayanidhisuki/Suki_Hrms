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
