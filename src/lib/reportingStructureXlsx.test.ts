import { describe, expect, it } from 'vitest';
import { NOT_ASSIGNED, reportingStructureSheets, type StructureEmployee, type StructureNode } from './reportingStructureXlsx';

const person = (id: number, firstName: string, lastName: string | null = null) => ({ id, employeeCode: `E${id}`, oldEmployeeCode: `E${id}`, firstName, lastName });
const node = (id: number, firstName: string, directReports: StructureNode[] = []): StructureNode => ({ ...person(id, firstName), designation: 'D', department: 'P', directReports });
const emp = (id: number, firstName: string, manager: number | null, reports: number): StructureEmployee => ({
  ...person(id, firstName),
  fullName: firstName,
  reportingManagerId: manager,
  reportingManager: manager ? person(manager, `M${manager}`) : null,
  secondReportingManager: null,
  designation: 'D',
  department: 'P',
  directReportsCount: reports,
  isManager: reports > 0,
});

const tree = [node(1, 'Boss', [node(2, 'Lead', [node(3, 'Worker')])])];
const flat = [emp(1, 'Boss', null, 1), emp(2, 'Lead', 1, 1), emp(3, 'Worker', 2, 0)];

describe('reportingStructureSheets', () => {
  it('lists each employee with Emp ID, level, manager and team size', () => {
    const [list] = reportingStructureSheets(flat, tree);
    expect(list.rows.map((r) => [r[0], r[4], r[6], r[8], r[9]])).toEqual([
      ['E1', 1, NOT_ASSIGNED, 1, 2],
      ['E2', 2, 'M1', 1, 1],
      ['E3', 3, 'M2', 0, 0],
    ]);
    expect(list.headers).not.toContain('Reference ID');
  });

  it('puts the hierarchy in tree order, indented by level', () => {
    const hierarchy = reportingStructureSheets(flat, tree)[1];
    expect(hierarchy.rows.map((r) => String(r[1]).trim())).toEqual(['Boss', '└ Lead', '└ Worker']);
    expect(String(hierarchy.rows[2][1]).startsWith(' '.repeat(8))).toBe(true);
  });

  it('keeps to the filtered employees and drops the Managers sheet when there are none', () => {
    const sheets = reportingStructureSheets([flat[2]], tree);
    expect(sheets.map((s) => s.meta.title)).toEqual(['Reporting Structure', 'Hierarchy']);
    expect(sheets[1].rows).toHaveLength(1);
  });
});
