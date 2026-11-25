/** Shapes returned by GET /api/masters/cost-structure (Cost Centres & Projects page). */

export type Kind = 'cc' | 'project';

/** id 0 = the employees with none; project id -1 = employees whose projects total below 100%. */
export interface Selection {
  kind: Kind;
  id: number;
}

export interface CostCentreRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  departmentId: number | null;
  departmentName: string | null;
  ownerEmpId: number | null;
  ownerName: string | null;
  glCode: string | null;
  glName: string | null;
}

export interface ProjectRow {
  id: number;
  code: string;
  name: string;
  clientName: string | null;
  isActive: boolean;
}

export interface EmployeeProject {
  id: number;
  projectId: number;
  percent: number;
  from: string;
  to: string | null;
  status: 'upcoming' | 'active' | 'ended';
}

export interface StructureEmployee {
  id: number;
  empId: string;
  name: string;
  department: string | null;
  costCentreId: number | null;
  projects: EmployeeProject[];
}

export interface PayrollRunRef {
  id: number;
  year: number;
  month: number;
  status: string;
}

export interface CostRunLine {
  employeeId: number;
  costCentreId: number | null;
  gross: number;
  shares: { projectId: number; percentage: number }[];
}

export interface CostStructure {
  costCentres: CostCentreRow[];
  projects: ProjectRow[];
  employees: StructureEmployee[];
  can: { editMaster: boolean; assignCostCentre: boolean; seeCost: boolean };
  /** null when the login may not see payroll. */
  cost: { runs: PayrollRunRef[]; run: PayrollRunRef | null; lines: CostRunLine[] } | null;
}

export const activeProjects = (e: StructureEmployee) => e.projects.filter((p) => p.status === 'active');
export const activePercent = (e: StructureEmployee) => activeProjects(e).reduce((s, p) => s + p.percent, 0);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const runLabel = (r: PayrollRunRef) => `${MONTHS[r.month - 1]} ${r.year}`;
