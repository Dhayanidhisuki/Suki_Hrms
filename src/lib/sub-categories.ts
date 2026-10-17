/**
 * Shared bits for sub-categories (Masters > Categories > Sub Categories):
 * the include used wherever a category is returned with its sub-categories,
 * the name normaliser the create / update handlers run a posted list
 * through, and the SUB001… code allocator.
 */

import type { Prisma } from '@prisma/client';
import { nextSequentialCode } from '@/lib/master-code';

/** Live sub-categories, in the shape the employee form's Subcategory dropdown and the master table use. */
export const SUB_CATEGORIES = {
  where: { isActive: true, deletedAt: null },
  select: { id: true, code: true, name: true },
  orderBy: { name: 'asc' as const },
};

/** Trim, drop blanks, dedupe case-insensitively — keeps the first spelling. */
export function uniqueNames(names: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names ?? []) {
    const n = raw.trim();
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
  }
  return out;
}

type Db = Prisma.TransactionClient | { subCategory: Prisma.TransactionClient['subCategory'] };

/**
 * The next `count` sub-category codes (SUB001, SUB002, …), scanning every
 * row — deleted included — since a code stays unique after a soft delete.
 */
export async function allocateSubCategoryCodes(db: Db, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const existing = (await db.subCategory.findMany({ select: { code: true } })).map((r) => r.code);
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = nextSequentialCode([...existing, ...codes], 'SUB');
    codes.push(code);
  }
  return codes;
}
