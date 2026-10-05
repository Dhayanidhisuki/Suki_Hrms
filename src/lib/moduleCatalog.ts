/**
 * Per-company module access catalog — the single source of truth shared by:
 *   - the superadmin Module Management UI (GET/PUT .../modules)
 *   - GET /api/auth/me (disabledModules for the sidebar)
 *   - proxy.ts (hard block: page redirect / API 403)
 *   - Sidebar.tsx (nav + search filtering)
 *
 * Scope: the HR-facing modules a company admin works in. The `Superadmin`
 * section is platform-only and ESS modules (My Dashboard / Services /
 * Profile / Visitors) are employee self-service — neither is toggleable.
 *
 * enabled semantics: no CompanyModule row for a key → enabled. Rows are
 * written only when a superadmin saves the toggle screen, so existing
 * companies are unaffected until a change is made deliberately.
 */

import { prisma } from './prisma';

export interface ModuleCatalogEntry {
  key: string;
  label: string;
  description: string;
  /** UI route prefixes — '/' itself is never listed (it's the app shell). */
  pagePrefixes: string[];
  /** API route prefixes; an entry ending in '-' is a raw startsWith match. */
  apiPrefixes: string[];
}

export const MODULE_CATALOG: ModuleCatalogEntry[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'Company-wide dashboards and KPI overviews',
    pagePrefixes: ['/dashboard'],
    apiPrefixes: ['/api/dashboard', '/api/stats'],
  },
  {
    key: 'masters',
    label: 'Masters',
    description: 'Organization, employee, workforce and payroll master data',
    pagePrefixes: ['/masters'],
    apiPrefixes: ['/api/masters', '/api/org-options'],
  },
  {
    key: 'recruitment',
    label: 'Recruitment',
    description: 'Job postings, applicants, interviews and offers',
    pagePrefixes: ['/recruitment'],
    apiPrefixes: ['/api/recruitment', '/api/jd-master'],
  },
  {
    key: 'employees',
    label: 'Employees',
    description: 'Employee records, job info and lifecycle',
    pagePrefixes: ['/employees'],
    apiPrefixes: ['/api/employees'],
  },
  {
    key: 'workforce',
    label: 'Workforce',
    description: 'Attendance, shifts, mispunch and time-office flows',
    pagePrefixes: ['/workforce'],
    apiPrefixes: ['/api/workforce', '/api/biometric'],
  },
  {
    key: 'payroll',
    label: 'Payroll',
    description: 'Payroll runs, arrears, bonus, gratuity and settlements',
    pagePrefixes: ['/payroll'],
    apiPrefixes: ['/api/payroll', '/api/bonus', '/api/gratuity', '/api/letters'],
  },
  {
    key: 'learning',
    label: 'Learning & Development',
    description: 'Training plans, programs, nominations and effectiveness',
    pagePrefixes: ['/learning'],
    apiPrefixes: [
      '/api/training-', // covers every /api/training-* route
      '/api/monthly-training-plans',
      '/api/skill-levels',
      '/api/skill-matrix',
      '/api/skills',
      '/api/skill-requirements',
      '/api/competencies',
      '/api/competency-requirements',
      '/api/employee-skill-levels',
      '/api/question-bank',
      '/api/question-bank-groups',
      '/api/assessments',
      '/api/assessment-attempts',
      '/api/certification-masters',
      '/api/my-trainings',
      '/api/idp',
      '/api/induction-programs',
      '/api/induction-assignments',
      '/api/ojt-assignments',
      '/api/external-trainings',
    ],
  },
  {
    key: 'visitor',
    label: 'Visitor Management',
    description: 'Gate passes and visitor tracking',
    pagePrefixes: ['/visitor'],
    apiPrefixes: ['/api/visitor'],
  },
  {
    key: 'documents',
    label: 'Document Management',
    description: 'Document repository and expiry tracking',
    pagePrefixes: ['/documents'],
    apiPrefixes: ['/api/documents'],
  },
  {
    key: 'approval-center',
    label: 'Approval Center',
    description: 'HR and manager approval queues',
    pagePrefixes: ['/approvals'],
    apiPrefixes: ['/api/approvals'],
  },
  {
    key: 'compliance',
    label: 'Compliance',
    description: 'Statutory factory forms and registers',
    pagePrefixes: ['/compliance'],
    apiPrefixes: ['/api/compliance'],
  },
  {
    key: 'reports',
    label: 'Reports',
    description: 'Employee, attendance, payroll and statutory reports',
    pagePrefixes: ['/reports'],
    apiPrefixes: ['/api/reports'],
  },
  {
    key: 'administration',
    label: 'Administration',
    description: 'Users, roles, permissions and company settings',
    pagePrefixes: ['/admin'],
    apiPrefixes: ['/api/admin'],
  },
];

const CATALOG_KEYS = new Set(MODULE_CATALOG.map((m) => m.key));

export function isCatalogKey(key: string): boolean {
  return CATALOG_KEYS.has(key);
}

/** Matches '/x' only on a path boundary; '/api/training-' is a raw prefix. */
function under(pathname: string, prefix: string): boolean {
  if (prefix.endsWith('-')) return pathname.startsWith(prefix);
  return pathname === prefix || pathname.startsWith(prefix + '/');
}

/** The catalog key owning a request path, or null when unguarded. */
export function moduleKeyForPath(pathname: string): string | null {
  for (const mod of MODULE_CATALOG) {
    if (mod.pagePrefixes.some((p) => under(pathname, p))) return mod.key;
    if (mod.apiPrefixes.some((p) => under(pathname, p))) return mod.key;
  }
  return null;
}

// ── Disabled-module lookup ───────────────────────────────────────────────────
// Runs inside proxy.ts on every protected request, so results are cached for
// a short TTL. Toggles take effect within TTL_MS; the PUT handler also calls
// invalidateModuleAccessCache() for instant effect on this server process.

const TTL_MS = 30_000;
const cache = new Map<number, { at: number; keys: Set<string> }>();

export function invalidateModuleAccessCache(companyId?: number): void {
  if (companyId === undefined) cache.clear();
  else cache.delete(companyId);
}

export async function disabledModuleKeys(companyId: number): Promise<Set<string>> {
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.keys;
  const rows = await prisma.companyModule.findMany({
    where: { companyId, enabled: false },
    select: { moduleKey: true },
  });
  const keys = new Set(rows.map((r) => r.moduleKey));
  cache.set(companyId, { at: Date.now(), keys });
  return keys;
}
