/**
 * Visitor mails — the QR pass on approval, the check-in notice, the checkout
 * reminder and the pass notifications. The content (status chip, QR, details,
 * button) is built here; the header, logo, colours and footer are the
 * company's own branding from Masters → Mail Templates (src/lib/email/layout.ts),
 * the same as every other mail.
 */

import { brandShell, buttonHtml, detailsTableHtml, esc, type BrandView } from '@/lib/email/layout';

interface MailRow { label: string; value: string }

const BADGE_TONES = {
  success: { bg: '#dcfce7', fg: '#166534' },
  danger: { bg: '#fee2e2', fg: '#991b1b' },
  warning: { bg: '#fef3c7', fg: '#92400e' },
  info: { bg: '#dbeafe', fg: '#1e40af' },
  neutral: { bg: '#e5e7eb', fg: '#374151' },
} as const;

const FONT = 'Arial,Helvetica,sans-serif';

export function visitorMailHtml(brand: BrandView, opts: {
  heading: string;
  greeting: string;
  intro: string;
  rows: MailRow[];
  qrCid?: string;
  footer: string;
  /** Status chip above the text, e.g. "Approved". */
  badge?: { text: string; tone: keyof typeof BADGE_TONES };
  /** Call-to-action button under the details — only when a full URL is known. */
  cta?: { label: string; url: string };
}): string {
  const tone = opts.badge ? BADGE_TONES[opts.badge.tone] : null;
  const inner = [
    opts.badge && tone
      ? `<p style="margin:0 0 12px"><span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${tone.bg};color:${tone.fg};font:bold 11px ${FONT};letter-spacing:.6px;text-transform:uppercase">${esc(opts.badge.text)}</span></p>`
      : '',
    `<p style="margin:0 0 14px;font:14px/1.6 ${FONT};color:#1f2433">${esc(opts.greeting)} ${esc(opts.intro)}</p>`,
    opts.qrCid
      ? `<div style="text-align:center;margin:6px 0 16px"><img src="cid:${esc(opts.qrCid)}" alt="QR pass" width="180" style="border:1px solid #e5e7eb;border-radius:10px;padding:8px"><div style="margin-top:8px;font:11px ${FONT};color:#6b7280">Present this QR at the gate — valid for one check-in and one check-out.</div></div>`
      : '',
    detailsTableHtml(opts.rows, brand),
    opts.cta ? buttonHtml(opts.cta.label, opts.cta.url, brand) : '',
    opts.footer ? `<p style="margin:16px 0 0;font:12px/1.6 ${FONT};color:#6b7280">${esc(opts.footer)}</p>` : '',
  ].join('');
  return brandShell(brand, opts.heading, inner);
}

/** Food line shown in the pass mails + badge — "Food: YES — Canteen · Lunch". */
export function foodLine(foodRequired: boolean, foodCategory?: string | null, foodType?: string | null): string {
  if (!foodRequired) return 'NO';
  const parts = [foodCategory, foodType].filter(Boolean);
  return parts.length ? `YES — ${parts.join(' · ')}` : 'YES';
}
