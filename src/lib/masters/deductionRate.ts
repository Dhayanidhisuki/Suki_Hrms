/** Masters > Deduction Rates: the code, and the payslip line it is printed on. */

import type { z } from 'zod';
import { prisma } from '@/lib/prisma';

const MAX_CODE = 20;

/** What a master form shows for a failed save — the first problem, in words. */
export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Validation failed';
  const field = String(issue.path[0] ?? '');
  if (field === 'code' && issue.code === 'too_big') return `Code can have at most ${MAX_CODE} characters`;
  if (issue.code === 'custom') return issue.message;
  return field ? `${field.charAt(0).toUpperCase()}${field.slice(1)}: ${issue.message}` : issue.message;
}

/**
 * "Canteen Deduction" → CANTEEN_DEDUCTION, cut to the 20 characters a code can
 * have. A name cut to a code another rate already uses gets a number.
 */
export function deductionCodeFor(name: unknown, existing: { code: string; name: string }[]): string {
  const clean = String(name ?? '').trim();
  const slug = clean.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const cut = (n: number) => slug.slice(0, n).replace(/_+$/, '');
  const takenByOther = (code: string) =>
    existing.some((e) => e.code.toUpperCase() === code && e.name.trim().toLowerCase() !== clean.toLowerCase());
  let code = cut(MAX_CODE);
  for (let n = 2; code && takenByOther(code); n++) code = `${cut(MAX_CODE - 1 - String(n).length)}_${n}`;
  return code;
}

/**
 * Makes sure payroll can print the rate by name: creates the deduction Salary
 * Component with this code when there is none. Returns why it cannot, or null.
 */
export async function ensureDeductionComponent(companyId: number, code: string, name: string): Promise<string | null> {
  const found = await prisma.salaryComponent.findUnique({
    where: { companyId_code: { companyId, code } },
    select: { id: true, type: true, name: true, deletedAt: true },
  });
  if (found) {
    if (found.type !== 'deduction') {
      return `Code ${code} belongs to the salary component "${found.name}", which is not a deduction. Use another code.`;
    }
    if (found.deletedAt) await prisma.salaryComponent.update({ where: { id: found.id }, data: { deletedAt: null, isActive: true, name } });
    return null;
  }
  await prisma.salaryComponent.create({ data: { companyId, code, name, type: 'deduction' } });
  return null;
}
