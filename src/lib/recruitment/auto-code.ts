/**
 * Automatic codes for the recruitment masters: PREFIX + 3-digit running number
 * (TYP001, CRT002, PRC003 …), the same style the other masters use.
 *
 * The next number is one more than the highest existing code with that prefix —
 * counting soft-deleted rows too, because their codes are still taken by the
 * unique index. The user never types a code; once assigned it never changes.
 */

import { prisma } from '@/lib/prisma';

type CodeDelegate = {
  findMany(args: object): Promise<Record<string, unknown>[]>;
};

export async function nextAutoCode(model: string, field: string, prefix: string): Promise<string> {
  const delegate = (prisma as unknown as Record<string, CodeDelegate>)[model];
  if (!delegate) throw new Error(`Unknown model ${model}`);
  const rows = await delegate.findMany({ where: { [field]: { startsWith: prefix } }, select: { [field]: true } });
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
