/**
 * Server-generated sequential codes for master tables, used when the admin
 * leaves the Code blank on Add (e.g. Employee Type, Employee Category) —
 * mirrors the Employee Code generator in src/app/api/employees/route.ts.
 *
 * Scans ALL rows (including soft-deleted) since `code` stays globally
 * unique even after a soft delete — reusing a retired code would collide.
 */
export function nextSequentialCode(existingCodes: string[], prefix: string, pad = 3): string {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escapedPrefix}(\\d+)$`);
  let max = 0;
  for (const code of existingCodes) {
    const m = code.match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}${String(max + 1).padStart(pad, '0')}`;
}

/**
 * The uniform Add rule (see src/components/ui/codeField.ts) for a route that
 * already holds the master's codes in memory: a code the admin typed is kept
 * unless one of `existingCodes` already has it (case-insensitively, as SQL
 * Server compares); a blank one gets the next PREFIX### in sequence. Routes
 * without the codes loaded use `resolveCode` in src/lib/recruitment/auto-code.ts.
 */
export function typedOrNextCode(
  supplied: unknown,
  existingCodes: string[],
  prefix: string,
  pad = 3,
): { code: string } | { error: string } {
  const typed = String(supplied ?? '').trim();
  if (!typed) return { code: nextSequentialCode(existingCodes, prefix, pad) };
  const lower = typed.toLowerCase();
  if (existingCodes.some((c) => c.toLowerCase() === lower)) return { error: `Code "${typed}" is already in use` };
  return { code: typed };
}
