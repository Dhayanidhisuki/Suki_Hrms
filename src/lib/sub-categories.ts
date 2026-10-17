/**
 * Shared bits for the Category master's sub-categories (Masters >
 * Categories): the include used wherever a category is returned, and the
 * name normaliser the create / update handlers run the posted list through.
 */

/** Live sub-categories, in the shape the employee form's Subcategory dropdown and the master table use. */
export const SUB_CATEGORIES = {
  where: { isActive: true, deletedAt: null },
  select: { id: true, name: true },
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
