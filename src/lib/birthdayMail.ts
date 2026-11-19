/**
 * Birthday mails (2026-11-19). Every morning from 9:00 am IST, for each
 * company with a birthday today:
 *   BIRTHDAY_WISHES     to each birthday employee — their name and photo;
 *   BIRTHDAY_TODAY_ALL  to every other active employee — who has a birthday
 *                       today, with their photos (a birthday person gets it
 *                       too when someone else shares the day).
 * Wording, CC / BCC and on/off are the company's own, in Masters → Mail
 * Templates → Celebrations (renderSystemMail returns null when switched off).
 * Mails go to the official email, like the attendance mails.
 *
 * Runs once per company per day: the day is claimed in AttendanceMailLog
 * (kind BIRTHDAY, runKey = date) before anything is sent, so a restart or a
 * second server never mails twice. Disable with BIRTHDAY_MAIL_SCHEDULER=off.
 */

import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { catalogTrigger } from '@/lib/email/mail-catalog';
import { effectiveTemplate, renderSystemMail, type BlockContent } from '@/lib/email/mail-template';
import { birthdaysOn, istTodayIso, photoOf, type BirthdayPerson } from '@/lib/birthdays';

const TICK_MS = 5 * 60_000;
/** Sent from this time (IST)... */
export const BIRTHDAY_SEND_FROM_MIN = 9 * 60;
/** ...until this one; a server down all day skips that day rather than mailing at night. */
const SEND_UNTIL_MIN = 20 * 60;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** "A", "A and B", "A, B and C". Exported for tests. */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const caption = (p: BirthdayPerson) => [p.designation, p.department].filter(Boolean).join(' · ');
const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === 'P2002';
const isTableMissing = (err: unknown) => (err as { code?: string })?.code === 'P2021';

type Photo = { filename: string; content: Buffer; contentType: string; cid: string };

async function enabled(companyId: number, code: string): Promise<boolean> {
  const t = catalogTrigger(code);
  return !!t && (await effectiveTemplate(companyId, t)).isEnabled;
}

/**
 * Sends the day's birthday mails for one company:
 *   'none'  no birthday today;
 *   'off'   both mails switched off — the day is left unclaimed, in case HR
 *           turns one on later today;
 *   'done'  already sent earlier today (claimed by another tick / server);
 *   'sent'  sent now.
 */
