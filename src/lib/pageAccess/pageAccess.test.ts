import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { navigation } from '@/components/layout/navigation';
import { navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { changeLevels, type Permission } from '@/app/admin/roles/pageCodes';
import { applyPageAccess, levelFor, MANAGED_PATHS, PAGE_MODULES, type PageAccess } from './catalog';
import { mayWrite, pagesWriting } from './writes';

const list = (open: PageAccess): PageAccess => ({ ...Object.fromEntries([...MANAGED_PATHS].map((p) => [p, 'NONE' as const])), ...open });

describe('levelFor', () => {
  const access = list({ '/recruitment/interviews': 'EDIT', '/masters/interview-panel': 'VIEW', '/employees': 'VIEW' });

  it('uses the page itself, or the page a sub-path belongs to', () => {
    expect(levelFor('/recruitment/interviews', access)).toBe('EDIT');
    expect(levelFor('/recruitment/interviews/12', access)).toBe('EDIT');
    expect(levelFor('/masters/interview-panel?x=1', access)).toBe('VIEW');
    expect(levelFor('/employees/123', access)).toBe('VIEW');
  });
  it('closes every other page, including ones missing from the list', () => {
    expect(levelFor('/masters/departments', access)).toBe('NONE');
    expect(levelFor('/payroll/processing', {})).toBe('NONE');
    expect(levelFor('/', access)).toBe('NONE');
  });
  it('never controls a person’s own screens', () => {
    for (const p of ['/ess/leave', '/ess/my-interviews', '/profile', '/notifications', '/login']) expect(levelFor(p, access)).toBeNull();
  });
  it('a screen with no menu link is as closed as its module’s most closed page', () => {
    expect(levelFor('/masters/email-templates', access)).toBe('NONE');
    expect(levelFor('/payroll/fnf', access)).toBe('NONE');
    const all = Object.fromEntries([...MANAGED_PATHS].map((p) => [p, 'EDIT' as const]));
    expect(levelFor('/masters/email-templates', all)).toBe('EDIT');
    expect(levelFor('/masters/email-templates', { ...all, '/masters/departments': 'VIEW' })).toBe('VIEW');
  });
  it('a person’s own screens inside a managed module stay open', () => {
    for (const p of ['/performance/my-goals', '/performance/my-assessment', '/performance/team-assessment', '/reports/attendance/overtime']) expect(levelFor(p, access), p).toBeNull();
    expect(levelFor('/performance/hr-finalization', access)).toBe('NONE');
    expect(levelFor('/learning/skill-matrix', access)).toBe('NONE');
  });
  it('sees through encoding and extra slashes', () => {
    expect(levelFor('/masters/%64epartments', list({ '/masters/departments': 'VIEW' }))).toBe('VIEW');
    expect(levelFor('//payroll//processing/', access)).toBe('NONE');
  });
});

describe('mayWrite', () => {
  it('follows Edit on the pages that make the write', () => {
    const api = '/api/masters/interview-panels/5';
    expect(pagesWriting(api)).toEqual(['/masters/interview-panel']);
    expect(mayWrite(api, list({ '/masters/interview-panel': 'VIEW' }))).toBe(false);
    expect(mayWrite(api, list({ '/masters/interview-panel': 'EDIT' }))).toBe(true);
  });
  it('a recruitment-only role cannot add employees or change other masters', () => {
    const rec = list({ '/recruitment/applicants': 'EDIT', '/recruitment/interviews': 'EDIT', '/recruitment/offer-joining': 'EDIT' });
    expect(mayWrite('/api/recruitment/candidates', rec)).toBe(true);
    expect(mayWrite('/api/recruitment/interview-schedules', rec)).toBe(true);
    expect(mayWrite('/api/employees', rec)).toBe(false);
    expect(mayWrite('/api/masters/departments', rec)).toBe(false);
    expect(mayWrite('/api/admin/roles/7/permissions', rec)).toBe(false);
  });
  it('never blocks the shell, own screens or unknown paths', () => {
    const none = list({});
    for (const p of ['/api/auth/logout', '/api/recruitment/interview-schedules/9/evaluate', '/api/no-such-thing']) expect(mayWrite(p, none)).toBe(true);
  });
});

describe('sidebar', () => {
  const viewer: NavViewer = {
    isSuperAdmin: false, hasAdminAccess: true, hasHrAccess: true, roleCode: 'x', essServicesEnabled: true, essServicesHidden: [],
    isManager: true, isInterviewer: true, disabledModules: [], permissionModules: ['masters', 'employee', 'workforce', 'payroll', 'admin', 'visitor'],
  };
  it('is unchanged for a role without a list', () => {
    expect(navigationFor({ ...viewer, pageAccess: null })).toEqual(navigationFor(viewer));
    expect(applyPageAccess(navigation, null)).toBe(navigation);
  });
  it('shows only the open pages, and keeps the person’s own modules', () => {
    const mods = navigationFor({ ...viewer, pageAccess: list({ '/recruitment/interviews': 'VIEW', '/masters/interview-panel': 'EDIT' }) });
    expect(mods.map((m) => m.label)).toEqual(expect.arrayContaining(['Masters', 'Recruitment', 'Services', 'Profile']));
    expect(mods.map((m) => m.label)).not.toContain('Payroll');
    const masters = mods.find((m) => m.key === 'masters')!;
    expect(masters.groups.flatMap((g) => g.items).map((i) => i.href)).toEqual(['/masters/interview-panel']);
    expect(masters.href).toBe('/masters/interview-panel');
  });
});

describe('changeLevels', () => {
  const p = (id: number, code: string, submodule: string | null): Permission => {
    const parts = code.split('.');
    return { id, code, module: parts[0], submodule, page: null, action: parts[parts.length - 1], description: null };
  };
  const catalog = [
    p(1, 'masters.definition.view', 'definition'), p(2, 'masters.definition.edit', 'definition'), p(3, 'masters.org.view', 'org'),
    p(4, 'masters.org.edit', 'org'), p(5, 'employee.view', null), p(6, 'employee.create', null), p(7, 'employee.kyc.reveal', 'kyc'),
  ];
  it('grants what a page needs and takes it back when no page needs it', () => {
    const up = changeLevels(list({}), new Set([7]), catalog, ['/masters/interview-panel'], 'EDIT');
    expect([...up.granted].sort()).toEqual([1, 2, 7]);
    const view = changeLevels(up.pages, up.granted, catalog, ['/masters/interview-panel'], 'VIEW');
    expect([...view.granted].sort()).toEqual([1, 7]);
    const off = changeLevels(view.pages, view.granted, catalog, ['/masters/interview-panel'], 'NONE');
    expect([...off.granted]).toEqual([7]); // a code of no page level is left alone
  });
  it('keeps a code another open page still needs', () => {
    const two = changeLevels(list({}), new Set(), catalog, ['/masters/interview-panel', '/masters/interview-types'], 'EDIT');
    const one = changeLevels(two.pages, two.granted, catalog, ['/masters/interview-types'], 'NONE');
    expect([...one.granted].sort()).toEqual([1, 2]);
  });
});

describe('catalog', () => {
  it('lists every module with its submodules and pages once', () => {
    const all = PAGE_MODULES.flatMap((m) => m.groups.flatMap((g) => g.pages.map((x) => x.path)));
    expect(new Set(all).size).toBe(all.length);
    expect(PAGE_MODULES.map((m) => m.label)).toEqual(expect.arrayContaining(['Dashboard', 'Masters', 'Recruitment', 'Employees', 'Workforce', 'Payroll', 'Reports', 'Administration']));
  });
  it('the generated write map is up to date (run scripts/gen-page-api-writes.mjs)', async () => {
    const script = path.join(process.cwd(), 'scripts/gen-page-api-writes.mjs');
    const { generate } = await import(/* @vite-ignore */ `file://${script.replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`);
    const file = fs.readFileSync(path.join(process.cwd(), 'src/lib/pageAccess/apiWrites.generated.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(generate()).toBe(file);
  }, 60_000);
});
