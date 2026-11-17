/**
 * Browser side of the report Excel branding: fetches the company's brand
 * once (kept for a minute) and adds who is building the file.
 * Never throws — a file is still built, unbranded, if the brand can't be read.
 */

import { fetchCurrentUser } from '@/lib/currentUser';
import { imageSize, type BrandImage, type ReportBrand } from '@/lib/reportBranding';

const TTL_MS = 60_000;
let cached: { at: number; brand: Promise<ReportBrand | null> } | null = null;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The Suki mark straight from the static asset, when the server could not read it. */
async function fetchSukiLogo(): Promise<BrandImage | null> {
  try {
    const res = await fetch('/suki-logo-email.png');
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const size = imageSize(bytes);
    return size ? { base64: toBase64(bytes), ...size } : null;
  } catch {
    return null;
  }
}

async function load(): Promise<ReportBrand | null> {
  try {
    const res = await fetch('/api/reports/branding');
    if (!res.ok) return null;
    const brand = ((await res.json()) as { data?: ReportBrand }).data;
    if (!brand?.name) return null;
    if (!brand.sukiLogo) brand.sukiLogo = await fetchSukiLogo();
    const me = await fetchCurrentUser().catch(() => null);
    return { ...brand, generatedBy: me?.employeeName || me?.email || '' };
  } catch {
    return null;
  }
}

export function getReportBrand(): Promise<ReportBrand | null> {
  if (!cached || Date.now() - cached.at > TTL_MS) cached = { at: Date.now(), brand: load() };
  return cached.brand;
}
