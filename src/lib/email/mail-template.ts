/**
 * Turns a system mail trigger into a finished mail for one company: the
 * company's own wording from Masters → Mail Templates (MailTemplate) or the
 * catalog's ready-made wording, placeholders filled, the locked [[BLOCK]]s
 * drawn by the system, all inside the company's branding.
 */

import { prisma } from '@/lib/prisma';
import { brandAttachments, getMailBrand, type InlineAttachment, type MailBrand } from './branding';
import { brandShell, buttonHtml, cleanEmailText, detailsTableHtml, esc, footerText, textBodyHtml } from './layout';
import { catalogTrigger, type CatalogTrigger, type LockedBlock } from './mail-catalog';
import { resolveCopy } from './copy-recipients';

export interface EffectiveTemplate {
  subject: string;
  heading: string;
  body: string;
  cc: string | null;
  bcc: string | null;
  ccEmployeeIds: string | null;
  bccEmployeeIds: string | null;
  isEnabled: boolean;
  customised: boolean;
  updatedAt: Date | null;
  updatedByUserId: number | null;
}

/** The wording in force for a company: its own, else the catalog default. */
export async function effectiveTemplate(companyId: number | null, t: CatalogTrigger): Promise<EffectiveTemplate> {
  const row = companyId == null
    ? null
    : await prisma.mailTemplate.findUnique({ where: { companyId_triggerCode: { companyId, triggerCode: t.code } } });
  const copy = { cc: row?.cc ?? null, bcc: row?.bcc ?? null, ccEmployeeIds: row?.ccEmployeeIds ?? null, bccEmployeeIds: row?.bccEmployeeIds ?? null };
  if (!row) return { ...t.defaults, ...copy, isEnabled: true, customised: false, updatedAt: null, updatedByUserId: null };
  // A saved message is the company's own wording, even word for word the ready-made one.
  // Empty wording (after Reset, or a row only holding on/off / CC) means "use the ready-made text".
  const own = row.body.trim() !== '';
  const wording = own ? { subject: row.subject, heading: row.heading, body: row.body } : t.defaults;
  return { ...wording, ...copy, isEnabled: row.isEnabled, customised: own, updatedAt: row.updatedAt, updatedByUserId: row.updatedByUserId };
}

/** {{Name}} → value; unknown names become empty so braces never reach a recipient. */
export function fillPlaceholders(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '');
}

export type BlockContent = {
  details?: { label: string; value: string }[];
  /** cid of an inline QR image attached by the caller, or a data: URL for the preview. */
  qr?: { src: string; text: string };
  button?: { label: string; url: string };
  status?: { text: string; tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral' };
  /** Birthday people: photo (cid: or data: URL; null = initials) with name and a caption line. */
  photos?: { src: string | null; name: string; caption?: string }[];
};

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/**
 * The birthday card: a festive band, then each person's round photo (or
 * initials) with their name. Plain tables and inline styles only, so it holds
 * up in Outlook and Gmail; mail cannot animate, so the "blast" is the band.
 */
function photosHtml(photos: NonNullable<BlockContent['photos']>, brand: MailBrand): string {
  const accent = brand.accentColor || '#7c3aed';
  const size = photos.length > 2 ? 96 : 128;
  const cells = photos.map((p) => {
    const face = p.src
      ? `<img src="${esc(p.src)}" alt="${esc(p.name)}" width="${size}" height="${size}" style="display:block;margin:0 auto;width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;border:4px solid #fde68a">`
      : `<div style="margin:0 auto;width:${size}px;height:${size}px;line-height:${size}px;border-radius:50%;background:${esc(accent)};color:#fff;font:bold ${Math.round(size / 2.6)}px ${FONT};text-align:center;border:4px solid #fde68a">${esc(initialsOf(p.name))}</div>`;
    return `<td align="center" valign="top" style="padding:8px 10px;width:${size + 40}px">${face}<div style="margin-top:8px;font:bold 15px ${FONT};color:#111827">${esc(p.name)}</div>${p.caption ? `<div style="margin-top:2px;font:12px ${FONT};color:#6b7280">${esc(p.caption)}</div>` : ''}</td>`;
  });
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 3) rows.push(`<tr>${cells.slice(i, i + 3).join('')}</tr>`);
  return `<div style="margin:6px 0 18px;padding:18px 12px;border-radius:14px;background:#fff7ed;border:1px solid #fed7aa;text-align:center">`
    + `<div style="font-size:26px;line-height:1.2;letter-spacing:6px">🎉🎂🎈🎁🎊</div>`
    + `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:10px auto 0">${rows.join('')}</table>`
    + `</div>`;
}

const TONES = {
  success: { bg: '#dcfce7', fg: '#166534' },
  danger: { bg: '#fee2e2', fg: '#991b1b' },
  warning: { bg: '#fef3c7', fg: '#92400e' },
  info: { bg: '#dbeafe', fg: '#1e40af' },
  neutral: { bg: '#e5e7eb', fg: '#374151' },
} as const;
const FONT = 'Arial,Helvetica,sans-serif';

