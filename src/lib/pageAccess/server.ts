/** Server half of per-page access: loads a role's list (5-second cache, like the session check). */

import { prisma } from '@/lib/prisma';
import type { PageAccess, PageLevel } from './catalog';

const CACHE_MS = 5_000;
const cache = new Map<number, { at: number; access: PageAccess | null }>();

export function invalidatePageAccess(roleId: number) {
  cache.delete(roleId);
}

/** true for "the table isn't there yet" (migration 20261125180000 not applied). */
export function isMissingTable(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2021';
}

/**
 * The role's page list, or null when it has none (follows its module
 * permissions). A database without the table behaves as "no list"; any other
 * database error is thrown, so a failed read never opens a page.
 */
export async function pageAccessForRole(roleId: number): Promise<PageAccess | null> {
  const hit = cache.get(roleId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.access;
  let access: PageAccess | null = null;
  try {
    const rows = await prisma.rolePageAccess.findMany({ where: { roleId }, select: { path: true, level: true } });
    if (rows.length) access = Object.fromEntries(rows.map((r) => [r.path, r.level as PageLevel]));
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }
  cache.set(roleId, { at: Date.now(), access });
  return access;
}
