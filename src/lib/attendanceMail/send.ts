/**
 * Runs one automatic attendance mail for a company: works out the report
 * window, builds the figures (report.ts), renders each mail (templates.ts)
 * inside the company's branding, sends it and records the run in
 * AttendanceMailLog. Used by the scheduler (scheduler.ts) and by the
 * page's "Send test" / "Preview" buttons.
 *
 * Kinds:
 *   EMP_DAILY — one mail per employee with an email address;
 *   HR_DAILY  — one summary to each HR / admin recipient;
 *   WEEKLY    — employee weekly mails, the HR weekly summary and/or one
 *               summary per reporting manager, as the schedule says.
 */

import ExcelJS from 'exceljs';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { brandedMail, getMailBrand, previewBrand } from '@/lib/email/branding';
import { brandShell } from '@/lib/email/layout';
import { addDays, buildAttendanceRange, fmtMinutes, istToday, isoDate, totalsOf, type RangeReport } from './report';
import { employeeDailyMail, employeeWeeklyMail, hrDailyMail, hrWeeklyMail, type MailBody } from './templates';
import { loadExtra, runKeyFor } from './extra';

export type MailKind = 'EMP_DAILY' | 'HR_DAILY' | 'WEEKLY';
export const MAIL_KINDS: MailKind[] = ['EMP_DAILY', 'HR_DAILY', 'WEEKLY'];

export type Schedule = Awaited<ReturnType<typeof loadSchedule>>;

export const SCHEDULE_DEFAULTS = {
  employeeDailyEnabled: false,
  employeeDailyTime: '21:15',
  employeeDailyFor: 'TODAY',
  employeeDailyDays: '1,2,3,4,5,6',
  skipNonWorkingDays: true,
  hrDailyEnabled: false,
  hrDailyTime: '10:30',
  hrDailyFor: 'TODAY',
  hrDailyDays: '1,2,3,4,5,6',
  hrRoleIds: null as string | null,
  hrExtraEmails: null as string | null,
  hrAttachExcel: true,
  weeklyEnabled: false,
  weekStartDay: 1,
  weeklySendDay: 6,
  weeklyTime: '18:00',
  weeklyToEmployees: true,
  weeklyToHr: true,
  weeklyToManagers: false,
};

/** Prisma P2021: the table isn't in this database yet (migration 20261111200000_attendance_mail not applied). */
export const isTableMissing = (err: unknown) => (err as { code?: string })?.code === 'P2021';

