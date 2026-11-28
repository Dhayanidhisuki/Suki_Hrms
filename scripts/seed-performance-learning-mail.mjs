/**
 * Default mail + in-app wording for the Performance events and the new
 * Learning (e-learning) events — the ones raised by src/lib/performance/notify.ts
 * and src/lib/learning/courseNotify.ts. The wording itself is in
 * scripts/lib/performance-learning-mail-wording.mjs.
 *
 *   node scripts/seed-performance-learning-mail.mjs                 dry run: lists what it would do
 *   node scripts/seed-performance-learning-mail.mjs --apply         writes, every company
 *   node scripts/seed-performance-learning-mail.mjs --apply --company=1   one company (id or code)
 *   node scripts/seed-performance-learning-mail.mjs --apply --only=CODE,CODE   only these events
 *
 * Safe to re-run and never overwrites a company's own choices:
 *  - an event row that does not exist is created switched on (in-app + email);
 *  - an event row that exists but has no wording yet (registered "off" by the
 *    app) is filled in and switched on;
 *  - an event that already has wording is left exactly as it is (wording,
 *    recipients and on/off), and so is any existing template.
 * Each mail can be edited or switched off afterwards in Masters → Mail Templates.
 *
 * NOTE: once applied, these mails really go out from that database (to the
 * employees' official / login email). Run it on a database whose people should
 * receive them.
 */

import { readFileSync } from 'node:fs';
import { EVENTS } from './lib/performance-learning-mail-wording.mjs';

for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, '');
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const APPLY = process.argv.includes('--apply');
const companyArg = process.argv.find((a) => a.startsWith('--company='))?.slice('--company='.length) ?? null;
const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length) ?? null;
const ONLY = onlyArg ? new Set(onlyArg.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean)) : null;
const SELECTED = ONLY ? EVENTS.filter((e) => ONLY.has(e.code)) : EVENTS;
if (ONLY && SELECTED.length !== ONLY.size) {
  console.error(`Unknown event code(s) in --only: ${[...ONLY].filter((c) => !EVENTS.some((e) => e.code === c)).join(', ')}`);
  process.exit(1);
}

const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient();

const EFFECTIVE_FROM = new Date(Date.UTC(2026, 0, 1));

function toHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<p>' + esc(text).split('\n\n').map((p) => p.replace(/\n/g, '<br>')).join('</p><p>') + '</p>';
}

try {
  const companies = await prisma.company.findMany({
    where: {
      deletedAt: null,
      ...(companyArg ? (/^\d+$/.test(companyArg) ? { id: Number(companyArg) } : { code: companyArg }) : {}),
    },
    select: { id: true, code: true },
  });
  if (companies.length === 0) throw new Error(`No company matches ${companyArg}`);
  console.log(`${APPLY ? 'APPLYING' : 'DRY RUN (add --apply to write)'} — ${SELECTED.length} events × ${companies.length} company(ies)\n`);

  for (const company of companies) {
    const counts = { created: 0, filled: 0, kept: 0 };
    for (const e of SELECTED) {
      const event = await prisma.notificationEvent.findFirst({ where: { companyId: company.id, code: e.code } });
      const hasWording = (await prisma.notificationTemplate.count({ where: { companyId: company.id, eventCode: e.code } })) > 0;
      if (event && hasWording) { counts.kept++; continue; } // the company's own — never touched

      const eventData = {
        name: e.name, moduleCode: e.moduleCode, category: e.category, defaultPriority: 'NORMAL',
        defaultRecipients: e.recipients || null,
        contextSchemaJson: JSON.stringify({ optional: e.optional }),
        inAppEnabled: true, emailEnabled: true, smsEnabled: false, pushEnabled: false,
        quietHoursExempt: false, digestEligible: e.category === 'REMINDER', retentionDays: 2920, isActive: true,
      };
      if (APPLY) {
        if (event) await prisma.notificationEvent.update({ where: { id: event.id }, data: eventData });
        else await prisma.notificationEvent.create({ data: { companyId: company.id, code: e.code, ...eventData } });
        for (const channel of ['INAPP', 'EMAIL']) {
          const code = `${e.code}_${channel}`;
          const exists = await prisma.notificationTemplate.findFirst({ where: { companyId: company.id, code, versionNo: 1 }, select: { id: true } });
          if (exists) continue;
          await prisma.notificationTemplate.create({
            data: {
              companyId: company.id, code, versionNo: 1,
              name: `${e.name} (${channel === 'INAPP' ? 'in-app' : 'email'})`,
              eventCode: e.code, channel, language: 'en-IN', effectiveFrom: EFFECTIVE_FROM, effectiveTo: null,
              subject: e.subject, bodyText: e.body, bodyHtml: channel === 'EMAIL' ? toHtml(e.body) : null, smsText: null, status: 'Active',
            },
          });
        }
      }
      if (event) counts.filled++; else counts.created++;
    }
    console.log(`${company.code} (id ${company.id}): ${counts.created} created, ${counts.filled} filled in (were registered without wording), ${counts.kept} already had wording — left as they are`);
  }
  if (!APPLY) console.log('\nNothing was written. Re-run with --apply to write.');
} finally {
  await prisma.$disconnect();
}
