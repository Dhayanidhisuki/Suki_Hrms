import { describe, expect, it } from 'vitest';
import { MANAGED_PATHS, levelFor, type PageAccess } from './catalog';
import { EMPLOYEE_TABS, employeeTabAccessKey, employeeTabForApi, employeeTabLevel, employeeTabRefusal } from './employeeTabs';

const list = (open: PageAccess): PageAccess => ({ ...Object.fromEntries([...MANAGED_PATHS].map((p) => [p, 'NONE' as const])), ...open });
const tab = (key: string) => employeeTabAccessKey(key);

describe('employee profile tab levels', () => {
  it('no list = every tab Edit (follows module permissions)', () => {
    for (const t of EMPLOYEE_TABS) expect(employeeTabLevel(t.key, null)).toBe('EDIT');
  });
  it('a tab the list does not mention follows Employee Master', () => {
    expect(employeeTabLevel('salary', list({ '/employees': 'EDIT' }))).toBe('EDIT');
    expect(employeeTabLevel('salary', list({ '/employees': 'VIEW' }))).toBe('VIEW');
    expect(employeeTabLevel('salary', list({}))).toBe('NONE');
  });
  it('a tab can be narrowed but never opened beyond Employee Master', () => {
    const a = list({ '/employees': 'EDIT', [tab('salary')]: 'NONE', [tab('job_profile')]: 'VIEW' });
    expect(employeeTabLevel('salary', a)).toBe('NONE');
    expect(employeeTabLevel('job_profile', a)).toBe('VIEW');
    expect(employeeTabLevel('basic', a)).toBe('EDIT');
    expect(employeeTabLevel('kyc', list({ '/employees': 'VIEW', [tab('kyc')]: 'EDIT' }))).toBe('VIEW');
  });
  it('tab keys never change a real page’s level', () => {
    const a = list({ '/employees': 'EDIT', [tab('salary')]: 'NONE' });
    expect(levelFor('/employees/123', a)).toBe('EDIT');
    expect(levelFor('/employees/:id/tab/salary', a)).toBe('EDIT');
  });
});

describe('employee tab APIs', () => {
  it('maps profile APIs to their tab', () => {
    expect(employeeTabForApi('/api/employees/12/salary')?.key).toBe('salary');
    expect(employeeTabForApi('/api/employees/12/salary/34')?.key).toBe('salary');
    expect(employeeTabForApi('/api/employees/12/salary/breakup')?.key).toBe('salary');
    expect(employeeTabForApi('/api/employees/12/ctc')?.key).toBe('salary');
    expect(employeeTabForApi('/api/employees/12/lifecycle/job-history')?.key).toBe('job_profile');
    expect(employeeTabForApi('/api/employees/12/emergency-contacts/5')?.key).toBe('personal');
    expect(employeeTabForApi('/api/employees/12/kyc/reveal')?.key).toBe('kyc');
  });
  it('leaves the header, lifecycle and non-employee routes alone', () => {
    for (const p of ['/api/employees', '/api/employees/12', '/api/employees/12/lifecycle', '/api/employees/12/lifecycle/transition', '/api/employees/12/photo', '/api/employees/bulk-upload/template', '/api/employees/activity', '/api/employees/12/salaryx']) {
      expect(employeeTabForApi(p)).toBeNull();
    }
  });
  it('Hidden refuses reads and writes; Read only refuses writes only', () => {
    const a = list({ '/employees': 'EDIT', [tab('salary')]: 'NONE', [tab('kyc')]: 'VIEW' });
    expect(employeeTabRefusal('/api/employees/12/salary', 'GET', a)).toMatch(/cannot see/);
    expect(employeeTabRefusal('/api/employees/12/ctc', 'GET', a)).toMatch(/cannot see/);
    expect(employeeTabRefusal('/api/employees/12/kyc', 'GET', a)).toBeNull();
    expect(employeeTabRefusal('/api/employees/12/kyc', 'PUT', a)).toMatch(/not change/);
    expect(employeeTabRefusal('/api/employees/12/kyc/reveal', 'POST', a)).toBeNull();
    expect(employeeTabRefusal('/api/employees/12/basic', 'PUT', a)).toBeNull();
    expect(employeeTabRefusal('/api/employees/12', 'PUT', a)).toBeNull();
  });
});
