/**
 * Industry presets for the Performance module — a starter KPI library per
 * role plus the cycle settings each industry typically runs with.
 * Research behind the numbers: docs/PERFORMANCE_INDUSTRY_ENHANCEMENT_2026-11-16.md.
 *
 *   Manufacturing — monthly KPIs entered by the HOD / supervisor, 80% KPI :
 *   20% behaviour (safety & 5S, discipline, teamwork, quality mindset), the
 *   monthly score feeds the PMS incentive, Self → Manager → HR chain.
 *   IT — quarterly / monthly delivery KPIs, 70% goals : 30% competencies,
 *   skip-level reviewer, soft 10/20/40/20/10 distribution for calibration.
 *
 * Targets are starting points (vendor / practitioner benchmarks), meant to be
 * edited per plant or team after import — the KPI master stays editable.
 * Every weightage set obeys Model A: KRAs Σ 100 per role, KPIs Σ 100 per KRA.
 */

import type { MeasurementFrequency, MeasurementType } from './measurement';
import type { AssessmentChainType } from './assessmentWorkflow';

export const INDUSTRIES = ['MANUFACTURING', 'IT'] as const;
export type Industry = (typeof INDUSTRIES)[number];

export const KPI_AGGREGATIONS = ['AVERAGE', 'SUM', 'LATEST'] as const;
export type KpiAggregation = (typeof KPI_AGGREGATIONS)[number];
export const AGGREGATION_LABEL: Record<KpiAggregation, string> = {
  AVERAGE: 'Average of months',
  SUM: 'Total of months',
  LATEST: 'Latest month',
};

export interface LibraryKpi {
  code: string;
  name: string;
  description: string;
  measurementType: MeasurementType;
  unit: string;
  target: number;
  weightage: number;
  frequency: MeasurementFrequency;
  aggregation: KpiAggregation;
  dataSource: string;
}

export interface LibraryKra {
  code: string;
  name: string;
  description: string;
  category: string;
  weightage: number;
  kpis: LibraryKpi[];
}

export interface RolePack {
  key: string;
  /** Built-in packs are MANUFACTURING / IT; a company's own pack may also be OTHER. */
  industry: Industry | 'OTHER';
  role: string;
  description: string;
  templateCode: string;
  kras: LibraryKra[];
}

export interface CompetencyPreset {
  code: string;
  name: string;
  description: string;
  weightage: number;
}

export interface IndustryPreset {
  industry: Industry;
  label: string;
  summary: string;
  chainType: AssessmentChainType;
  selfAssessmentDeadlineDays: number;
  kpiWeightPct: number;
  competencyWeightPct: number;
  competencies: CompetencyPreset[];
  /** Soft distribution guideline by rating-band grade (warn only), or null for none. */
  distributionGuideline: Record<string, number> | null;
}

const k = (
  code: string, name: string, description: string, measurementType: MeasurementType, unit: string,
  target: number, weightage: number, aggregation: KpiAggregation, dataSource: string, frequency: MeasurementFrequency = 'MONTHLY',
): LibraryKpi => ({ code, name, description, measurementType, unit, target, weightage, frequency, aggregation, dataSource });

