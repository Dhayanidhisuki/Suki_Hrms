/**
 * Learning certificate setup (Masters → Learning → Certificates): numbering,
 * default validity, and which template a course or program prints with. Every
 * read falls back to the defaults, so issuing never fails on missing setup.
 */

import { prisma } from '@/lib/prisma';

export const DEFAULT_NUMBER_FORMAT = 'CERT{SEQ4}';

/** Letters, digits, / - _ and one {SEQ4}; {YYYY} is optional. */
export function isValidNumberFormat(format: string): boolean {
  const rest = format.replace('{SEQ4}', '').replaceAll('{YYYY}', '');
  return format.length <= 40 && format.includes('{SEQ4}') && /^[A-Za-z0-9/_-]*$/.test(rest);
}

export function formatCertificateNumber(format: string, sequence: number, year: number): string {
  return format.replaceAll('{YYYY}', String(year)).replace('{SEQ4}', String(sequence).padStart(4, '0'));
}

/** One more than the highest number already issued in this format (and year, when it has one). */
export function nextSequence(format: string, year: number, existing: string[]): number {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const [before, after = ''] = format.replaceAll('{YYYY}', String(year)).split('{SEQ4}');
  const pattern = new RegExp(`^${escape(before)}(\\d+)${escape(after)}$`, 'i');
  return existing.reduce((max, n) => Math.max(max, Number(pattern.exec(n)?.[1] ?? 0)), 0) + 1;
}

export async function certificateSetting(companyId: number) {
  try {
    return await prisma.certificateSetting.findUnique({ where: { companyId } });
  } catch {
    return null; // setup table not applied yet
  }
}

export async function nextCertificateNumber(companyId: number, now = new Date()): Promise<string> {
  const setting = await certificateSetting(companyId);
  const format = setting?.numberFormat && isValidNumberFormat(setting.numberFormat) ? setting.numberFormat : DEFAULT_NUMBER_FORMAT;
  const rows = await prisma.trainingCertificate.findMany({ where: { companyId }, select: { certificateNumber: true } });
  const year = now.getFullYear();
  return formatCertificateNumber(format, nextSequence(format, year, rows.map((r) => r.certificateNumber)), year);
}

/** The course's / program's own validity, else the setup's default; null = never expires. */
export async function certificateExpiry(companyId: number, validityMonths: number | null | undefined, issued: Date): Promise<Date | null> {
  const months = validityMonths ?? (await certificateSetting(companyId))?.defaultValidityMonths ?? null;
  if (months == null) return null;
  const expiry = new Date(issued);
  expiry.setMonth(expiry.getMonth() + months);
  return expiry;
}

/** The template chosen for the course / program, else the company default, else none (built-in classic). */
export async function certificateTemplateFor(companyId: number, target: { type: 'COURSE' | 'PROGRAM'; id: number } | null) {
  try {
    if (target) {
      const chosen = await prisma.certificateTemplateAssignment.findUnique({
        where: { companyId_targetType_targetId: { companyId, targetType: target.type, targetId: target.id } },
      });
      if (chosen) {
        const template = await prisma.certificateTemplate.findFirst({ where: { id: chosen.templateId, companyId, deletedAt: null } });
        if (template) return template;
      }
    }
    return await prisma.certificateTemplate.findFirst({ where: { companyId, isDefault: true, deletedAt: null } });
  } catch {
    return null; // template tables not applied yet
  }
}
