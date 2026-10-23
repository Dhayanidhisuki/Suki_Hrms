// Send a SAMPLE visitor-pass mail (the branded template) to a given address.
// Uses the same provider resolution as the app — SMTP_* from .env, with the
// MS365 XOAUTH2 vars as fallback — so what you get is what visitors get.
// Run: node scripts/test-visitor-mail.mjs <email>
import { readFileSync } from 'fs';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';

// ---- load .env ----
for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const to = process.argv[2];
if (!to || !to.includes('@')) { console.error('Usage: node scripts/test-visitor-mail.mjs <email>'); process.exit(1); }

// Same resolution as src/lib/email/mailConfig.ts: SMTP_* from the env, else
// MS365_* XOAUTH2 when those vars are present.
async function buildTransport() {
  const e = process.env;
  if (e.SMTP_HOST) {
    return nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: Number(e.SMTP_PORT || 587),
      secure: e.SMTP_SECURE === 'true',
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD || '' } : undefined,
    });
  }
  if (e.MS365_TENANT_ID && e.MS365_CLIENT_ID && e.MS365_CLIENT_SECRET) {
    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${e.MS365_TENANT_ID}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: e.MS365_CLIENT_ID,
          client_secret: e.MS365_CLIENT_SECRET,
          scope: 'https://outlook.office365.com/.default',
        }),
      },
    );
    const token = await tokenRes.json();
    if (!token.access_token) { console.error('Token fetch failed:', token); process.exit(1); }
    return nodemailer.createTransport({
      host: 'smtp.office365.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { type: 'OAuth2', user: e.MS365_MAILBOX || e.SMTP_FROM, accessToken: token.access_token },
    });
  }
  console.error('No mail provider in .env — set SMTP_* (or MS365_*) first.');
  process.exit(1);
}

const transport = await buildTransport();

// ---- same branded template as src/lib/visitor-mail.ts ----
const company = 'Suki Software Solutions Pvt Ltd';
const rows = [
  ['Visitor', 'hgf'],
  ['Pass No', 'GPN/OTHER/0002'],
  ['To meet', 'Roshini V'],
  ['Date', '12 Oct 2026'],
  ['Purpose', 'BUSINESS'],
  ['Food', 'YES — CANTEEN / VEGETARIAN'],
  ['Valid', '12/10/2026, 9:00 am to 12/10/2026, 6:00 pm'],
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
    <h2 style="margin:0 0 6px;font-size:18px;color:#0f172a;">Visit Approved</h2>
    <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#4b5563;">Dear hgf, your visit has been approved. Present the QR below at the gate — it allows one check-in and one check-out.</p>
    <div style="text-align:center;margin:6px 0 16px;">
      <img src="cid:qr" alt="QR pass" width="180" style="border:1px solid #e5e7eb;border-radius:10px;padding:8px;" />
      <div style="margin-top:8px;font-size:11px;color:#6b7280;">Present this QR at the gate — valid for one check-in and one check-out.</div>
    </div>
    <table style="width:100%;border-collapse:collapse;background:#fafbfc;border-radius:10px;border:1px solid #eef0f3;">${rowHtml}</table>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">Check out at the gate when you leave — the same QR closes the visit.</p>
  </div>
  <div style="background:#f8fafc;border-top:1px solid #eef0f3;padding:12px 22px;font-size:11px;color:#94a3b8;">
    This is an automated message from ${company} Visitor Management — please do not reply.
  </div>
</div></body></html>`;

const qrPng = await QRCode.toBuffer('SAMPLE-QR-TOKEN-12345', { width: 320, margin: 2 });
const info = await transport.sendMail({
  from: process.env.SMTP_FROM || process.env.MS365_MAILBOX,
  to,
  subject: 'SAMPLE — Your visit is approved — GPN/OTHER/0002',
  html,
  attachments: [{ filename: 'qr.png', content: qrPng, contentType: 'image/png', cid: 'qr' }],
});
console.log('Sent:', info.messageId);
