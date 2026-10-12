/**
 * Branded HTML mail for visitor events — the QR pass on approval and the
 * check-in notice. Table-based so Outlook/Gmail render it the same.
 */

interface MailRow { label: string; value: string }

export function visitorMailHtml(opts: {
  companyName: string;
  heading: string;
  greeting: string;
  intro: string;
  rows: MailRow[];
  qrCid?: string;
  footer: string;
}): string {
  const rowHtml = opts.rows
    .map(
      (r) => `<tr>
        <td style="padding:8px 14px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap;border-top:1px solid #eef0f3;">${r.label}</td>
        <td style="padding:8px 14px;font-size:13px;color:#111827;font-weight:600;border-top:1px solid #eef0f3;">${r.value}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f8;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
  <div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(15,23,42,.08);">
    <div style="background:#0f172a;padding:16px 22px;">
      <div style="font-size:16px;font-weight:700;color:#ffffff;">${opts.companyName}</div>
      <div style="font-size:11px;letter-spacing:1.5px;color:#94a3b8;text-transform:uppercase;">Visitor Gate Pass</div>
    </div>
    <div style="padding:22px;">
      <h2 style="margin:0 0 6px;font-size:18px;color:#0f172a;">${opts.heading}</h2>
      <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#4b5563;">${opts.greeting} ${opts.intro}</p>
      ${opts.qrCid ? `
      <div style="text-align:center;margin:6px 0 16px;">
        <img src="cid:${opts.qrCid}" alt="QR pass" width="180" style="border:1px solid #e5e7eb;border-radius:10px;padding:8px;" />
        <div style="margin-top:8px;font-size:11px;color:#6b7280;">Present this QR at the gate — valid for one check-in and one check-out.</div>
      </div>` : ''}
      <table style="width:100%;border-collapse:collapse;background:#fafbfc;border-radius:10px;border:1px solid #eef0f3;">
        ${rowHtml}
      </table>
      <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">${opts.footer}</p>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #eef0f3;padding:12px 22px;font-size:11px;color:#94a3b8;">
      This is an automated message from ${opts.companyName} Visitor Management — please do not reply.
    </div>
  </div>
</body></html>`;
}

/** Food line shown in the pass mails + badge — "Food: YES — Canteen · Lunch". */
export function foodLine(foodRequired: boolean, foodCategory?: string | null, foodType?: string | null): string {
  if (!foodRequired) return 'NO';
  const parts = [foodCategory, foodType].filter(Boolean);
  return parts.length ? `YES — ${parts.join(' · ')}` : 'YES';
}
