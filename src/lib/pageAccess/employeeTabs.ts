/**
 * Per-role access to the tabs of an employee's profile (Employee Master → employee):
 * Edit, Read only (VIEW) or Hidden (NONE), set on Admin > Roles beside the Employee
 * Master page. Stored in RolePageAccess like a page, under a key that is never a real
 * URL ("/employees/:id/tab/<key>"), so the page rules in catalog.ts never see it.
 *
 * A tab is never more open than the Employee Master page itself, and a tab a list
 * doesn't mention follows that page — so roles with no list, or a list saved before
 * tabs existed, keep today's behaviour.
 */

import { levelFor, type PageAccess, type PageLevel } from './catalog';

export interface EmployeeTabDef {
  key: string;
  label: string;
  /** Shown with a "sensitive" mark on the Roles screen. */
  sensitive?: boolean;
  /** API paths under /api/employees/:id/ that carry this tab's data. */
  apis: string[];
}

export const EMPLOYEE_TABS: readonly EmployeeTabDef[] = [
  { key: 'basic', label: 'Basic Details', apis: ['basic'] },
  { key: 'personal', label: 'Personal Details', apis: ['personal', 'contact', 'emergency-contacts'] },
  { key: 'job_profile', label: 'Job Profile', apis: ['job-profile', 'lifecycle/job-history', 'lifecycle/job-change', 'attendance-sites'] },
  { key: 'salary', label: 'Salary Details', sensitive: true, apis: ['salary', 'ctc', 'deduction-exclusions', 'salary-negotiation-log'] },
  { key: 'education', label: 'Education & Experience', apis: ['education', 'experience'] },
  { key: 'passport', label: 'Passport', apis: ['passport'] },
  { key: 'dependents', label: 'Dependents', apis: ['dependents'] },
  { key: 'benefits', label: 'Benefits', apis: ['benefits'] },
  { key: 'assets', label: 'Assets', apis: ['assets'] },
  { key: 'projects', label: 'Projects', apis: ['projects'] },
  { key: 'skills', label: 'Skill Matrix', apis: ['skills'] },
  { key: 'training', label: 'Training', apis: [] },
  { key: 'kyc', label: 'KYC & Statutory', sensitive: true, apis: ['kyc'] },
  { key: 'documents', label: 'Documents', apis: ['documents'] },
  { key: 'kra', label: 'KPI / KRA', apis: [] },
  { key: 'activity', label: 'Activity', apis: [] },
];

/** The page the profile belongs to on the Roles screen (/employees/123 sits under it). */
export const EMPLOYEE_MASTER_PATH = '/employees';

const PREFIX = '/employees/:id/tab/';
export const employeeTabAccessKey = (key: string) => `${PREFIX}${key}`;
export const EMPLOYEE_TAB_ACCESS_KEYS: ReadonlySet<string> = new Set(EMPLOYEE_TABS.map((t) => employeeTabAccessKey(t.key)));
export const isEmployeeTabAccessKey = (k: string) => EMPLOYEE_TAB_ACCESS_KEYS.has(k);

const RANK: Record<PageLevel, number> = { NONE: 0, VIEW: 1, EDIT: 2 };
const lower = (a: PageLevel, b: PageLevel): PageLevel => (RANK[a] <= RANK[b] ? a : b);

/** The Employee Master page's own level under a list (a profile is a screen of that page). */
export function employeeMasterLevel(access: PageAccess): PageLevel {
  return levelFor(`${EMPLOYEE_MASTER_PATH}/0`, access) ?? 'EDIT';
}

/** A tab's level. null list = follows module permissions = Edit as far as tabs go. */
export function employeeTabLevel(key: string, access: PageAccess | null | undefined): PageLevel {
  if (!access) return 'EDIT';
  return lower(access[employeeTabAccessKey(key)] ?? 'EDIT', employeeMasterLevel(access));
}

/** Every tab's level, keyed by tab key. */
export function employeeTabLevels(access: PageAccess | null | undefined): Record<string, PageLevel> {
  return Object.fromEntries(EMPLOYEE_TABS.map((t) => [t.key, employeeTabLevel(t.key, access)]));
}

// Longest API suffix first, so "lifecycle/job-history" wins over a shorter one.
const API_SUFFIXES = EMPLOYEE_TABS.flatMap((t) => t.apis.map((api) => ({ api, tab: t }))).sort((a, b) => b.api.length - a.api.length);
// /api/employees/<these>/… are not one employee's profile.
const NOT_AN_EMPLOYEE = new Set(['activity', 'bulk-upload', 'confirmation-pending', 'export', 'from-candidate', 'separations']);

/** Which tab's data an API path carries; null when it is not a profile-tab API. */
export function employeeTabForApi(path: string): EmployeeTabDef | null {
  const m = /^\/api\/employees\/([^/]+)\/(.+?)\/?$/.exec(path);
  if (!m || NOT_AN_EMPLOYEE.has(m[1])) return null;
  const rest = m[2];
  const hit = API_SUFFIXES.find(({ api }) => rest === api || rest.startsWith(`${api}/`));
  return hit?.tab ?? null;
}

/** Calls that only read even though they are POSTs (show a masked number). */
const READ_ONLY_POSTS = [/\/kyc\/reveal$/];

/**
 * Whether a role with this list may make the call. Hidden refuses every call to the
 * tab's data; Read only refuses its writes. null = allowed (or not a tab API).
 */
export function employeeTabRefusal(path: string, method: string, access: PageAccess): string | null {
  const tab = employeeTabForApi(path);
  if (!tab) return null;
  const level = employeeTabLevel(tab.key, access);
  if (level === 'NONE') return `Your role cannot see the ${tab.label} tab.`;
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  if (isWrite && level !== 'EDIT' && !READ_ONLY_POSTS.some((r) => r.test(path))) {
    return `Your role can view the ${tab.label} tab but not change it.`;
  }
  return null;
}
