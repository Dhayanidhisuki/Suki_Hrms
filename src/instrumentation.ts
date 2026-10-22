/**
 * Next.js server-start hook (runs once per server instance, before it
 * serves requests). Starts the in-process schedulers — Node runtime only;
 * these modules pull in Prisma, so they must never be evaluated in the edge
 * runtime. Each start function is guarded on globalThis so dev HMR never
 * starts a second timer.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startBiometricScheduler } = await import('./lib/biometricScheduler');
  startBiometricScheduler();

  const { startNotificationDispatcher } = await import('./lib/platform/notification/dispatcher');
  startNotificationDispatcher();

  const { startDocumentExpiryScheduler } = await import('./lib/platform/document/expiry');
  startDocumentExpiryScheduler();

  const { startEscalationScheduler } = await import('./lib/platform/workflow/escalation');
  startEscalationScheduler();

  const { startLearningScheduler } = await import('./lib/learning/scheduler');
  startLearningScheduler();

  const { startVisitorOverdueScheduler } = await import('./lib/visitorOverdue');
  startVisitorOverdueScheduler();

  const { startCheckoutReminderScheduler } = await import('./lib/visitorCheckoutReminder');
  startCheckoutReminderScheduler();

  // Real email for the notification engine when a provider is configured
  // (MS365 XOAUTH2 or classic SMTP); otherwise it keeps logging to console.
  const { isMailConfigured } = await import('./lib/email/mailTransport');
  if (isMailConfigured()) {
    const { setTransport } = await import('./lib/platform/notification/transport');
    const { smtpTransport } = await import('./lib/email/smtpTransport');
    setTransport('EMAIL', smtpTransport);
    console.log('[notification] EMAIL transport →', process.env.MS365_TENANT_ID ? 'MS365 XOAUTH2' : `SMTP ${process.env.SMTP_HOST}`);
  }

  const { startAnnouncementScheduler } = await import('./lib/platform/announcement/scheduler');
  startAnnouncementScheduler();

  // Monthly leave credit (and the lapse / lapsed-leave payout that goes with
  // it) runs by itself — HR only needs the manual button for a catch-up.
  const { startLeaveCreditScheduler } = await import('./lib/leaveCreditScheduler');
  startLeaveCreditScheduler();
}
