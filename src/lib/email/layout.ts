/**
 * The look of every outgoing email: company logo and heading, the body, a
 * details table, the signature, and the company footer. Pure string building —
 * no database, no sending — so it can be tested and previewed as is.
 *
 * Nothing about any company lives here. The logo, colours, signature and every
 * footer line come in as a `BrandView`, resolved per company from
 * Masters → Mail Templates (src/lib/email/branding.ts). A footer line with no
 * value is left out, so a company that hasn't filled something in never gets
 * an empty "CIN:" or another company's details.
 *
 * A plain-text body (recruitment templates) is turned into HTML like this:
 *   - a blank line starts a new block;
 *   - a block of "Label: value" lines becomes a details table;
 *   - a line whose value came out empty ("Position: ") is dropped;
 *   - a block starting "Regards," becomes the signature.
 *
 * Email clients ignore most modern CSS, so this is table layout with inline styles.
 */

export const LOGO_CID = 'company-logo';

export const DEFAULT_ACCENT = '#1d91ff';
export const DEFAULT_HEADING = '#0b1a55';

const INK = '#1f2433';
const MUTED = '#6b7280';
const LINE = '#dde3ec';
const BAND = '#f3f7ff';
const PAGE = '#f4f6fa';
const FONT = 'Arial,Helvetica,sans-serif';

