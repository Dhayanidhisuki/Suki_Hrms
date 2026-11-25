/**
 * The Reporting Structure Excel file (Masters > Reporting Structure > Export):
 * the same letterhead workbook every report uses (reportXlsx.ts), three sheets.
 *
 *   Reporting Structure — one row per employee shown on screen
 *   Hierarchy           — the same people in tree order, indented by level
 *   Managers            — each manager with direct reports and team size
 */

import { EMP_ID_LABEL, empId, type EmployeeCodes } from './employeeId';
import type { ActiveFilter, Cell, ReportXlsxSheet } from './reportXlsx';

interface Person extends EmployeeCodes {
  id: number;
  firstName: string;
  lastName: string | null;
}

export interface StructureEmployee extends Person {
  fullName: string;
  reportingManagerId: number | null;
  reportingManager: Person | null;
  secondReportingManager: Person | null;
  designation: string | null;
  department: string | null;
  directReportsCount: number;
  isManager: boolean;
}

export interface StructureNode extends Person {
  designation: string | null;
  department: string | null;
  directReports: StructureNode[];
}

export const NOT_ASSIGNED = 'Not assigned';

const nameOf = (p: Person | null) => (p ? `${p.firstName} ${p.lastName ?? ''}`.trim() : '');
const AMBER = { fill: '#FEF3C7', color: '#B45309', bold: true };
const BLUE = { color: '#1E3A8A', bold: true };

/** Level (1 = top) and everyone under each employee, from the whole tree. */
export function levelsAndTeams(tree: StructureNode[]): Map<number, { level: number; team: number }> {
  const out = new Map<number, { level: number; team: number }>();
  const walk = (n: StructureNode, level: number): number => {
    const team = n.directReports.reduce((s, c) => s + 1 + walk(c, level + 1), 0);
    out.set(n.id, { level, team });
    return team;
  };
  tree.forEach((n) => walk(n, 1));
  return out;
}

export function reportingStructureSheets(
  shown: StructureEmployee[],
  tree: StructureNode[],
  filters: ActiveFilter[] = [],
): ReportXlsxSheet[] {
  const info = levelsAndTeams(tree);
  const shownIds = new Set(shown.map((e) => e.id));

  const list: Cell[][] = shown.map((e) => [
    empId(e),
    e.fullName,
    e.designation,
    e.department,
    info.get(e.id)?.level ?? null,
    e.reportingManager ? empId(e.reportingManager) : '',
    nameOf(e.reportingManager) || NOT_ASSIGNED,
    nameOf(e.secondReportingManager),
    e.directReportsCount,
    info.get(e.id)?.team ?? 0,
    e.isManager ? 'Yes' : 'No',
  ]);

  const hierarchy: Cell[][] = [];
  const walk = (n: StructureNode, level: number, managerName: string) => {
    if (shownIds.has(n.id)) {
      hierarchy.push([
        level,
        `${'    '.repeat(level - 1)}${level > 1 ? '└ ' : ''}${nameOf(n)}`,
        empId(n),
        n.designation,
        n.department,
        managerName,
        n.directReports.length || null,
      ]);
    }
    n.directReports.forEach((c) => walk(c, level + 1, nameOf(n)));
  };
  tree.forEach((n) => walk(n, 1, ''));

  const managers: Cell[][] = shown
    .filter((e) => e.directReportsCount > 0)
    .sort((a, b) => (info.get(a.id)?.level ?? 0) - (info.get(b.id)?.level ?? 0) || b.directReportsCount - a.directReportsCount)
    .map((e) => [empId(e), e.fullName, e.designation, e.department, info.get(e.id)?.level ?? null, nameOf(e.reportingManager) || NOT_ASSIGNED, e.directReportsCount, info.get(e.id)?.team ?? 0]);

  const centre = { center: true };
  const sheets: ReportXlsxSheet[] = [
    {
      headers: [EMP_ID_LABEL, 'Employee Name', 'Designation', 'Department', 'Level', 'Manager Emp ID', 'Reporting Manager', 'Second Reporting Manager', 'Direct Reports', 'Team Size', 'Is Manager'],
      rows: list,
      meta: {
        title: 'Reporting Structure',
        filters,
        columns: [{ width: 11 }, { width: 28 }, { width: 24 }, { width: 22 }, { width: 8, ...centre }, { width: 11 }, { width: 26 }, { width: 26 }, { width: 10, ...centre }, { width: 10, ...centre }, { width: 11, ...centre }],
        cellStyle: (col, v) => (col === 6 && v === NOT_ASSIGNED ? AMBER : col === 10 && v === 'Yes' ? BLUE : null),
      },
    },
    {
      headers: ['Level', 'Employee Name', EMP_ID_LABEL, 'Designation', 'Department', 'Reporting Manager', 'Direct Reports'],
      rows: hierarchy,
      meta: {
        title: 'Hierarchy',
        filters,
        columns: [{ width: 8, ...centre }, { width: 42 }, { width: 11 }, { width: 24 }, { width: 22 }, { width: 26 }, { width: 10, ...centre }],
        cellStyle: (col, v) => (col === 1 && typeof v === 'string' && !v.startsWith(' ') ? BLUE : null),
      },
    },
  ];
  if (managers.length > 0) {
    sheets.push({
      headers: [EMP_ID_LABEL, 'Manager', 'Designation', 'Department', 'Level', 'Reports To', 'Direct Reports', 'Team Size'],
      rows: managers,
      meta: {
        title: 'Managers',
        filters,
        columns: [{ width: 11 }, { width: 28 }, { width: 24 }, { width: 22 }, { width: 8, ...centre }, { width: 26 }, { width: 10, ...centre }, { width: 10, ...centre }],
        cellStyle: (col, v) => (col === 5 && v === NOT_ASSIGNED ? AMBER : null),
      },
    });
  }
  return sheets;
}
