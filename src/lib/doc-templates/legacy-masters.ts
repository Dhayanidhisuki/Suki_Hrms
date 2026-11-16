/**
 * The old Appointment Templates master (Masters → Recruitment) folded into the
 * editable Appointment Order template: each old template's text becomes the
 * section's wording, the most general one the default, the others variants
 * whose rules are the old template's department / designation / employment
 * type. Old {Placeholders} are renamed to the editor's {{Placeholders}}.
 * The result opens as a draft — nothing prints differently until published.
 */

import { prisma } from '@/lib/prisma';
import { EMPTY_RULES, defaultContent, newId, type LetterContent, type SectionVariant } from './content';

/** Old appointment-master placeholder → the editor's name. */
const LEGACY_NAMES: Record<string, string> = {
  CandidateName: 'Employee Name',
  CompanyName: 'Company Name',
  Designation: 'Designation',
  Department: 'Department',
  JoiningDate: 'Date of Joining',
  CTC: 'Annual CTC',
  EmploymentType: 'Employee Type',
  ProbationMonths: 'Probation Period',
  ReportingManager: 'Reporting Manager',
  WorkLocation: 'Work Location',
  AppointmentNo: 'Reference No',
  Date: 'Letter Date',
};

/** "Dear {CandidateName}" / "{{CandidateName}}" → "Dear {{Employee Name}}". */
export function convertLegacyBody(body: string): string {
  return body
    .replace(/\r\n/g, '\n')
    .replace(/\{\{\s*([A-Za-z]+)\s*\}\}|\{\s*([A-Za-z]+)\s*\}/g, (_m, a: string, b: string) => {
      const name = a ?? b;
      return `{{${LEGACY_NAMES[name] ?? name}}}`;
    })
    .trim();
}

export async function legacyAppointmentContent(): Promise<{ count: number; content: LetterContent } | null> {
  const rows = await prisma.appointmentTemplate.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { id: 'asc' },
    select: { templateName: true, body: true, departmentId: true, designationId: true, employmentType: true },
  });
  if (!rows.length) return null;
  const specificity = (r: (typeof rows)[number]) => Number(Boolean(r.designationId)) * 4 + Number(Boolean(r.departmentId)) * 2 + Number(Boolean(r.employmentType));
  const sorted = [...rows].sort((a, b) => specificity(a) - specificity(b));
  const [general, ...specific] = sorted;
  const variants: SectionVariant[] = specific.map((r) => ({
    id: newId('v'),
    label: r.templateName,
    rules: {
      ...EMPTY_RULES,
      designationIds: r.designationId ? [r.designationId] : [],
      departmentIds: r.departmentId ? [r.departmentId] : [],
      employmentTypes: r.employmentType ? [r.employmentType] : [],
    },
    body: convertLegacyBody(r.body),
  }));
  const base = defaultContent('APPOINTMENT_LETTER') as LetterContent;
  return {
    count: rows.length,
    content: {
      ...base,
      // The old texts carry their own greeting ("Dear …").
      greeting: '',
      sections: [{ id: 'appointment', heading: 'Appointment', showHeading: false, body: convertLegacyBody(general.body), variants }],
    },
  };
}
