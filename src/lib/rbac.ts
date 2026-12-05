/**
 * RBAC permission check utility.
 *
 * Permission granularity: module / submodule / page / action
 * e.g. { module: "employee", submodule: "profile", page: "list", action: "view" }
 *
 * A role has access if ANY of its RolePermission rows match the required permission.
 * Wildcard matching: if a Permission has submodule/page = "*", it matches any value.
 */

import { prisma } from './prisma';

export interface PermissionCheck {
  module: string;
  submodule?: string;
  page?: string;
  action: string;
}

/** One active permission the role holds, normalised for matching. */
export interface GrantedPermission {
  /** Permission.code as stored (e.g. "workforce.leave.view"). */
  code: string;
  /** As stored (permissionModulesForRole returns this). */
  moduleName: string;
  /** Normalised (lower case, no trailing spaces) for matching. */
  module: string;
  submodule: string | null;
  page: string | null;
  action: string;
}

/**
 * A role's active permissions, cached per role for ROLE_CACHE_MS (2026-12-05).
 * Before, every check ran its own query — 1–3 per API call and one more per
 * page in the proxy — so the whole app paid them on every click. Editing a
 * role's permissions, or the role itself, clears the cache at once
 * (invalidatePermissionCache); anything else applies within 30 s.
 *
 * A role's grants only apply while the role itself is active and not
 * soft-deleted — otherwise a deactivated/deleted role's holders would keep
 * access until their JWT expires, since roleId is baked into the token.
 */
const ROLE_CACHE_MS = 30_000;
const roleCache = new Map<number, { at: number; grants: GrantedPermission[] }>();
const roleInFlight = new Map<number, Promise<GrantedPermission[]>>();
let cacheGeneration = 0;

/** Forget cached permissions — one role, or every role (no argument). */
export function invalidatePermissionCache(roleId?: number) {
  cacheGeneration += 1;
  if (roleId === undefined) {
    roleCache.clear();
    roleInFlight.clear();
  } else {
    roleCache.delete(roleId);
    roleInFlight.delete(roleId);
  }
}

// SQL Server compares these columns case-insensitively and ignores trailing
// spaces; match the same way so the cache gives the answers the queries did.
const norm = (s: string | null | undefined) => (s == null ? null : s.trimEnd().toLowerCase());

export async function grantsForRole(roleId: number): Promise<GrantedPermission[]> {
  const hit = roleCache.get(roleId);
  if (hit && Date.now() - hit.at < ROLE_CACHE_MS) return hit.grants;
  const pending = roleInFlight.get(roleId);
  if (pending) return pending;
  const gen = cacheGeneration;
  const load = prisma.rolePermission
    .findMany({
      where: {
        roleId,
        role: { isActive: true, deletedAt: null },
        permission: { isActive: true, deletedAt: null },
      },
      select: { permission: { select: { code: true, module: true, submodule: true, page: true, action: true } } },
    })
    .then((rows) => {
      const grants = rows.map((r) => ({
        code: r.permission.code,
        moduleName: r.permission.module,
        module: norm(r.permission.module) ?? '',
        submodule: norm(r.permission.submodule),
        page: norm(r.permission.page),
        action: norm(r.permission.action) ?? '',
      }));
      // An invalidation while this was loading means it may be stale — answer with it, don't keep it.
      if (gen === cacheGeneration) roleCache.set(roleId, { at: Date.now(), grants });
      return grants;
    })
    .finally(() => {
      if (roleInFlight.get(roleId) === load) roleInFlight.delete(roleId);
    });
  roleInFlight.set(roleId, load);
  return load;
}

/** Pure match, same rules the old query used: null or '*' submodule/page matches any value. */
export function grantsAllow(grants: GrantedPermission[], required: PermissionCheck): boolean {
  const module = norm(required.module);
  const action = norm(required.action);
  const sub = norm(required.submodule ?? null);
  const page = norm(required.page ?? null);
  return grants.some(
    (g) =>
      g.module === module &&
      g.action === action &&
      (g.submodule === null || g.submodule === '*' || (sub !== null && g.submodule === sub)) &&
      (g.page === null || g.page === '*' || (page !== null && g.page === page)),
  );
}

/** Check if a role has a specific permission (from the cached grants). */
export async function hasPermission(
  roleId: number,
  required: PermissionCheck
): Promise<boolean> {
  return grantsAllow(await grantsForRole(roleId), required);
}

/**
 * Coarse check: does this role hold ANY active permission in a given
 * top-level module (e.g. "admin")? Used for nav-section visibility, where we
 * only need to know "should this section show at all", not a specific
 * submodule/action.
 */
export async function hasAnyPermissionInModule(
  roleId: number,
  module: string
): Promise<boolean> {
  const m = norm(module);
  return (await grantsForRole(roleId)).some((g) => g.module === m);
}

/**
 * Coarsest check of all: does this role hold ANY active permission?
 *
 * A role with none is an ESS-only login — an ordinary employee who should
 * see their own self-service dashboard, not the company-wide HR one. Used
 * by the landing page to pick which dashboard to render.
 */
export async function hasAnyPermission(roleId: number): Promise<boolean> {
  return (await grantsForRole(roleId)).length > 0;
}

/**
 * Distinct top-level permission modules (masters, employee, payroll, ...) the
 * role holds. Drives which sidebar modules show and which HR page prefixes the
 * proxy lets through — a role holding only `workforce` must not see Payroll.
 */
export async function permissionModulesForRole(roleId: number): Promise<string[]> {
  return Array.from(new Set((await grantsForRole(roleId)).map((g) => g.moduleName)));
}
