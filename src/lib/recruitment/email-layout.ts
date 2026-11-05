/**
 * The look of every Recruitment email: SUKI logo, body, details table, signature and
 * company footer. Pure text-to-HTML, so it can be tested without sending anything.
 *
 * A template body stays plain text:
 *   - a blank line starts a new block;
 *   - a block of "Label: value" lines becomes a details table;
 *   - a line whose value came out empty ("Position: ") is dropped, so a missing value
 *     never leaves a broken row;
 *   - a block starting "Regards," becomes the signature.
 *
 * Email clients ignore most modern CSS, so this is table layout with inline styles.
 */

export const LOGO_CID = 'suki-logo';

export const EMAIL_BRAND = {
  address: 'Plot A, No. 9, Prasanth Colony 3rd Street, Thirumalai Nagar, Sembakkam, Tambaram, Chennai, Tamil Nadu 600073, India.',
  phone: '+91 73050 02991',
  email: 'info@sukisoft.com',
  website: 'www.sukisoft.com',
  cin: 'U72400TN2010PTC078545',
} as const;

const NAVY = '#0b1a55';
const BLUE = '#1d91ff';
const INK = '#1f2433';
const MUTED = '#6b7280';
const LINE = '#dde3ec';
const BAND = '#f3f7ff';
const PAGE = '#f4f6fa';
const FONT = 'Arial,Helvetica,sans-serif';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes, then makes web addresses clickable. */
const inline = (s: string) =>
  esc(s).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:${BLUE};text-decoration:underline">${url}</a>`);

const ROW = /^([A-Za-z][^:]{0,30}):\s+(.+)$/;
const EMPTY_ROW = /^[A-Za-z][^:]{0,30}:\s+$/;
const SIGNATURE = /^(regards|best regards|thanks|thank you|sincerely|yours)\b/i;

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

function blockHtml(block: string): string {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';

  if (lines.length >= 2 && lines.every((l) => ROW.test(l))) {
    const rows = lines
      .map((l, i) => {
        const [, label, value] = l.match(ROW) as RegExpMatchArray;
        const bg = i % 2 === 0 ? BAND : '#ffffff';
        return `<tr><td style="padding:9px 14px;background:${bg};font:bold 13px ${FONT};color:${NAVY};width:38%;vertical-align:top">${esc(label)}</td><td style="padding:9px 14px;background:${bg};font:13px ${FONT};color:${INK};vertical-align:top">${inline(value)}</td></tr>`;
      })
      .join('');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-collapse:separate;border-radius:6px;margin:4px 0 18px">${rows}</table>`;
  }

  if (SIGNATURE.test(lines[0])) {
    const [first, ...rest] = lines;
    return `<p style="margin:22px 0 0;font:14px/1.6 ${FONT};color:${INK}">${esc(first)}${rest.map((l, i) => `<br>${i === 0 ? `<strong>${inline(l)}</strong>` : `<span style="color:${MUTED}">${inline(l)}</span>`}`).join('')}</p>`;
  }

  return `<p style="margin:0 0 14px;font:14px/1.6 ${FONT};color:${INK}">${lines.map(inline).join('<br>')}</p>`;
}

export function renderEmailHtml(input: { heading: string; body: string; companyName: string; hasLogo: boolean }): string {
  const { heading, body, companyName, hasLogo } = input;
  const content = cleanEmailText(body).split(/\n\s*\n/).map(blockHtml).join('');
  const logo = hasLogo
    ? `<img src="cid:${LOGO_CID}" width="150" height="50" alt="${esc(companyName)}" style="display:block;border:0;height:50px;width:150px">`
    : `<span style="font:bold 18px ${FONT};color:${NAVY}">${esc(companyName)}</span>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:${PAGE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:10px">
<tr><td style="padding:20px 28px 16px;border-bottom:3px solid ${BLUE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle">${logo}</td>
<td align="right" style="vertical-align:middle;font:bold 15px ${FONT};color:${NAVY}">${esc(heading)}</td>
</tr></table>
</td></tr>
<tr><td style="padding:26px 28px 28px">${content}</td></tr>
<tr><td style="padding:16px 28px 20px;border-top:1px solid ${LINE};background:#fafbfd;border-radius:0 0 10px 10px;font:12px/1.6 ${FONT};color:${MUTED}">
<strong style="color:${NAVY}">${esc(companyName)}</strong><br>
${esc(EMAIL_BRAND.address)}<br>
${esc(EMAIL_BRAND.phone)} | <a href="mailto:${EMAIL_BRAND.email}" style="color:${MUTED}">${EMAIL_BRAND.email}</a> | <a href="https://${EMAIL_BRAND.website}" style="color:${MUTED}">${EMAIL_BRAND.website}</a><br>
CIN: ${EMAIL_BRAND.cin}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
