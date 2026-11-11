/**
 * Validation for the mail branding form (Masters → Mail Templates). Pure — no
 * database — so the API route and its tests share it.
 */

export type BrandingInput = {
  showLogo: boolean;
  accentColor: string | null;
  headingColor: string | null;
  signatureName: string | null;
  replyTo: string | null;
  footerName: string | null;
  footerAddress: string | null;
  footerPhone: string | null;
  footerEmail: string | null;
  footerWebsite: string | null;
  footerCin: string | null;
  footerNote: string | null;
  showFooter: boolean;
};

const LIMITS: Record<string, { max: number; label: string }> = {
  signatureName: { max: 100, label: 'Signature' },
  replyTo: { max: 200, label: 'Reply-to email' },
  footerName: { max: 150, label: 'Company name in footer' },
  footerAddress: { max: 500, label: 'Address' },
  footerPhone: { max: 30, label: 'Phone' },
  footerEmail: { max: 120, label: 'Email' },
  footerWebsite: { max: 120, label: 'Website' },
  footerCin: { max: 40, label: 'CIN' },
  footerNote: { max: 300, label: 'Footer note' },
};

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

function text(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s : null;
}

export function parseBrandingInput(body: unknown): { data: BrandingInput } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Nothing to save' };
  const b = body as Record<string, unknown>;

  const out: Record<string, string | null> = {};
  for (const [key, { max, label }] of Object.entries(LIMITS)) {
    // The address keeps its line breaks; everything else is one line.
    const raw = key === 'footerAddress' && b[key] != null ? String(b[key]).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ', ').trim() || null : text(b[key]);
    if (raw && raw.length > max) return { error: `${label} is too long (max ${max} characters)` };
    out[key] = raw;
  }
  for (const key of ['replyTo', 'footerEmail'] as const) {
    if (out[key] && !EMAIL.test(out[key]!)) return { error: `${LIMITS[key].label} is not a valid email address` };
  }
  if (out.footerWebsite && /\s/.test(out.footerWebsite)) return { error: 'Website must not contain spaces' };

  const colors: Record<'accentColor' | 'headingColor', string | null> = { accentColor: null, headingColor: null };
  for (const key of ['accentColor', 'headingColor'] as const) {
    const c = text(b[key]);
    if (c && !COLOR.test(c)) return { error: `${key === 'accentColor' ? 'Accent' : 'Heading'} colour must be a hex value like #1D91FF` };
    colors[key] = c ? c.toUpperCase() : null;
  }

  return {
    data: {
      showLogo: b.showLogo !== false,
      showFooter: b.showFooter !== false,
      ...colors,
      signatureName: out.signatureName,
      replyTo: out.replyTo,
      footerName: out.footerName,
      footerAddress: out.footerAddress,
      footerPhone: out.footerPhone,
      footerEmail: out.footerEmail,
      footerWebsite: out.footerWebsite,
      footerCin: out.footerCin,
      footerNote: out.footerNote,
    },
  };
}

/** The sample mail shown in the preview and sent as a test. */
export const SAMPLE_MAIL = {
  heading: 'Interviewer Assignment',
  subject: 'Test mail — Interview assigned — Sample Candidate (APP-0000)',
  body: (signature: string, company: string) =>
    [
      'Dear Interviewer,',
      '',
      'You have been assigned to take this interview.',
      '',
      'Candidate: Sample Candidate',
      'Application No: APP-0000',
      'Round: Level 1 — HR Screening',
      'Date: 11 Nov 2026',
      'Time: 12:30',
      'Mode: Phone call',
      '',
      'Please submit your evaluation in the Recruitment module after the interview.',
      '',
      `Regards,\n${signature}\n${company}`,
    ].join('\n'),
};