export async function loadSchedule(companyId: number) {
  let row = null;
  try {
    row = await prisma.attendanceMailSchedule.findUnique({ where: { companyId } });
  } catch (err) {
    if (!isTableMissing(err)) throw err;
  }
  return { ...SCHEDULE_DEFAULTS, ...(row ?? {}), companyId };
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
export const splitList = (s: string | null | undefined) => (s ?? '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
export const isEmail = (s: string) => EMAIL.test(s);

/**
 * HR / admin recipients for the summary: every active user holding a chosen
 * role, at their OFFICIAL email — the office email on their employee record
 * (HR and admins are employees too, and also get their own daily mail there).
 * A login that isn't linked to any employee (a pure admin account) uses its
 * login email. A linked employee with no office email is left out and listed
 * in `missing`, so the page can say who needs one. Plus the extra addresses.
 */
export async function hrRecipientsDetailed(companyId: number, s: Pick<Schedule, 'hrRoleIds' | 'hrExtraEmails'>) {
  const roleIds = splitList(s.hrRoleIds).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const users = roleIds.length
    ? await prisma.user.findMany({
        where: { companyId, roleId: { in: roleIds }, isActive: true, deletedAt: null },
        select: { email: true, employee: { select: { firstName: true, lastName: true, officeEmail: true, deletedAt: true, isActive: true } } },
      })
    : [];
  const emails: string[] = [];
  const missing: string[] = [];
  for (const u of users) {
    const emp = u.employee && !u.employee.deletedAt && u.employee.isActive ? u.employee : null;
    if (!u.employee) emails.push(u.email);
    else if (emp?.officeEmail?.trim()) emails.push(emp.officeEmail.trim());
    else if (emp) missing.push(`${emp.firstName} ${emp.lastName}`.trim());
  }
  emails.push(...splitList(s.hrExtraEmails));
  const clean = emails.map((e) => e.trim().toLowerCase()).filter(isEmail);
  return { emails: [...new Set(clean)], missing };
}

export async function hrRecipients(companyId: number, s: Pick<Schedule, 'hrRoleIds' | 'hrExtraEmails'>): Promise<string[]> {
  return (await hrRecipientsDetailed(companyId, s)).emails;
}

/** The dates a run covers, for a mail sent on `sendDate` (UTC-midnight IST date). */
export function reportWindow(kind: MailKind, s: Schedule, sendDate: Date): { from: Date; to: Date } {
  if (kind === 'WEEKLY') {
    const back = (sendDate.getUTCDay() - s.weekStartDay + 7) % 7;
    // Sent on the week's first day → the week that just ended; otherwise the week in progress.
    const start = back === 0 ? addDays(sendDate, -7) : addDays(sendDate, -back);
    return { from: start, to: addDays(start, 6) };
  }
  const forWhich = kind === 'EMP_DAILY' ? s.employeeDailyFor : s.hrDailyFor;
  const d = forWhich === 'YESTERDAY' ? addDays(sendDate, -1) : sendDate;
  return { from: d, to: d };
}

const nowLabel = () => {
  const ist = new Date(Date.now() + 330 * 60_000);
  const h = ist.getUTCHours();
  return `${((h + 11) % 12) + 1}:${String(ist.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'} on ${ist.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
};

/* ─────────────────────────── Excel attachments ─────────────────────────── */

async function workbook(report: RangeReport, weekly: boolean): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(weekly ? 'Week' : 'Attendance');
  ws.columns = [
    ...(weekly ? [{ header: 'Date', key: 'date', width: 12 }] : []),
    { header: 'Emp ID', key: 'code', width: 12 },
    { header: 'Name', key: 'name', width: 26 },
    { header: 'Department', key: 'dept', width: 20 },
    { header: 'Manager', key: 'mgr', width: 22 },
    { header: 'Status', key: 'status', width: 26 },
    { header: 'Shift', key: 'shift', width: 24 },
    { header: 'In', key: 'in', width: 8 },
    { header: 'Out', key: 'out', width: 8 },
    { header: 'Worked', key: 'worked', width: 10 },
    { header: 'Late (min)', key: 'late', width: 10 },
    { header: 'Early out (min)', key: 'early', width: 14 },
    { header: 'OT payable (min)', key: 'ot', width: 16 },
    { header: 'LOM (min)', key: 'lom', width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const e of report.employees) {
    for (const d of report.cells.get(e.id) ?? []) {
      if (d.category === 'FUTURE') continue;
      ws.addRow({
        date: d.date, code: e.code, name: e.name, dept: e.department ?? '', mgr: e.managerName ?? '', status: d.label, shift: d.shift ?? '',
        in: d.inTime ?? '', out: d.outTime ?? '', worked: fmtMinutes(d.workedMinutes), late: d.lateMinutes, early: d.earlyOutMinutes, ot: d.otPayableMinutes, lom: d.lomMinutes,
      });
    }
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ───────────────────────────── Building mails ───────────────────────────── */

interface Outgoing {
  to: string;
  body: MailBody;
  attachment?: { filename: string; content: Buffer };
}

/**
 * The company name the mail body uses — the same branding the header and
 * footer come from (Masters → Mail Templates → Branding, per company):
 * the footer name the admin saved, else the company's own name.
 */
async function companyName(companyId: number): Promise<string> {
  const brand = await getMailBrand(companyId);
  return brand.footer?.name || brand.companyName || 'Company';
}

/**
 * Every mail one run would send. `onlyEmployeeId` narrows employee mails to
 * one person (test / preview); `noEmail` counts employees left out for want
 * of an address.
 */
export async function buildRun(companyId: number, kind: MailKind, s: Schedule, sendDate: Date, opts: { onlyEmployeeId?: number; skipEmployeeIds?: Set<number> } = {}) {
  const { from, to } = reportWindow(kind, s, sendDate);
  const out: Outgoing[] = [];
  let noEmail = 0;
  const sentAt = nowLabel();

  if (kind === 'EMP_DAILY') {
    const monthStart = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
    const report = await buildAttendanceRange(companyId, monthStart, to, opts.onlyEmployeeId ? { employeeIds: [opts.onlyEmployeeId] } : {});
    for (const e of report.employees) {
      // Rotational-shift employees get their mail after each punch instead (punchMail.ts).
      if (opts.skipEmployeeIds?.has(e.id)) continue;
      const cells = report.cells.get(e.id) ?? [];
      const day = cells[cells.length - 1];
      if (!day) continue;
      if (!opts.onlyEmployeeId && (day.category === 'NOT_STARTED' || (s.skipNonWorkingDays && (day.category === 'WEEKLY_OFF' || day.category === 'HOLIDAY')))) continue;
      if (!e.email || !isEmail(e.email)) { noEmail++; if (!opts.onlyEmployeeId) continue; }
      out.push({ to: e.email ?? '', body: employeeDailyMail(e, day, totalsOf(cells), sentAt) });
    }
  } else if (kind === 'HR_DAILY') {
    const report = await buildAttendanceRange(companyId, from, to);
    const body = hrDailyMail(report, await companyName(companyId), sentAt, s.hrAttachExcel);
    const attachment = s.hrAttachExcel ? { filename: `attendance-${isoDate(from)}.xlsx`, content: await workbook(report, false) } : undefined;
    for (const r of await hrRecipients(companyId, s)) out.push({ to: r, body, attachment });
  } else {
    const report = await buildAttendanceRange(companyId, from, to);
    if (s.weeklyToEmployees) {
      for (const e of report.employees) {
        if (opts.onlyEmployeeId && e.id !== opts.onlyEmployeeId) continue;
        if (!e.email || !isEmail(e.email)) { noEmail++; if (!opts.onlyEmployeeId) continue; }
        out.push({ to: e.email ?? '', body: employeeWeeklyMail(e, report.cells.get(e.id) ?? [], report.from, report.to) });
      }
    }
    if (s.weeklyToHr) {
      const body = hrWeeklyMail(report, await companyName(companyId), s.hrAttachExcel);
      const attachment = s.hrAttachExcel ? { filename: `attendance-week-${report.from}.xlsx`, content: await workbook(report, true) } : undefined;
      for (const r of await hrRecipients(companyId, s)) out.push({ to: r, body, attachment });
    }
    if (s.weeklyToManagers) {
      const byManager = new Map<number, typeof report.employees>();
      for (const e of report.employees) if (e.managerId) byManager.set(e.managerId, [...(byManager.get(e.managerId) ?? []), e]);
      for (const [managerId, team] of byManager) {
        const mgr = report.employees.find((e) => e.id === managerId);
        if (!mgr?.email || !isEmail(mgr.email)) continue;
        out.push({ to: mgr.email, body: hrWeeklyMail({ ...report, employees: team }, `${mgr.name}'s team`, false) });
      }
    }
  }
  return { from, to, out, noEmail };
}