export async function runBirthdayMails(companyId: number, iso: string = istTodayIso()): Promise<'none' | 'off' | 'done' | 'sent'> {
  const people = await birthdaysOn(companyId, iso);
  if (!people.length) return 'none';
  const [wishesOn, allOn] = await Promise.all([enabled(companyId, 'BIRTHDAY_WISHES'), enabled(companyId, 'BIRTHDAY_TODAY_ALL')]);
  if (!wishesOn && !allOn) return 'off';

  const day = new Date(`${iso}T00:00:00Z`);
  let logId: number;
  try {
    logId = (await prisma.attendanceMailLog.create({ data: { companyId, kind: 'BIRTHDAY', runKey: iso, reportFrom: day, reportTo: day } })).id;
  } catch (err) {
    if (isUniqueViolation(err)) return 'done';
    throw err;
  }

  // Each birthday person's photo, attached inline once per mail that shows it.
  const photos = new Map<number, Photo>();
  for (const p of people) {
    if (!p.hasPhoto) continue;
    const ph = await photoOf(p.id).catch(() => null);
    // Very large photos are left out (initials instead) so a mail to everyone stays light.
    if (ph && ph.content.length <= 1_500_000) {
      const ext = ph.contentType.includes('png') ? 'png' : ph.contentType.includes('webp') ? 'webp' : 'jpg';
      photos.set(p.id, { filename: `${p.code || p.id}.${ext}`, content: ph.content, contentType: ph.contentType, cid: `bday-${p.id}` });
    }
  }
  const block = (list: BirthdayPerson[]): { blocks: BlockContent; attachments: Photo[] } => ({
    blocks: { photos: list.map((p) => ({ src: photos.has(p.id) ? `cid:bday-${p.id}` : null, name: p.name, caption: caption(p) })) },
    attachments: list.flatMap((p) => (photos.has(p.id) ? [photos.get(p.id)!] : [])),
  });

  let sent = 0, failed = 0, noEmail = 0;
  let error: string | null = null;
  // The template's CC / BCC get one copy per mail type, not one per recipient
  // (as Mail Templates promises) — the first send of each code carries them.
  const copied = new Set<string>();
  const send = async (to: string, code: string, vars: Record<string, string>, list: BirthdayPerson[]) => {
    const b = block(list);
    const mail = await renderSystemMail(companyId, code, vars, b.blocks);
    if (!mail) return;
    const withCopy = !copied.has(code);
    const r = await sendEmail({
      companyId, to, subject: mail.subject, text: mail.text, html: mail.html,
      attachments: [...mail.attachments, ...b.attachments],
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      ...(withCopy && mail.cc ? { cc: mail.cc } : {}),
      ...(withCopy && mail.bcc ? { bcc: mail.bcc } : {}),
    });
    if (r.ok && (mail.cc || mail.bcc)) copied.add(code);
    if (r.ok) sent++;
    else { failed++; error ??= r.error; }
  };

  try {
    if (wishesOn) {
      for (const p of people) {
        if (!p.officeEmail || !EMAIL.test(p.officeEmail)) { noEmail++; continue; }
        await send(p.officeEmail, 'BIRTHDAY_WISHES', {
          EmployeeName: p.name, FirstName: p.firstName, Designation: p.designation ?? '', Department: p.department ?? '',
        }, [p]);
      }
    }
    if (allOn) {
      const everyone = await prisma.employee.findMany({
        where: { companyId, deletedAt: null, isActive: true },
        select: { id: true, firstName: true, officeEmail: true },
      });
      for (const r of everyone) {
        const others = people.filter((p) => p.id !== r.id);
        if (!others.length) continue;
        const to = r.officeEmail?.trim();
        if (!to || !EMAIL.test(to)) { noEmail++; continue; }
        await send(to, 'BIRTHDAY_TODAY_ALL', {
          RecipientName: r.firstName, BirthdayNames: joinNames(others.map((p) => p.name)), BirthdayCount: String(others.length),
        }, others);
      }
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
      error: error ? error.slice(0, 500) : null, finishedAt: new Date(),
    },
  });
  console.log(`[birthday-mail] company ${companyId} ${iso}: ${people.length} birthday(s), ${sent} sent, ${failed} failed, ${noEmail} without email`);
  return 'sent';
}

interface State { timer: NodeJS.Timeout | null; running: boolean; warned?: boolean; checked: Map<number, string> }
const g = globalThis as unknown as { __birthdayMailScheduler?: State };

async function tick(state: State) {
  if (state.running) return;
  const ist = new Date(Date.now() + 330 * 60_000);
  const nowMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (nowMin < BIRTHDAY_SEND_FROM_MIN || nowMin > SEND_UNTIL_MIN) return;
  const iso = ist.toISOString().slice(0, 10);
  state.running = true;
  try {
    const companies = await prisma.company.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true } });
    for (const c of companies) {
      // A company already handled today (sent, or no birthday) isn't looked at again until tomorrow.
      if (state.checked.get(c.id) === iso) continue;
      try {
        const result = await runBirthdayMails(c.id, iso);
        // Both mails off: keep checking (HR may switch one on later today).
        if (result !== 'off') state.checked.set(c.id, iso);
      } catch (err) {
        if (isTableMissing(err)) {
          if (!state.warned) console.warn('[birthday-mail] AttendanceMailLog table missing — apply migration 20261111200000_attendance_mail; no birthday mails until then');
          state.warned = true;
          return;
        }
        console.error(`[birthday-mail] company ${c.id} failed`, err);
      }
    }
  } catch (err) {
    console.error('[birthday-mail] tick crashed', err);
  } finally {
    state.running = false;
  }
}

export function startBirthdayMailScheduler(): void {
  if (g.__birthdayMailScheduler) return;
  if (process.env.BIRTHDAY_MAIL_SCHEDULER === 'off') {
    console.log('[birthday-mail] scheduler disabled by BIRTHDAY_MAIL_SCHEDULER=off');
    return;
  }
  const state: State = { timer: null, running: false, checked: new Map() };
  g.__birthdayMailScheduler = state;
  state.timer = setInterval(() => void tick(state), TICK_MS);
  state.timer.unref?.();
  setTimeout(() => void tick(state), 60_000).unref?.();
  console.log('[birthday-mail] scheduler started: from 9:00 am IST daily, per Masters → Mail Templates → Celebrations');
}
