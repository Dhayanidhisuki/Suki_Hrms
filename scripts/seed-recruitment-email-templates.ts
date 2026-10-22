/**
 * Copies the built-in recruitment email templates (src/lib/recruitment/mailer.ts
 * DEFAULT_TEMPLATES — the 17 BRD events plus the interviewer/evaluation ones)
 * into the Email Template master, so HR can edit the wording. Only events that
 * have NO template yet (counting the older aliases, e.g. `welcome`, `rejection`)
 * are created; existing templates are never touched.
 *
 *   npx tsx scripts/seed-recruitment-email-templates.ts            → dry run (lists what it would add)
 *   npx tsx scripts/seed-recruitment-email-templates.ts --apply    → writes them
 *
 * Needs the 20261022120000 migration only for the new CommunicationLog columns,
 * not for this script — EmailTemplate is unchanged.
 */

import { prisma } from '../src/lib/prisma';
import { DEFAULT_TEMPLATES } from '../src/lib/recruitment/mailer';

// Older seeded events that already cover a BRD event.
const COVERED_BY: Record<string, string[]> = {
  'Application Received': ['welcome'],
  'Interview Scheduled': ['interview_scheduled'],
  'Interview Rejected': ['rejection'],
  'Offer Letter': ['offer_sent'],
  'Joining Confirmation': ['joining'],
};

const apply = process.argv.includes('--apply');

async function main() {
  const existing = await prisma.emailTemplate.findMany({ where: { deletedAt: null }, select: { event: true, templateCode: true } });
  const events = new Set(existing.map((t) => t.event.toLowerCase()));
  const codes = new Set(existing.map((t) => t.templateCode));

  let n = 0;
  for (const [event, tpl] of Object.entries(DEFAULT_TEMPLATES)) {
    const have = [event, ...(COVERED_BY[event] ?? [])].some((e) => events.has(e.toLowerCase()));
    if (have) { console.log(`skip   ${event} (already has a template)`); continue; }
    let code = 'RC_' + event.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 16);
    while (codes.has(code)) code += 'X';
    codes.add(code);
    console.log(`${apply ? 'create' : 'would create'} ${event} → ${code}`);
    n += 1;
    if (apply) {
      await prisma.emailTemplate.create({
        data: { templateCode: code.slice(0, 20), templateName: event, event, subject: tpl.subject, body: tpl.body, language: 'en', isActive: true },
      });
    }
  }
  console.log(`\n${apply ? 'Created' : 'Would create'} ${n} template(s).${apply ? '' : ' Re-run with --apply to write them.'}`);
}

main().finally(() => prisma.$disconnect());
