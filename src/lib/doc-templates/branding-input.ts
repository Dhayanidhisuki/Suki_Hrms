/**
 * Validation for the Document Branding form. Pure — no database — so the API
 * route and its tests share it.
 */

export type DocBrandingInput = {
  showLogo: boolean;
  showFooter: boolean;
  accentColor: string | null;
  headerName: string | null;
  headerAddress: string | null;
  headerPhone: string | null;
  headerEmail: string | null;
  website: string | null;
  cin: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  footerNote: string | null;
  refPrefix: string | null;
  letterheadTopPt: number | null;
  letterheadBottomPt: number | null;
};

const LIMITS: Record<string, { max: number; label: string }> = {
  headerName: { max: 150, label: 'Company name' },
  headerAddress: { max: 500, label: 'Address' },
  headerPhone: { max: 30, label: 'Phone' },
  headerEmail: { max: 120, label: 'Email' },
  website: { max: 120, label: 'Website' },
  cin: { max: 40, label: 'CIN' },
  signatoryName: { max: 100, label: 'Signatory name' },
  signatoryTitle: { max: 100, label: 'Signatory title' },
  footerNote: { max: 300, label: 'Footer note' },
  refPrefix: { max: 30, label: 'Reference prefix' },
};

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const PREFIX = /^[A-Za-z0-9][A-Za-z0-9/_-]*$/;

function text(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s : null;
}

function band(v: unknown, label: string): { value: number | null } | { error: string } {
  if (v == null || v === '') return { value: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 400) return { error: `${label} must be a whole number of points between 0 and 400` };
  return { value: n };
}

export function parseDocBrandingInput(body: unknown): { data: DocBrandingInput } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Nothing to save' };
  const b = body as Record<string, unknown>;
  const out: Record<string, string | null> = {};
  for (const [key, { max, label }] of Object.entries(LIMITS)) {
    const raw = key === 'headerAddress' && b[key] != null
      ? String(b[key]).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ', ').trim() || null
      : text(b[key]);
    if (raw && raw.length > max) return { error: `${label} is too long (max ${max} characters)` };
    out[key] = raw;
  }
  if (out.headerEmail && !EMAIL.test(out.headerEmail)) return { error: 'Email is not a valid email address' };
  if (out.website && /\s/.test(out.website)) return { error: 'Website must not contain spaces' };
  if (out.refPrefix && !PREFIX.test(out.refPrefix)) return { error: 'Reference prefix can use letters, numbers, / _ and - only' };
  const accent = text(b.accentColor);
  if (accent && !COLOR.test(accent)) return { error: 'Accent colour must be a hex value like #1F3673' };
  const top = band(b.letterheadTopPt, 'Top band');
  if ('error' in top) return top;
  const bottom = band(b.letterheadBottomPt, 'Bottom band');
  if ('error' in bottom) return bottom;
  // Leave at least ~a third of the A4 page (842 pt) for the letter itself.
  if ((top.value ?? 140) + (bottom.value ?? 90) > 560) {
    return { error: 'The top and bottom bands leave too little room for the letter — keep them under 560 points together' };
  }
  return {
    data: {
      showLogo: b.showLogo !== false,
      showFooter: b.showFooter !== false,
      accentColor: accent ? accent.toUpperCase() : null,
      headerName: out.headerName,
      headerAddress: out.headerAddress,
      headerPhone: out.headerPhone,
      headerEmail: out.headerEmail,
      website: out.website,
      cin: out.cin,
      signatoryName: out.signatoryName,
      signatoryTitle: out.signatoryTitle,
      footerNote: out.footerNote,
      refPrefix: out.refPrefix ? out.refPrefix.replace(/\/+$/, '') : null,
      letterheadTopPt: top.value,
      letterheadBottomPt: bottom.value,
    },
  };
}

export const BRAND_ASSETS = {
  logo: { column: 'logoFilePath', label: 'Logo', maxBytes: 2 * 1024 * 1024, pdf: false },
  signature: { column: 'signatureFilePath', label: 'Signature', maxBytes: 1024 * 1024, pdf: false },
  seal: { column: 'sealFilePath', label: 'Seal', maxBytes: 1024 * 1024, pdf: false },
  letterhead: { column: 'letterheadFilePath', label: 'Letterhead', maxBytes: 5 * 1024 * 1024, pdf: true },
} as const;
export type BrandAsset = keyof typeof BRAND_ASSETS;