export async function deliver(companyId: number, m: Outgoing, toOverride?: string) {
  const mail = await brandedMail(companyId, { heading: m.body.heading, html: m.body.html, text: m.body.text });
  return sendEmail({
    to: toOverride ?? m.to,
    subject: toOverride ? `[Test] ${m.body.subject}` : m.body.subject,
    text: mail.text,
    html: mail.html,
    attachments: [...mail.attachments, ...(m.attachment ? [{ ...m.attachment, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }] : [])],
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
  });
}

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === 'P2002';

/**
 * A scheduled run. Claims (companyId, kind, send date) in AttendanceMailLog
 * first — if another instance or an earlier tick already claimed it, nothing
 * is sent. Returns false when the slot was already taken.
 */
export async function runScheduled(companyId: number, kind: MailKind, sendDate: Date, slot: 1 | 2 = 1): Promise<boolean> {
  const s = await loadSchedule(companyId);
  const win = reportWindow(kind, s, sendDate);
  // Slot 2 = the optional second daily time (AttendanceMailExtra), claimed under its own key.
  const runKey = runKeyFor(isoDate(sendDate), slot);
  let logId: number;
  try {
    const log = await prisma.attendanceMailLog.create({
      data: { companyId, kind, runKey, reportFrom: win.from, reportTo: win.to },
    });
    logId = log.id;
  } catch (err) {
    if (isUniqueViolation(err)) return false;
    throw err;
  }

  let sent = 0, failed = 0, noEmail = 0;
  let error: string | null = null;
  try {
    const extra = kind === 'EMP_DAILY' ? await loadExtra(companyId) : null;
    const skipEmployeeIds = extra?.rotationalPunchEnabled ? await rotationalEmployeeIds(companyId) : undefined;
    const run = await buildRun(companyId, kind, s, sendDate, { skipEmployeeIds });
    noEmail = run.noEmail;
    for (const m of run.out) {
      const r = await deliver(companyId, m);
      if (r.ok) sent++;
      else { failed++; error ??= r.error; }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    failed++;
  }
  await prisma.attendanceMailLog.update({
    where: { id: logId },
    data: {
      status: failed === 0 ? 'SENT' : sent > 0 ? 'PARTIAL' : 'FAILED',
      sentCount: sent, failedCount: failed, noEmailCount: noEmail,
      error: error ? error.slice(0, 500) : null,
      finishedAt: new Date(),
    },
  });
  console.log(`[attendance-mail] company ${companyId} ${kind} ${runKey}: ${sent} sent, ${failed} failed, ${noEmail} without email`);
  return true;
}

/** Active employees on a rotational shift (current job profile), for the after-punch mails. */
export async function rotationalEmployeeIds(companyId: number): Promise<Set<number>> {
  const rows = await prisma.jobInfo.findMany({
    where: { effectiveTo: null, shiftAssignmentType: 'ROTATIONAL', employee: { companyId, deletedAt: null, isActive: true } },
    select: { employeeId: true },
  });
  return new Set(rows.map((r) => r.employeeId));
}

/** The employee a test / preview uses: the signed-in user's own record, else the first one with a punch. */
async function sampleEmployeeId(companyId: number, userId: number | null, date: Date): Promise<number | undefined> {
  if (userId) {
    const own = await prisma.employee.findFirst({ where: { userId, companyId, deletedAt: null }, select: { id: true } });
    if (own) return own.id;
  }
  const punched = await prisma.dailyAttendance.findFirst({
    where: { date, inTime: { not: null }, employee: { companyId, deletedAt: null, isActive: true } },
    select: { employeeId: true },
  });
  if (punched) return punched.employeeId;
  const any = await prisma.employee.findFirst({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true } });
  return any?.id;
}

