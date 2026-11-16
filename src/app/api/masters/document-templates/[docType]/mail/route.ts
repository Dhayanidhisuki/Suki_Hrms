/**
 * GET /api/masters/document-templates/:docType/mail — the mail triggers this
 * document can be attached to, and which ones attach it now.
 *   → { triggers: [{ code, name, group, person, attached, onFailure }] }
 * PUT — { attach: [{ code, onFailure: 'BLOCK' | 'SEND' }] } — exactly the
 *   triggers that should attach this document (others stop attaching it).
 *
 * Letters attach the candidate's latest issued copy to recruitment mails; the
 * payslip is made for the payroll run its notice is about, for that notice's
 * own employee. Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { attachmentTriggers } from '@/lib/doc-templates/mail-attachments';
import { DOC_TYPE_INFO, isLetterDocType } from '@/lib/doc-templates/content';
import { scopedDocType } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ docType: string }> };

/**
 * Which triggers can carry this document. Candidate letters: recruitment mails
 * to the candidate. Employee letters: employee notifications — the letter goes
 * only on the copy sent to the employee the event is about (never to a
 * manager or HR copied on it). Payslip: the payslip notice.
 */
async function eligible(companyId: number, docType: string) {
  const all = await attachmentTriggers(companyId);
  const owner = DOC_TYPE_INFO[docType as keyof typeof DOC_TYPE_INFO]?.owner;
  if (isLetterDocType(docType)) {
    return owner === 'CANDIDATE' ? all.filter((t) => t.group === 'Recruitment') : all.filter((t) => t.group === 'Notifications');
  }
  if (docType === 'PAYSLIP') return all.filter((t) => t.code === 'PAYSLIP_PUBLISHED');
  return [];
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const [triggers, rules] = await Promise.all([
    eligible(s.companyId, s.docType),
    prisma.mailAttachmentRule.findMany({ where: { companyId: s.companyId }, select: { triggerCode: true, docTypes: true, onFailure: true, isEnabled: true } }),
  ]);
  return NextResponse.json({
    triggers: triggers.map((t) => {
      const rule = rules.find((r) => r.triggerCode === t.code);
      const attached = Boolean(rule?.isEnabled && rule.docTypes.split(',').includes(s.docType));
      // Recruitment mails wait for the letter by default; the payslip notice goes without it.
      const fallback = t.group === 'Recruitment' ? 'BLOCK' : 'SEND';
      return { ...t, attached, onFailure: rule ? (rule.onFailure === 'SEND' ? 'SEND' : 'BLOCK') : fallback };
    }),
  });
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  const body = (await request.json().catch(() => null)) as { attach?: unknown } | null;
  if (!Array.isArray(body?.attach)) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });
  const allowed = new Set((await eligible(s.companyId, s.docType)).map((t) => t.code));
  const wanted = new Map<string, 'BLOCK' | 'SEND'>();
  for (const a of body!.attach as unknown[]) {
    const o = (a ?? {}) as { code?: unknown; onFailure?: unknown };
    if (typeof o.code === 'string' && allowed.has(o.code)) wanted.set(o.code, o.onFailure === 'SEND' ? 'SEND' : 'BLOCK');
  }

  // Read and write inside one transaction, one trigger at a time, so two document
  // types saved together don't overwrite each other's list. Only the triggers this
  // document is added to or removed from are touched; isEnabled is left as it is.
  await prisma.$transaction(async (tx) => {
    const rules = await tx.mailAttachmentRule.findMany({ where: { companyId: s.companyId, triggerCode: { in: [...allowed] } } });
    for (const code of allowed) {
      const rule = rules.find((r) => r.triggerCode === code);
      const current = (rule?.docTypes ?? '').split(',').filter(Boolean);
      const has = current.includes(s.docType);
      const want = wanted.has(code);
      if (!rule && !want) continue;
      const docTypes = want ? (has ? current : [...current, s.docType]) : current.filter((d) => d !== s.docType);
      const onFailure = want ? wanted.get(code)! : rule?.onFailure ?? 'BLOCK';
      if (!rule) {
        await tx.mailAttachmentRule.create({
          data: { companyId: s.companyId, triggerCode: code, docTypes: docTypes.join(','), onFailure, updatedByUserId: s.userId },
        });
      } else if (has !== want || rule.onFailure !== onFailure) {
        await tx.mailAttachmentRule.update({ where: { id: rule.id }, data: { docTypes: docTypes.join(','), onFailure, updatedByUserId: s.userId } });
      }
    }
  });
  return NextResponse.json({ ok: true });
}