// ── Manufacturing ────────────────────────────────────────────────────────────
const MANUFACTURING_PACKS: RolePack[] = [
  {
    key: 'MFG-CNC', industry: 'MANUFACTURING', role: 'CNC / Machine Operator', templateCode: 'GT-MFG-CNC',
    description: 'Shop-floor operator on CNC / VMC / turning machines. 3-5 KPIs, captured per shift and rolled up monthly.',
    kras: [
      { code: 'MFG-CNC-PROD', name: 'Machine Productivity', category: 'Productivity', weightage: 40,
        description: 'Output and equipment effectiveness on the assigned machines.',
        kpis: [
          k('MFG-CNC-OEE', 'OEE', 'Availability × Performance × Quality for the assigned machines.', 'HIGHER_IS_BETTER', '%', 75, 50, 'AVERAGE', 'Machine log / MES'),
          k('MFG-CNC-OUT', 'Output vs Plan', 'Good parts produced ÷ planned parts for the month.', 'HIGHER_IS_BETTER', '%', 100, 50, 'AVERAGE', 'Production report'),
        ] },
      { code: 'MFG-CNC-QUAL', name: 'Quality of Work', category: 'Quality', weightage: 40,
        description: 'Right-first-time parts and minimum scrap / rework.',
        kpis: [
          k('MFG-CNC-FPY', 'First Pass Yield', 'Parts accepted at first inspection ÷ parts produced.', 'HIGHER_IS_BETTER', '%', 98, 50, 'AVERAGE', 'Inspection report'),
          k('MFG-CNC-SCRAP', 'Scrap Rate', 'Scrapped parts ÷ parts produced (0 = best).', 'LOWER_IS_BETTER', '%', 1, 30, 'AVERAGE', 'Scrap register'),
          k('MFG-CNC-REWORK', 'Rework Rate', 'Parts sent for rework ÷ parts produced.', 'LOWER_IS_BETTER', '%', 2, 20, 'AVERAGE', 'Rework register'),
        ] },
      { code: 'MFG-CNC-SAFE', name: 'Safety & Attendance', category: 'Safety', weightage: 20,
        description: 'Safe working and reliable presence on shift.',
        kpis: [
          k('MFG-CNC-SAFEC', 'Safety Compliance', 'PPE, LOTO and safety-checklist compliance in audits.', 'HIGHER_IS_BETTER', '%', 100, 50, 'AVERAGE', 'Safety audit'),
          k('MFG-CNC-ATT', 'Attendance', 'Days present ÷ scheduled working days.', 'HIGHER_IS_BETTER', '%', 95, 50, 'AVERAGE', 'HRMS attendance'),
        ] },
    ],
  },
  {
    key: 'MFG-QI', industry: 'MANUFACTURING', role: 'Quality Inspector', templateCode: 'GT-MFG-QI',
    description: 'In-process and final inspection, NCR handling, gauge control (AS9100 / ISO 9001 environment).',
    kras: [
      { code: 'MFG-QI-INSP', name: 'Inspection Effectiveness', category: 'Quality', weightage: 60,
        description: 'Catch defects before they leave the plant, on time.',
        kpis: [
          k('MFG-QI-ONTIME', 'Inspection On Time', 'Inspections completed within the planned time.', 'HIGHER_IS_BETTER', '%', 98, 40, 'AVERAGE', 'Inspection log'),
          k('MFG-QI-PPM', 'Customer PPM', 'Defective parts found by the customer per million shipped (0 = best).', 'LOWER_IS_BETTER', 'PPM', 50, 60, 'AVERAGE', 'Customer complaints'),
        ] },
      { code: 'MFG-QI-SYS', name: 'Quality System', category: 'Compliance', weightage: 40,
        description: 'NCR closure and gauge / calibration discipline.',
        kpis: [
          k('MFG-QI-NCR', 'NCR Closed On Time', 'Non-conformance reports closed by their due date.', 'HIGHER_IS_BETTER', '%', 90, 50, 'AVERAGE', 'NCR register'),
          k('MFG-QI-CAL', 'Gauge Calibration Compliance', 'Gauges in use with valid calibration.', 'HIGHER_IS_BETTER', '%', 100, 50, 'AVERAGE', 'Calibration register'),
        ] },
    ],
  },
  {
    key: 'MFG-MAINT', industry: 'MANUFACTURING', role: 'Maintenance Technician', templateCode: 'GT-MFG-MAINT',
    description: 'Preventive and breakdown maintenance of machines and utilities.',
    kras: [
      { code: 'MFG-MT-PM', name: 'Preventive Maintenance', category: 'Reliability', weightage: 50,
        description: 'Planned maintenance done on schedule.',
        kpis: [
          k('MFG-MT-PMC', 'PM Compliance', 'Preventive maintenance jobs done on time ÷ scheduled.', 'HIGHER_IS_BETTER', '%', 95, 60, 'AVERAGE', 'CMMS / PM schedule'),
          k('MFG-MT-MTBF', 'MTBF', 'Mean time between failures of critical machines.', 'HIGHER_IS_BETTER', 'Hours', 200, 40, 'AVERAGE', 'Breakdown register'),
        ] },
      { code: 'MFG-MT-BD', name: 'Breakdown Response', category: 'Reliability', weightage: 50,
        description: 'Fast, lasting repair when a machine stops.',
        kpis: [
          k('MFG-MT-MTTR', 'MTTR', 'Mean time to repair a breakdown (lower is better).', 'LOWER_IS_BETTER', 'Hours', 2.5, 60, 'AVERAGE', 'Breakdown register'),
          k('MFG-MT-REPEAT', 'Repeat Breakdowns', 'Same fault recurring within 30 days, per month (0 = best).', 'LOWER_IS_BETTER', 'Count', 1, 40, 'AVERAGE', 'Breakdown register'),
        ] },
    ],
  },
  {
    key: 'MFG-SUP', industry: 'MANUFACTURING', role: 'Production Supervisor', templateCode: 'GT-MFG-SUP',
    description: 'Runs a line or shift: output, people, safety.',
    kras: [
      { code: 'MFG-SUP-DEL', name: 'Line Delivery', category: 'Productivity', weightage: 50,
        description: 'Plan achieved on time with good equipment effectiveness.',
        kpis: [
          k('MFG-SUP-SA', 'Schedule Adherence', 'Orders completed as per the production plan.', 'HIGHER_IS_BETTER', '%', 95, 50, 'AVERAGE', 'Production plan'),
          k('MFG-SUP-OEE', 'Line OEE', 'OEE of the line / shift.', 'HIGHER_IS_BETTER', '%', 75, 50, 'AVERAGE', 'MES / machine log'),
        ] },
      { code: 'MFG-SUP-PPL', name: 'People & Safety', category: 'Safety', weightage: 50,
        description: 'Safe shift, utilised and present team.',
        kpis: [
          k('MFG-SUP-SAFE', 'Shift Safety Compliance', 'Safety audit score for the shift (LTI-free month = 100).', 'HIGHER_IS_BETTER', '%', 100, 40, 'AVERAGE', 'Safety audit'),
          k('MFG-SUP-UTIL', 'Manpower Utilisation', 'Productive hours ÷ available hours of the team.', 'HIGHER_IS_BETTER', '%', 90, 30, 'AVERAGE', 'Shift report'),
          k('MFG-SUP-ATT', 'Team Attendance', 'Average attendance of the team.', 'HIGHER_IS_BETTER', '%', 95, 30, 'AVERAGE', 'HRMS attendance'),
        ] },
    ],
  },
  {
    key: 'MFG-STORES', industry: 'MANUFACTURING', role: 'Stores / Inventory', templateCode: 'GT-MFG-STORES',
    description: 'Receipts, issues and stock accuracy.',
    kras: [
      { code: 'MFG-ST-ACC', name: 'Inventory Accuracy', category: 'Inventory', weightage: 60,
        description: 'System stock matches physical stock.',
        kpis: [
          k('MFG-ST-IRA', 'Inventory Record Accuracy', 'Items whose system qty matches physical count.', 'HIGHER_IS_BETTER', '%', 98, 60, 'AVERAGE', 'Cycle count'),
          k('MFG-ST-CCC', 'Cycle Count Compliance', 'Scheduled cycle counts completed.', 'HIGHER_IS_BETTER', '%', 95, 40, 'AVERAGE', 'Cycle count plan'),
        ] },
      { code: 'MFG-ST-SVC', name: 'Material Service', category: 'Service', weightage: 40,
        description: 'Material issued and receipts posted on time.',
        kpis: [
          k('MFG-ST-ISSUE', 'Material Issue On Time', 'Material requests issued within the agreed time.', 'HIGHER_IS_BETTER', '%', 98, 50, 'AVERAGE', 'Issue register'),
          k('MFG-ST-GRN', 'GRN Posting Time', 'Average hours from receipt to GRN posting.', 'LOWER_IS_BETTER', 'Hours', 24, 50, 'AVERAGE', 'ERP'),
        ] },
    ],
  },
  {
    key: 'MFG-ENG', industry: 'MANUFACTURING', role: 'Production / Quality Engineer', templateCode: 'GT-MFG-ENG',
    description: 'Process capability, corrective action and cost of poor quality.',
    kras: [
      { code: 'MFG-EN-PROC', name: 'Process Capability', category: 'Quality', weightage: 50,
        description: 'Stable, capable processes on critical characteristics.',
        kpis: [
          k('MFG-EN-CPK', 'Cpk on Critical Features', 'Process capability index of key characteristics.', 'HIGHER_IS_BETTER', 'Cpk', 1.33, 60, 'LATEST', 'SPC study'),
          k('MFG-EN-COPQ', 'Cost of Poor Quality', 'Scrap + rework + warranty cost (₹ lakhs per month).', 'LOWER_IS_BETTER', '₹ lakhs', 2, 40, 'AVERAGE', 'Finance / QA'),
        ] },
      { code: 'MFG-EN-IMP', name: 'Corrective Action & Improvement', category: 'Improvement', weightage: 50,
        description: 'Close problems for good and improve the process.',
        kpis: [
          k('MFG-EN-CAPA', 'CAPA / 8D Closed On Time', 'Corrective actions closed by due date.', 'HIGHER_IS_BETTER', '%', 90, 60, 'AVERAGE', 'CAPA register'),
          k('MFG-EN-KAIZEN', 'Improvement Projects Completed', 'Kaizen / improvement projects completed in the cycle.', 'HIGHER_IS_BETTER', 'Count', 4, 40, 'SUM', 'Kaizen register', 'QUARTERLY'),
        ] },
    ],
  },
];

