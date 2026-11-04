/**
 * Automatic codes for the recruitment masters: PREFIX + 3-digit running number
 * (TYP001, CRT002, PRC003 …), the same style the other masters use.
 *
 * The next number is one more than the highest existing code with that prefix —
 * counting soft-deleted rows too, because their codes are still taken by the
 * unique index. The admin may type their own code instead (`resolveCode`);
 * once assigned it never changes.
 */

import { prisma } from '@/lib/prisma';

type CodeDelegate = {
  findMany(args: object): Promise<Record<string, unknown>[]>;
};

export async function nextAutoCode(model: string, field: string, prefix: string, scope: Record<string, unknown> = {}): Promise<string> {
  const delegate = (prisma as unknown as Record<string, CodeDelegate>)[model];
  if (!delegate) throw new Error(`Unknown model ${model}`);
  const rows = await delegate.findMany({ where: { ...scope, [field]: { startsWith: prefix } }, select: { [field]: true } });
  const pattern = new RegExp(`^${prefix}(\\d+)$`, 'i');
  let max = 0;
  for (const r of rows) {
    const m = pattern.exec(String(r[field] ?? ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** Prefixes by master — kept in one place so the pages, routes and docs agree. */
export const AUTO_CODE_PREFIX = {
  interviewProcess: 'PRC',
  interviewType: 'TYP',
  interviewCriteria: 'CRT',
  interviewScoreConfig: 'SCR',
  interviewPanel: 'PNL',
  documentType: 'DOC',
  emailTemplate: 'EML',
  offerTemplate: 'OFR',
  recruitmentApprovalMatrix: 'APR',
  appointmentTemplate: 'APT',
  bgvStep: 'BGV',
  checklistMaster: 'CHK',
  otherJoiningDocType: 'OJD',
  designationLevel: 'DLV',
  internshipPolicy: 'INP',
  joiningApprovalMatrix: 'JAP',
} as const;

type LookupDelegate = {
  findFirst(args: object): Promise<Record<string, unknown> | null>;
};

/**
 * The uniform Add rule for every master with a code (see
 * src/components/ui/codeField.ts): a code the admin typed is kept, unless it is
 * already taken; a blank one gets the next PREFIX### in sequence.
 *
 * The taken-check counts soft-deleted rows, for the same reason the sequence
 * does — the unique index still holds their codes. `scope` narrows both for a
 * table whose code is unique per company (or per parent) rather than globally.
 */
export async function resolveCode(
  model: string,
  field: string,
  prefix: string,
  supplied: unknown,
  scope: Record<string, unknown> = {},
): Promise<{ code: string } | { error: string }> {
  const typed = String(supplied ?? '').trim();
  if (!typed) return { code: await nextAutoCode(model, field, prefix, scope) };
  const delegate = (prisma as unknown as Record<string, LookupDelegate>)[model];
  if (!delegate) throw new Error(`Unknown model ${model}`);
  const taken = await delegate.findFirst({ where: { ...scope, [field]: typed }, select: { [field]: true } });
  if (taken) return { error: `Code "${typed}" is already in use` };
  return { code: typed };
}
