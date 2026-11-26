// ACE client Excel → HRMS master names: fixes typos and maps obvious aliases to
// the master that already exists, so a near-duplicate is never created.
// Shared by ace-add-masters-and-rows.mts and ace-update-from-excel.mts.
const DEPT_ALIAS: Record<string, string> = {
  STORE: 'STORES',
  HK: 'HOUSE KEEPING',
  'POWDER COTING': 'POWDER COATING',
  HR: 'HR & ADMIN',
};

export function masterName(table: 'Department' | 'Designation', raw: string): string {
  let n = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!n || n === '-') return '';
  if (table === 'Department') return DEPT_ALIAS[n] ?? n;
  n = n
    .replace(/TECHNICAIN/g, 'TECHNICIAN')
    .replace(/EXCUTIVE/g, 'EXECUTIVE')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/^TRAINE$/, 'TRAINEE')
    // the old ERP export cut long names at ~35 characters
    .replace(/PRODUCT DEVELOP[A-Z]*( &( [A-Z]*)?)?$/, 'PRODUCT DEVELOPMENT & MANAGEMENT')
    .replace(/\bOPE(R(A(T(O)?)?)?)?$/, 'OPERATOR');
  return n;
}