// ── IT / software ────────────────────────────────────────────────────────────
const IT_PACKS: RolePack[] = [
  {
    key: 'IT-DEV', industry: 'IT', role: 'Software Developer', templateCode: 'GT-IT-DEV',
    description: 'Builds and maintains product features. Team-level DORA metrics are kept out of individual KPIs.',
    kras: [
      { code: 'IT-DEV-DEL', name: 'Delivery', category: 'Delivery', weightage: 50,
        description: 'Committed work delivered on time.',
        kpis: [
          k('IT-DEV-COMMIT', 'Sprint Commitment Met', 'Story points delivered ÷ committed per sprint.', 'HIGHER_IS_BETTER', '%', 90, 60, 'AVERAGE', 'Jira'),
          k('IT-DEV-REVIEW', 'Code Review Turnaround', 'Average hours to review a teammate\'s pull request.', 'LOWER_IS_BETTER', 'Hours', 24, 40, 'AVERAGE', 'Git / Jira'),
        ] },
      { code: 'IT-DEV-QUAL', name: 'Code Quality', category: 'Quality', weightage: 35,
        description: 'Few escaped defects, well-tested code.',
        kpis: [
          k('IT-DEV-ESC', 'Production Defects Introduced', 'Defects traced to own changes found in production (0 = best).', 'LOWER_IS_BETTER', 'Count', 2, 60, 'SUM', 'Jira', 'QUARTERLY'),
          k('IT-DEV-COV', 'Unit Test Coverage', 'Coverage on owned modules.', 'HIGHER_IS_BETTER', '%', 80, 40, 'LATEST', 'CI report'),
        ] },
      { code: 'IT-DEV-GROW', name: 'Learning & Growth', category: 'Development', weightage: 15,
        description: 'Skills kept current.',
        kpis: [
          k('IT-DEV-CERT', 'Certifications / Courses Completed', 'Approved courses or certifications completed in the cycle.', 'HIGHER_IS_BETTER', 'Count', 2, 100, 'SUM', 'LMS', 'HALF_YEARLY'),
        ] },
    ],
  },
  {
    key: 'IT-QA', industry: 'IT', role: 'QA / Test Engineer', templateCode: 'GT-IT-QA',
    description: 'Manual and automated testing, release quality.',
    kras: [
      { code: 'IT-QA-EFF', name: 'Test Effectiveness', category: 'Quality', weightage: 60,
        description: 'Defects caught before release.',
        kpis: [
          k('IT-QA-LEAK', 'Defect Leakage', 'Production defects ÷ total defects found (lower is better).', 'LOWER_IS_BETTER', '%', 5, 60, 'AVERAGE', 'Jira'),
          k('IT-QA-REJ', 'Defect Rejection Rate', 'Logged defects rejected as invalid.', 'LOWER_IS_BETTER', '%', 10, 40, 'AVERAGE', 'Jira'),
        ] },
      { code: 'IT-QA-EXEC', name: 'Test Execution & Automation', category: 'Delivery', weightage: 40,
        description: 'Testing finished on time, more of it automated.',
        kpis: [
          k('IT-QA-ONTIME', 'Test Cycles On Time', 'Test cycles completed by the planned date.', 'HIGHER_IS_BETTER', '%', 95, 50, 'AVERAGE', 'Test management tool'),
          k('IT-QA-AUTO', 'Automation Coverage', 'Regression cases automated.', 'HIGHER_IS_BETTER', '%', 60, 50, 'LATEST', 'Automation report'),
        ] },
    ],
  },
  {
    key: 'IT-DEVOPS', industry: 'IT', role: 'DevOps / SRE', templateCode: 'GT-IT-DEVOPS',
    description: 'Release pipeline, infrastructure reliability and incident response.',
    kras: [
      { code: 'IT-OPS-REL', name: 'Reliability', category: 'Reliability', weightage: 60,
        description: 'Services available and restored fast.',
        kpis: [
          k('IT-OPS-UPTIME', 'Service Uptime', 'Availability of owned services.', 'HIGHER_IS_BETTER', '%', 99.9, 50, 'AVERAGE', 'Monitoring'),
          k('IT-OPS-MTTR', 'Time to Restore', 'Average hours to restore service after an incident.', 'LOWER_IS_BETTER', 'Hours', 1, 50, 'AVERAGE', 'Incident tool'),
        ] },
      { code: 'IT-OPS-CHG', name: 'Change & Service', category: 'Delivery', weightage: 40,
        description: 'Safe releases and requests within SLA.',
        kpis: [
          k('IT-OPS-DEPLOY', 'Deployment Success Rate', 'Deployments without rollback or hotfix.', 'HIGHER_IS_BETTER', '%', 95, 50, 'AVERAGE', 'CI/CD'),
          k('IT-OPS-SLA', 'Infra Requests Within SLA', 'Tickets resolved within SLA.', 'HIGHER_IS_BETTER', '%', 95, 50, 'AVERAGE', 'Ticketing tool'),
        ] },
    ],
  },
  {
    key: 'IT-SUPPORT', industry: 'IT', role: 'Support Engineer', templateCode: 'GT-IT-SUPPORT',
    description: 'Customer / application support desk.',
    kras: [
      { code: 'IT-SUP-RES', name: 'Resolution', category: 'Service', weightage: 60,
        description: 'Tickets fixed fast and first time.',
        kpis: [
          k('IT-SUP-FCR', 'First Contact Resolution', 'Tickets resolved without re-open or escalation.', 'HIGHER_IS_BETTER', '%', 75, 40, 'AVERAGE', 'Ticketing tool'),
          k('IT-SUP-SLA', 'SLA Compliance', 'Tickets resolved within SLA.', 'HIGHER_IS_BETTER', '%', 90, 30, 'AVERAGE', 'Ticketing tool'),
          k('IT-SUP-ART', 'Average Resolution Time', 'Average hours to resolve a ticket.', 'LOWER_IS_BETTER', 'Hours', 8, 30, 'AVERAGE', 'Ticketing tool'),
        ] },
      { code: 'IT-SUP-CX', name: 'Customer Experience', category: 'Customer', weightage: 40,
        description: 'Customers rate the help highly.',
        kpis: [
          k('IT-SUP-CSAT', 'CSAT', 'Average customer satisfaction rating (1-5).', 'RATING_1_5', 'Rating', 4.5, 100, 'AVERAGE', 'Survey'),
        ] },
    ],
  },
  {
    key: 'IT-PM', industry: 'IT', role: 'Project / Delivery Manager', templateCode: 'GT-IT-PM',
    description: 'Delivers projects on time and budget with a happy client and team.',
    kras: [
      { code: 'IT-PM-DEL', name: 'Project Delivery', category: 'Delivery', weightage: 50,
        description: 'Milestones and effort on plan.',
        kpis: [
          k('IT-PM-MILE', 'Milestones On Time', 'Milestones delivered by the committed date.', 'HIGHER_IS_BETTER', '%', 90, 60, 'AVERAGE', 'Project plan'),
          k('IT-PM-EFFORT', 'Effort Variance', 'Absolute % difference between planned and actual effort.', 'LOWER_IS_BETTER', '%', 10, 40, 'AVERAGE', 'Timesheets'),
        ] },
      { code: 'IT-PM-CLT', name: 'Client & Business', category: 'Customer', weightage: 30,
        description: 'Satisfied client, billable team.',
        kpis: [
          k('IT-PM-CSAT', 'Client CSAT', 'Client satisfaction rating (1-5).', 'RATING_1_5', 'Rating', 4.5, 50, 'LATEST', 'Client survey', 'QUARTERLY'),
          k('IT-PM-UTIL', 'Billable Utilisation', 'Billable hours ÷ available hours of the team.', 'HIGHER_IS_BETTER', '%', 80, 50, 'AVERAGE', 'Timesheets'),
        ] },
      { code: 'IT-PM-TEAM', name: 'Team Health', category: 'People', weightage: 20,
        description: 'Team retained and growing.',
        kpis: [
          k('IT-PM-ATTR', 'Team Attrition', 'Annualised attrition of the project team (lower is better).', 'LOWER_IS_BETTER', '%', 10, 100, 'LATEST', 'HRMS', 'QUARTERLY'),
        ] },
    ],
  },
];