/**
 * One sample of each mail the run would send, rendered for the page's preview
 * (logo inline, nothing sent). For WEEKLY: the employee mail and the HR summary.
 */
export async function previewRun(companyId: number, kind: MailKind, userId: number | null, draft?: Partial<Schedule>) {
  const s = { ...(await loadSchedule(companyId)), ...(draft ?? {}) } as Schedule;
  const sendDate = istToday();
  const empId = kind === 'HR_DAILY' ? undefined : await sampleEmployeeId(companyId, userId, reportWindow(kind, s, sendDate).to);
  const sample: Schedule = kind === 'WEEKLY'
    ? { ...s, weeklyToEmployees: true, weeklyToHr: true, weeklyToManagers: false, hrExtraEmails: 'preview@example.com', hrRoleIds: null }
    : kind === 'HR_DAILY' ? { ...s, hrExtraEmails: 'preview@example.com', hrRoleIds: null } : s;
  const run = await buildRun(companyId, kind, sample, sendDate, { onlyEmployeeId: empId });
  const brand = previewBrand(await getMailBrand(companyId));
  const seen = new Set<string>();
  const mails = run.out
    .filter((m) => (seen.has(m.body.heading) ? false : (seen.add(m.body.heading), true)))
    .map((m) => ({ subject: m.body.subject, html: brandShell(brand, m.body.heading, m.body.html), hasAttachment: !!m.attachment }));
  return { from: isoDate(run.from), to: isoDate(run.to), mails };
}

/** Sends one sample of each mail to `to` only, and records it as a test run. */
export async function sendTest(companyId: number, kind: MailKind, to: string, userId: number | null) {
  const s = await loadSchedule(companyId);
  const sendDate = istToday();
  const empId = kind === 'HR_DAILY' ? undefined : await sampleEmployeeId(companyId, userId, reportWindow(kind, s, sendDate).to);
  const sample: Schedule = { ...s, hrExtraEmails: to, hrRoleIds: null, ...(kind === 'WEEKLY' ? { weeklyToEmployees: true, weeklyToHr: true, weeklyToManagers: false } : {}) };
  const run = await buildRun(companyId, kind, sample, sendDate, { onlyEmployeeId: empId });
  const seen = new Set<string>();
  const picks = run.out.filter((m) => (seen.has(m.body.heading) ? false : (seen.add(m.body.heading), true)));

  let sent = 0, failed = 0;
  let error: string | null = null;
  for (const m of picks) {
    const r = await deliver(companyId, m, to);
    if (r.ok) sent++;
    else { failed++; error ??= r.error; }
  }
  await prisma.attendanceMailLog.create({
    data: {
      companyId, kind, runKey: `TEST-${Date.now()}`, reportFrom: run.from, reportTo: run.to, isTest: true,
      status: failed === 0 ? 'SENT' : sent ? 'PARTIAL' : 'FAILED', sentCount: sent, failedCount: failed,
      error: error ? error.slice(0, 500) : null, finishedAt: new Date(),
    },
  }).catch((err) => { if (!isTableMissing(err)) throw err; });
  return { sent, failed, error };
}