/** What the layout needs to know about the sending company. */
export interface BrandView {
  companyName: string;
  /** Show a logo image in the header (attached inline as cid:LOGO_CID). */
  hasLogo: boolean;
  /** Overrides the cid reference — the preview screen passes a data: URL. */
  logoSrc?: string;
  accentColor: string;
  headingColor: string;
  /** Null when the company switched the footer off. */
  footer: {
    name: string;
    address: string;
    phone: string;
    email: string;
    website: string;
    cin: string;
    note: string;
  } | null;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A colour from settings, or the default when it isn't a #RGB / #RRGGBB value. */
export function safeColor(value: string | null | undefined, fallback: string): string {
  const v = (value ?? '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : fallback;
}

/** Escapes, then makes web addresses clickable. */
const inline = (s: string, accent: string) =>
  esc(s).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:${accent};text-decoration:underline">${url}</a>`);

const ROW = /^([A-Za-z][^:]{0,30}):\s+(.+)$/;
const EMPTY_ROW = /^[A-Za-z][^:]{0,30}:\s+$/;
const SIGNATURE = /^(regards|best regards|warm regards|thanks|thank you|sincerely|yours)\b/i;

/** The body as it is sent and logged: rows with no value removed, spacing tidied. */
export function cleanEmailText(body: string): string {
  return body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !EMPTY_ROW.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A details table from label/value pairs; rows with no value are skipped. */
export function detailsTableHtml(rows: { label: string; value: string }[], brand: Pick<BrandView, 'headingColor' | 'accentColor'>): string {
  const kept = rows.filter((r) => r.value != null && String(r.value).trim() !== '');
  if (!kept.length) return '';
  const html = kept
    .map((r, i) => {
      const bg = i % 2 === 0 ? BAND : '#ffffff';
      return `<tr><td style="padding:9px 14px;background:${bg};font:bold 13px ${FONT};color:${brand.headingColor};width:38%;vertical-align:top">${esc(r.label)}</td><td style="padding:9px 14px;background:${bg};font:13px ${FONT};color:${INK};vertical-align:top">${inline(String(r.value), brand.accentColor)}</td></tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-collapse:separate;border-radius:6px;margin:4px 0 18px">${html}</table>`;
}

export function paragraphHtml(text: string, brand: Pick<BrandView, 'accentColor'>): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  return `<p style="margin:0 0 14px;font:14px/1.6 ${FONT};color:${INK}">${lines.map((l) => inline(l, brand.accentColor)).join('<br>')}</p>`;
}

export function buttonHtml(label: string, url: string, brand: Pick<BrandView, 'accentColor'>): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="background:${brand.accentColor};border-radius:6px"><a href="${esc(url)}" style="display:inline-block;padding:10px 22px;font:bold 13px ${FONT};color:#ffffff;text-decoration:none">${esc(label)}</a></td></tr></table>`;
}

function blockHtml(block: string, brand: BrandView): string {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';

  if (lines.length >= 2 && lines.every((l) => ROW.test(l))) {
    return detailsTableHtml(
      lines.map((l) => {
        const [, label, value] = l.match(ROW) as RegExpMatchArray;
        return { label, value };
      }),
      brand,
    );
  }

  if (SIGNATURE.test(lines[0])) {
    const [first, ...rest] = lines;
    return `<p style="margin:22px 0 0;font:14px/1.6 ${FONT};color:${INK}">${esc(first)}${rest.map((l, i) => `<br>${i === 0 ? `<strong>${inline(l, brand.accentColor)}</strong>` : `<span style="color:${MUTED}">${inline(l, brand.accentColor)}</span>`}`).join('')}</p>`;
  }

  return paragraphHtml(lines.join('\n'), brand);
}

/** A plain-text body as HTML blocks (paragraphs, details tables, signature). */
export function textBodyHtml(body: string, brand: BrandView): string {
  return cleanEmailText(body).split(/\n\s*\n/).map((b) => blockHtml(b, brand)).join('');
}

/** The footer as plain text, for the text part of the mail. */
export function footerText(brand: BrandView): string {
  const f = brand.footer;
  if (!f) return '';
  const contact = [f.phone, f.email, f.website].filter(Boolean).join(' | ');
  return [f.name, f.address, contact, f.cin ? `CIN: ${f.cin}` : '', f.note].filter(Boolean).join('\n');
}

function footerHtml(brand: BrandView): string {
  const f = brand.footer;
  if (!f) return '';
  const contact = [
    f.phone ? esc(f.phone) : '',
    f.email ? `<a href="mailto:${esc(f.email)}" style="color:${MUTED}">${esc(f.email)}</a>` : '',
    f.website ? `<a href="${esc(/^https?:\/\//i.test(f.website) ? f.website : `https://${f.website}`)}" style="color:${MUTED}">${esc(f.website.replace(/^https?:\/\//i, ''))}</a>` : '',
  ].filter(Boolean).join(' | ');
  const lines = [
    f.name ? `<strong style="color:${brand.headingColor}">${esc(f.name)}</strong>` : '',
    f.address ? esc(f.address) : '',
    contact,
    f.cin ? `CIN: ${esc(f.cin)}` : '',
    f.note ? `<span style="color:#9ca3af">${esc(f.note)}</span>` : '',
  ].filter(Boolean);
  if (!lines.length) return '';
  return `<tr><td style="padding:16px 28px 20px;border-top:1px solid ${LINE};background:#fafbfd;border-radius:0 0 10px 10px;font:12px/1.6 ${FONT};color:${MUTED}">${lines.join('<br>')}</td></tr>`;
}

/** The full email page around ready-made inner HTML. */
export function brandShell(brand: BrandView, heading: string, innerHtml: string): string {
  const logo = brand.hasLogo
    ? `<img src="${brand.logoSrc ? esc(brand.logoSrc) : `cid:${LOGO_CID}`}" height="48" alt="${esc(brand.companyName)}" style="display:block;border:0;height:48px;width:auto;max-width:200px">`
    : `<span style="font:bold 18px ${FONT};color:${brand.headingColor}">${esc(brand.companyName)}</span>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:${PAGE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:10px">
<tr><td style="padding:20px 28px 16px;border-bottom:3px solid ${brand.accentColor}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle">${logo}</td>
<td align="right" style="vertical-align:middle;font:bold 15px ${FONT};color:${brand.headingColor}">${esc(heading)}</td>
</tr></table>
</td></tr>
<tr><td style="padding:26px 28px 28px">${innerHtml}</td></tr>
${footerHtml(brand)}
</table>
</td></tr></table>
</body>
</html>`;
}

/** A plain-text body, laid out and wrapped in the company's branding. */
export function renderEmailHtml(input: { brand: BrandView; heading: string; body: string }): string {
  return brandShell(input.brand, input.heading, textBodyHtml(input.body, input.brand));
}
