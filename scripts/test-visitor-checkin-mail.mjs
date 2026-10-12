// Send a SAMPLE post-check-in mail (branded template + visitor badge PDF)
// to a given address. Same MS365 transport as the app.
// Run: node scripts/test-visitor-checkin-mail.mjs <email>
import { readFileSync } from 'fs';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const to = process.argv[2];
if (!to || !to.includes('@')) { console.error('Usage: node scripts/test-visitor-checkin-mail.mjs <email>'); process.exit(1); }

const tokenRes = await fetch(
  `https://login.microsoftonline.com/${process.env.MS365_TENANT_ID}/oauth2/v2.0/token`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.MS365_CLIENT_ID,
      client_secret: process.env.MS365_CLIENT_SECRET,
      scope: 'https://outlook.office365.com/.default',
    }),
  },
);
const token = await tokenRes.json();
if (!token.access_token) { console.error('Token fetch failed:', token); process.exit(1); }

const transport = nodemailer.createTransport({
  host: 'smtp.office365.com',
  port: 587,
  secure: false,
  requireTLS: true,
  auth: { type: 'OAuth2', user: process.env.MS365_MAILBOX || process.env.SMTP_FROM, accessToken: token.access_token },
});

const company = 'Suki Software Solutions Pvt Ltd';

// ---- mini pass PDF (same layout as src/lib/visitor-pdf.ts, with FOOD + pill) ----
const doc = await PDFDocument.create();
const page = doc.addPage([340, 215]);
const { width, height } = page.getSize();
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const accent = rgb(0.12, 0.62, 0.38);

page.drawRectangle({ x: 0, y: height - 34, width, height: 34, color: accent });
page.drawText(company, { x: 14, y: height - 22, size: 11, font: bold, color: rgb(1, 1, 1) });
page.drawText('VISITOR', { x: 14, y: height - 32, size: 7, font, color: rgb(1, 1, 1) });

// photo placeholder
page.drawRectangle({ x: 14, y: height - 130, width: 76, height: 88, color: rgb(0.93, 0.95, 0.97) });
page.drawText('PHOTO', { x: 40, y: height - 92, size: 8, font, color: rgb(0.6, 0.6, 0.6) });

const tx = 100;
let ty = height - 52;
const put = (label, value, opts = {}) => {
  page.drawText(label, { x: tx, y: ty, size: 6.5, font, color: rgb(0.45, 0.45, 0.45) });
  ty -= 11;
  page.drawText(value || '—', { x: tx, y: ty, size: opts.size ?? 9, font: opts.bold ? bold : font, color: rgb(0.08, 0.08, 0.08) });
  ty -= 12;
};
put('VISITOR', 'hgf', { size: 11, bold: true });
put('TO MEET', 'Roshini V');
put('PURPOSE', 'BUSINESS');
put('PASS NO', 'GPN/OTHER/0002', { bold: true });
put('VALID TILL', '12/10/2026, 6:00:00 pm', { size: 8 });
put('FOOD', 'YES — CANTEEN / VEGETARIAN', { bold: true });

const qrImg = await doc.embedPng(await QRCode.toBuffer('SAMPLE-QR-TOKEN-12345', { width: 280, margin: 1 }));
page.drawImage(qrImg, { x: width - 78, y: height - 132, width: 66, height: 66 });
page.drawRectangle({ x: width - 78, y: height - 148, width: 66, height: 12, color: accent });
page.drawText('FOOD YES', { x: width - 68, y: height - 144.5, size: 6.5, font: bold, color: rgb(1, 1, 1) });
page.drawText('Show this pass at reception. Check out at the gate when leaving.', { x: 14, y: 12, size: 6.5, font, color: rgb(0.45, 0.45, 0.45) });
const pdf = await doc.save();

// ---- check-in mail template ----
const rows = [
  ['Pass', 'GPN/OTHER/0002'],
  ['Valid till', '12/10/2026, 6:00:00 pm'],
  ['Food', 'YES — CANTEEN / VEGETARIAN'],
];
const rowHtml = rows.map(([k, v]) => `<tr>
  <td style="padding:8px 14px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap;border-top:1px solid #eef0f3;">${k}</td>
  <td style="padding:8px 14px;font-size:13px;color:#111827;font-weight:600;border-top:1px solid #eef0f3;">${v}</td>
</tr>`).join('');
const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f8;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
<div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(15,23,42,.08);">
  <div style="background:#0f172a;padding:16px 22px;">
    <div style="font-size:16px;font-weight:700;color:#ffffff;">${company}</div>
    <div style="font-size:11px;letter-spacing:1.5px;color:#94a3b8;text-transform:uppercase;">Visitor Gate Pass</div>
  </div>
  <div style="padding:22px;">
    <h2 style="margin:0 0 6px;font-size:18px;color:#0f172a;">You are checked in</h2>
    <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#4b5563;">Dear hgf, welcome — your visitor pass is attached as a PDF badge. Show it at reception and remember to check out at the gate when you leave.</p>
    <table style="width:100%;border-collapse:collapse;background:#fafbfc;border-radius:10px;border:1px solid #eef0f3;">${rowHtml}</table>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">Your pass badge is attached. The QR from your approval mail closes the visit at check-out.</p>
  </div>
  <div style="background:#f8fafc;border-top:1px solid #eef0f3;padding:12px 22px;font-size:11px;color:#94a3b8;">
    This is an automated message from ${company} Visitor Management — please do not reply.
  </div>
</div></body></html>`;

const info = await transport.sendMail({
  from: process.env.SMTP_FROM || process.env.MS365_MAILBOX,
  to,
  subject: 'SAMPLE — Your visitor pass — GPN/OTHER/0002',
  html,
  attachments: [{ filename: 'visitor-pass-GPN-OTHER-0002.pdf', content: Buffer.from(pdf), contentType: 'application/pdf' }],
});
console.log('Sent:', info.messageId);
