/**
 * Checkout reminder (security-desk flow): a visitor still CHECKED_IN whose
 * planned out-time is checkoutReminderMinutes away gets one email nudging
 * them to show the QR at the gate for check-out. Fires once per visit via
 * checkoutReminderSentAt, same claim-first pattern as the overdue scanner.
 */

import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { brandedMail } from '@/lib/email/branding';
import { logVisitorAudit } from '@/lib/visitor-audit';

const INTERVAL_MS = 5 * 60 * 1000; // 5 min — reminder windows are tight

/** visitDate (a Date) + plannedOutTime ("HH:mm") → the planned checkout instant. */
function plannedOutAt(pass: { visitDate: Date; plannedOutTime: string | null }): Date | null {
  if (!pass.plannedOutTime) return null;
  const [h, m] = pass.plannedOutTime.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const d = new Date(pass.visitDate);
  d.setHours(h, m, 0, 0);
  return d;
}

export async function runCheckoutReminderScan(): Promise<{ reminded: number }> {
  const now = new Date();
  const due = await prisma.visitorGatePass.findMany({
    where: {
      deletedAt: null,
      status: 'CHECKED_IN',
      plannedOutTime: { not: null },
      checkoutReminderSentAt: null,
      email: { not: null },
    },
    select: {
      id: true, companyId: true, gatePassNo: true, visitorName: true,
      email: true, visitDate: true, plannedOutTime: true, validTo: true,
    },
    take: 200,
  });

  // Reminder lead time is per-company; cache the config lookups per run.
  const cfgCache = new Map<number, number>();
  const reminderMinutes = async (companyId: number) => {
    const cached = cfgCache.get(companyId);
    if (cached !== undefined) return cached;
    const cfg = await prisma.visitorGateConfig.findUnique({
      where: { companyId },
      select: { checkoutReminderMinutes: true },
    });
    const mins = cfg?.checkoutReminderMinutes ?? 30;
    cfgCache.set(companyId, mins);
    return mins;
  };

  let reminded = 0;
  for (const pass of due) {
    const outAt = plannedOutAt(pass);
    if (!outAt) continue;
    const lead = await reminderMinutes(pass.companyId);
    if (lead <= 0) continue;
    const remindAt = new Date(outAt.getTime() - lead * 60 * 1000);
    // Fire inside [remindAt, validTo] — past the pass's own validity there's
    // nothing left to remind about (the overdue scanner owns that case).
    if (now < remindAt || now > pass.validTo) continue;

    const claimed = await prisma.visitorGatePass.updateMany({
      where: { id: pass.id, checkoutReminderSentAt: null },
      data: { checkoutReminderSentAt: now },
    });
    if (claimed.count === 0) continue;

    const mail = await brandedMail(pass.companyId, {
      heading: 'Check-out Reminder',
      body: `Dear ${pass.visitorName},\n\nYour visit's planned check-out time is ${pass.plannedOutTime}. Please show your QR pass at the security gate to check out.\n\nPass: ${pass.gatePassNo}\nCheck out by: ${pass.plannedOutTime}`,
    });
    await sendEmail({
      to: pass.email!,
      subject: `Reminder — please check out by ${pass.plannedOutTime} (${pass.gatePassNo})`,
      text: mail.text,
      html: mail.html,
      attachments: mail.attachments,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    }).then((r) => {
      if (!r.ok) console.error('[visitor-reminder] send failed for pass', pass.id, r.error);
    });

    logVisitorAudit(pass.companyId, 'VISITOR', pass.id, 'CHECKOUT_REMINDER_SENT', null,
      `Reminder mailed to ${pass.email} for planned out ${pass.plannedOutTime}`);
    reminded++;
  }

  return { reminded };
}

export function startCheckoutReminderScheduler() {
  const g = globalThis as unknown as { __visitorReminderStarted?: boolean };
  if (g.__visitorReminderStarted) return;
  g.__visitorReminderStarted = true;

  const tick = () => runCheckoutReminderScan().catch(() => {});
  setTimeout(tick, 90_000); // settle after boot, behind the overdue scanner
  setInterval(tick, INTERVAL_MS);
  console.log('[visitor-reminder] scheduler started: every 5min');
}