function blockHtml(block: LockedBlock, c: BlockContent, brand: MailBrand): { html: string; text: string } {
  switch (block) {
    case 'DETAILS':
      return c.details?.length
        ? { html: detailsTableHtml(c.details, brand), text: c.details.filter((r) => r.value).map((r) => `${r.label}: ${r.value}`).join('\n') }
        : { html: '', text: '' };
    case 'QR_CODE':
      return c.qr
        ? {
            html: `<div style="text-align:center;margin:6px 0 16px"><img src="${esc(c.qr.src)}" alt="QR pass" width="180" style="border:1px solid #e5e7eb;border-radius:10px;padding:8px"><div style="margin-top:8px;font:11px ${FONT};color:#6b7280">Present this QR at the gate.</div></div>`,
            text: `QR Code: ${c.qr.text}`,
          }
        : { html: '', text: '' };
    case 'BUTTON':
      return c.button ? { html: buttonHtml(c.button.label, c.button.url, brand), text: `${c.button.label}: ${c.button.url}` } : { html: '', text: '' };
    case 'PHOTOS':
      return c.photos?.length
        ? { html: photosHtml(c.photos, brand), text: c.photos.map((p) => (p.caption ? `${p.name} — ${p.caption}` : p.name)).join('\n') }
        : { html: '', text: '' };
    case 'STATUS': {
      if (!c.status) return { html: '', text: '' };
      const t = TONES[c.status.tone];
      return {
        html: `<p style="margin:0 0 12px"><span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${t.bg};color:${t.fg};font:bold 11px ${FONT};letter-spacing:.6px;text-transform:uppercase">${esc(c.status.text)}</span></p>`,
        text: c.status.text.toUpperCase(),
      };
    }
  }
}

/** Body text with [[BLOCK]]s → HTML and plain text. */
export function renderBody(body: string, blocks: BlockContent, brand: MailBrand): { html: string; text: string } {
  const parts = body.split(/\[\[([A-Z_]+)\]\]/);
  const html: string[] = [];
  const text: string[] = [];
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const b = blockHtml(part as LockedBlock, blocks, brand);
      html.push(b.html);
      if (b.text) text.push(b.text);
    } else if (part.trim()) {
      html.push(textBodyHtml(part, brand));
      text.push(cleanEmailText(part));
    }
  });
  return { html: html.join(''), text: text.join('\n\n') };
}

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
  attachments: InlineAttachment[];
  replyTo?: string;
  cc?: string;
  bcc?: string;
}

/** Variables every mail gets from the company's branding. */
export const brandVars = (brand: MailBrand): Record<string, string> => ({
  CompanyName: brand.companyName,
  SignatureName: brand.signatureName,
  HRContact: brand.replyTo ?? '',
});

/** Render with explicit wording (used by sending and by the preview). */
export function renderWith(
  tpl: { subject: string; heading: string; body: string; cc?: string | null; bcc?: string | null },
  brand: MailBrand,
  vars: Record<string, string>,
  blocks: BlockContent,
): RenderedMail {
  const all = { ...brandVars(brand), ...vars };
  const subject = fillPlaceholders(tpl.subject, all).replace(/\s+/g, ' ').trim().slice(0, 300);
  const heading = fillPlaceholders(tpl.heading, all).trim();
  const body = renderBody(fillPlaceholders(tpl.body, all), blocks, brand);
  const footer = footerText(brand);
  return {
    subject,
    html: brandShell(brand, heading, body.html),
    text: [body.text, footer ? `--\n${footer}` : ''].filter(Boolean).join('\n\n'),
    attachments: brandAttachments(brand),
    ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
    ...(tpl.cc ? { cc: tpl.cc } : {}),
    ...(tpl.bcc ? { bcc: tpl.bcc } : {}),
  };
}

/**
 * The finished mail for a catalog trigger, or null when the company switched
 * this mail off in Masters → Mail Templates.
 */
export async function renderSystemMail(
  companyId: number | null | undefined,
  code: string,
  vars: Record<string, string>,
  blocks: BlockContent = {},
): Promise<RenderedMail | null> {
  const t = catalogTrigger(code);
  if (!t) throw new Error(`Unknown mail trigger ${code}`);
  const brand = await getMailBrand(companyId);
  const tpl = await effectiveTemplate(brand.companyId, t);
  if (!tpl.isEnabled && !t.toggleEvent && !t.alwaysOn) return null;
  const [cc, bcc] = await Promise.all([
    resolveCopy(brand.companyId, tpl.cc, tpl.ccEmployeeIds),
    resolveCopy(brand.companyId, tpl.bcc, tpl.bccEmployeeIds),
  ]);
  return renderWith({ ...tpl, cc, bcc }, brand, vars, blocks);
}