export const ROLE_PACKS: RolePack[] = [...MANUFACTURING_PACKS, ...IT_PACKS];

export const INDUSTRY_PRESETS: Record<Industry, IndustryPreset> = {
  MANUFACTURING: {
    industry: 'MANUFACTURING',
    label: 'Manufacturing',
    summary: 'Monthly KPIs entered by the HOD / supervisor; 80% KPI : 20% behaviour; monthly score suggests the PMS incentive %.',
    chainType: 'SELF_MANAGER_HR',
    selfAssessmentDeadlineDays: 5,
    kpiWeightPct: 80,
    competencyWeightPct: 20,
    competencies: [
      { code: 'SAFETY_5S', name: 'Safety & 5S', description: 'Follows PPE, LOTO and 5S standards; reports unsafe conditions.', weightage: 30 },
      { code: 'DISCIPLINE', name: 'Discipline & Punctuality', description: 'On time, follows shift rules and work instructions.', weightage: 25 },
      { code: 'QUALITY_MINDSET', name: 'Quality Mindset', description: 'First-time-right work; stops and escalates when in doubt.', weightage: 25 },
      { code: 'TEAMWORK', name: 'Teamwork', description: 'Helps the line, shares knowledge, supports shift handover.', weightage: 20 },
    ],
    distributionGuideline: null,
  },
  IT: {
    industry: 'IT',
    label: 'IT / Software',
    summary: 'Goals plus competencies at 70 : 30, skip-level reviewer, soft 10/20/40/20/10 distribution checked at calibration.',
    chainType: 'SELF_MANAGER_REVIEWER_HR',
    selfAssessmentDeadlineDays: 10,
    kpiWeightPct: 70,
    competencyWeightPct: 30,
    competencies: [
      { code: 'OWNERSHIP', name: 'Ownership & Accountability', description: 'Owns outcomes end to end; follows through without reminders.', weightage: 25 },
      { code: 'COLLABORATION', name: 'Collaboration', description: 'Works across teams, reviews and helps peers.', weightage: 20 },
      { code: 'COMMUNICATION', name: 'Communication', description: 'Clear written and verbal updates; raises risks early.', weightage: 20 },
      { code: 'CUSTOMER_FOCUS', name: 'Customer Focus', description: 'Understands the user / client need behind the task.', weightage: 20 },
      { code: 'LEARNING', name: 'Learning Agility', description: 'Picks up new technology and applies feedback.', weightage: 15 },
    ],
    distributionGuideline: { 'A+': 10, A: 20, B: 40, C: 20, D: 10 },
  },
};

export function isIndustry(value: unknown): value is Industry {
  return typeof value === 'string' && (INDUSTRIES as readonly string[]).includes(value);
}

export function isAggregation(value: unknown): value is KpiAggregation {
  return typeof value === 'string' && (KPI_AGGREGATIONS as readonly string[]).includes(value);
}

/** Roll monthly actuals up into one assessment actual, per the KPI's aggregation rule. */
export function aggregateActuals(
  values: Array<{ year: number; month: number; actualValue: number }>,
  aggregation: string,
): number | null {
  if (values.length === 0) return null;
  if (aggregation === 'SUM') return Number(values.reduce((s, v) => s + v.actualValue, 0).toFixed(4));
  if (aggregation === 'LATEST') {
    const latest = [...values].sort((a, b) => b.year - a.year || b.month - a.month)[0];
    return latest.actualValue;
  }
  return Number((values.reduce((s, v) => s + v.actualValue, 0) / values.length).toFixed(4));
}
