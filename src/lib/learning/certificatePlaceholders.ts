/**
 * The {{placeholders}} a certificate template may use (typed into the built-in
 * wording, or into an uploaded PDF design). Matching ignores case, spaces and
 * punctuation: {{Employee Name}}, {{employee_name}} and {{EmployeeName}} are one.
 */

export type CertificateValueKey =
  | 'employeeName' | 'employeeCode' | 'courseTitle' | 'mode' | 'completedOn' | 'hours'
  | 'certificateNumber' | 'issueDate' | 'expiryDate' | 'companyName' | 'signatoryName' | 'signatoryTitle';

export const CERTIFICATE_PLACEHOLDERS: Array<{ key: CertificateValueKey; label: string; aliases: string[] }> = [
  { key: 'employeeName', label: 'Employee Name', aliases: ['name'] },
  { key: 'employeeCode', label: 'Employee ID', aliases: ['employee code', 'emp id'] },
  { key: 'courseTitle', label: 'Course Name', aliases: ['course', 'course title', 'program', 'program name', 'training', 'training name'] },
  { key: 'mode', label: 'Training Mode', aliases: ['mode', 'training type'] },
  { key: 'completedOn', label: 'Completion Date', aliases: ['completed on', 'date'] },
  { key: 'hours', label: 'Duration', aliases: ['hours'] },
  { key: 'certificateNumber', label: 'Certificate No', aliases: ['certificate number', 'cert no'] },
  { key: 'issueDate', label: 'Issue Date', aliases: ['issued on'] },
  { key: 'expiryDate', label: 'Valid Until', aliases: ['expiry date', 'valid till'] },
  { key: 'companyName', label: 'Company Name', aliases: ['company'] },
  { key: 'signatoryName', label: 'Signatory Name', aliases: ['signatory'] },
  { key: 'signatoryTitle', label: 'Signatory Title', aliases: ['signatory designation'] },
];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function certificatePlaceholder(label: string): CertificateValueKey | null {
  const wanted = plain(label);
  return CERTIFICATE_PLACEHOLDERS.find((p) => [p.label, ...p.aliases].some((a) => plain(a) === wanted))?.key ?? null;
}

/** Replaces {{Label}} with its value; an unknown placeholder prints as nothing. */
export function fillPlaceholders(text: string, values: Partial<Record<CertificateValueKey, string>>): string {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, label: string) => {
    const key = certificatePlaceholder(label);
    return key ? values[key] ?? '' : '';
  });
}
