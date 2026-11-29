/**
 * Which permission codes a page needs underneath, so ticking View / Edit on a
 * page on the Roles screen also grants what its APIs check. Codes come from
 * the same area table Role Permissions uses (pageAreas.ts); pages whose area
 * has no code of its own are listed here.
 */

import type { PageAccess, PageLevel } from '@/lib/pageAccess/catalog';
import { permissionAreaFor } from '../role-permissions/pageAreas';
import { isEmployeeTabAccessKey } from '@/lib/pageAccess/employeeTabs';

export interface Permission {
  id: number;
  code: string;
  module: string;
  submodule: string | null;
  page: string | null;
  action: string;
  description: string | null;
}

/** Permission codes to show under each module card. */
export const MODULE_PERMISSION_AREAS: Record<string, string[]> = {
  masters: ['masters'],
  employees: ['employee'],
  workforce: ['workforce'],
  payroll: ['payroll'],
  visitor: ['visitor'],
  documents: ['platform'],
  administration: ['admin'],
};

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Pages without a permission area: [prefix, view codes, edit codes]. First match wins. */
const EXTRA_CODES: Array<[string, string[], string[]]> = [
  // Recruitment has no permission module of its own: it is worked with these.
  ['/recruitment', ['masters.org.view', 'masters.definition.view'], ['employee.view', 'employee.create', 'masters.org.edit']],
  ['/dashboard/payroll', ['payroll.processing.view', 'admin.users.view'], []],
  ['/dashboard', ['employee.view'], []],
  ['/compliance', ['payroll.processing.view'], []],
  ['/workforce', ['workforce.attendance.view'], []],
  ['/masters', ['masters.definition.view'], []],
  ['/admin', ['admin.users.view'], []],
];

const EDIT_ACTIONS = new Set(['edit', 'create']);
const DECIDE_ACTIONS = new Set(['approve', 'act', 'reject']);

export interface PageCodes {
  view: number[];
  edit: number[];
}

export function pageCodes(path: string, catalog: Permission[]): PageCodes {
  const byCode = new Map(catalog.map((p) => [p.code, p.id]));
  const ids = (codes: string[]) => codes.map((c) => byCode.get(c)).filter((x): x is number => x !== undefined);
  if (path === '/') return { view: ids(['employee.view', 'admin.users.view']), edit: [] };

  const area = permissionAreaFor(path);
  if (area) {
    const perms = catalog.filter((p) => p.module === area.module && (p.submodule ?? null) === area.submodule);
    const approval = under(path, '/approvals');
    return {
      view: perms.filter((p) => p.action === 'view').map((p) => p.id),
      edit: perms.filter((p) => (approval ? DECIDE_ACTIONS : EDIT_ACTIONS).has(p.action)).map((p) => p.id),
    };
  }
  const extra = EXTRA_CODES.find(([prefix]) => under(path, prefix));
  return extra ? { view: ids(extra[1]), edit: ids(extra[2]) } : { view: [], edit: [] };
}

/** Codes the whole list needs. */
export function neededCodes(pages: PageAccess, catalog: Permission[]): Set<number> {
  const out = new Set<number>();
  for (const [path, level] of Object.entries(pages)) {
    if (level === 'NONE' || isEmployeeTabAccessKey(path)) continue;
    const c = pageCodes(path, catalog);
    c.view.forEach((x) => out.add(x));
    if (level === 'EDIT') c.edit.forEach((x) => out.add(x));
  }
  return out;
}

/**
 * Moves pages to a level and the permission codes with them: raising grants
 * what the page needs; lowering takes back only those same codes, and only
 * when no other open page still needs them. Codes that belong to no page
 * level (approve, export, reveal …) are never touched here.
 */
export function changeLevels(
  pages: PageAccess,
  granted: ReadonlySet<number>,
  catalog: Permission[],
  paths: string[],
  level: PageLevel,
): { pages: PageAccess; granted: Set<number> } {
  const nextPages: PageAccess = { ...pages };
  for (const p of paths) nextPages[p] = level;
  const needed = neededCodes(nextPages, catalog);
  const next = new Set(granted);
  for (const p of paths) {
    const c = pageCodes(p, catalog);
    const raise = level === 'EDIT' ? [...c.view, ...c.edit] : level === 'VIEW' ? c.view : [];
    raise.forEach((x) => next.add(x));
    const drop = level === 'NONE' ? [...c.view, ...c.edit] : level === 'VIEW' ? c.edit : [];
    drop.forEach((x) => {
      if (!needed.has(x)) next.delete(x);
    });
  }
  return { pages: nextPages, granted: next };
}
