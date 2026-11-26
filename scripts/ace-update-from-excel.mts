// ACE (acehrms): update HRMS employees from the client's Excel
// ("Final ACE HR Attendance Payroll (ACE all companies).xlsx", Employee details
// sheet, exported to JSON) — and mark employees missing from the Excel inactive.
//
//   npx tsx scripts/ace-update-from-excel.mts <emp.json>            # dry run
//   npx tsx scripts/ace-update-from-excel.mts <emp.json> --apply    # backup + write
//
// Rules (Suresh, 18 Nov 2026):
//  - Match = Employee.oldEmployeeCode equals the Excel "Emp code" (set earlier).
//  - Only valid, non-empty Excel values are written; nothing is ever blanked.
//    Invalid cells (see client-files/ACE_Data_Issues_2026-11-18.xlsx) are skipped.
//  - Employee code, name, company, salary/CTC, employee type, category: NOT changed.
//  - Department / designation / shift: only when the Excel name matches a
//    master of the employee's own company; no masters are created.
//  - Employees not in the Excel: isActive = false (never deleted, status kept).
import { PrismaClient } from '@prisma/client';
import { readFileSync, writeFileSync } from 'node:fs';
import { encryptField, tryDecryptField } from '../src/lib/crypto';
import { masterName } from './ace-master-names.mjs';

const [jsonPath] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
const p = new PrismaClient();
const xl: Record<string, string | null>[] = JSON.parse(readFileSync(jsonPath, 'utf8'));

const s = (v: unknown) => (v == null ? '' : String(v).trim());
const key = (v: unknown) => s(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
const digits = (v: unknown) => s(v).replace(/\D/g, '');
const dmy = (v: unknown): Date | null => {
  const t = s(v);
  let m = t.match(/^(\d\d)-(\d\d)-(\d{4})$/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = t.match(/^(\d{4})-(\d\d)-(\d\d)( 00:00:00)?$/); // cell typed as a real date
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return null;
};
const sameDay = (a: Date | null, b: Date | null) => !!a && !!b && a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
const email = (v: unknown) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(v)) ? s(v).toLowerCase() : '');

// Values shared by two different people in the Excel are untrustworthy → skip.
const count = (f: (r: Record<string, string | null>) => string) => {
  const c = new Map<string, number>();
  for (const r of xl) { const v = f(r); if (v) c.set(v, (c.get(v) ?? 0) + 1); }
  return c;
};
const aadhaarN = count((r) => digits(r['Aadhaar']));
const panN = count((r) => s(r['PAN']).toUpperCase());
const uanN = count((r) => digits(r['UAN']));
const accN = count((r) => digits(r['Account no']));

type Change = { emp: string; table: string; field: string; from: unknown; to: unknown; rowId: number; col: string };

async function main() {
  const emps: any[] = await p.$queryRawUnsafe(`
    SELECT e.id, e.employeeCode, e.oldEmployeeCode, e.firstName, e.companyId, e.isActive, e.title, e.fatherName, e.officeEmail,
           j.id jobId, j.departmentId, j.designationId, j.shiftMasterId, j.joinDate, j.wageType, j.paymentMode, j.officialEmail,
           pd.id pdId, pd.dateOfBirth, pd.gender, pd.bloodGroup, pd.maritalStatus, pd.personalEmail,
           cd.id cdId, cd.permanentAddressLine1, cd.permanentMobile,
           b.id bankId, b.bankName, b.branchName, b.accountNumber, b.ifscCode,
           k.id kycId, k.panNumberEnc, k.aadhaarNumberEnc, k.uanNumber, k.esiNumber
    FROM Employee e
    LEFT JOIN JobInfo j ON j.employeeId = e.id
    LEFT JOIN PersonalDetails pd ON pd.employeeId = e.id
    LEFT JOIN EmployeeContactDetails cd ON cd.employeeId = e.id
    LEFT JOIN EmployeeBankDetail b ON b.employeeId = e.id AND b.isPrimary = 1
    LEFT JOIN EmployeeKyc k ON k.employeeId = e.id
    WHERE e.deletedAt IS NULL`);
  const masters = async (t: string) => {
    const rows: any[] = await p.$queryRawUnsafe(`SELECT id, companyId, code, name FROM [${t}] WHERE deletedAt IS NULL`);
    const m = new Map<string, number>();
    for (const r of rows) { m.set(`${r.companyId}|${key(r.name)}`, r.id); m.set(`${r.companyId}|${key(r.code)}`, r.id); }
    return m;
  };
  const dept = await masters('Department'), desig = await masters('Designation'), shift = await masters('ShiftMaster');

  const byOld = new Map(emps.filter((e) => e.oldEmployeeCode).map((e) => [s(e.oldEmployeeCode), e]));
  const changes: Change[] = [];
  const unmatched = { dept: new Map<string, number>(), desig: new Map<string, number>(), shift: new Map<string, number>() };
  const noRow: string[] = [];
  const add = (e: any, table: string, field: string, from: unknown, to: unknown, rowId: number | null, col = field) => {
    if (to === '' || to == null) return;
    if (from instanceof Date || to instanceof Date) { if (sameDay(from as Date, to as Date)) return; }
    else if (s(from).toUpperCase() === s(to).toUpperCase()) return;
    if (!rowId) { noRow.push(`${e.employeeCode} ${table}`); return; }
    const LEN: Record<string, number> = { title: 10, fatherName: 100, officeEmail: 100, officialEmail: 100, personalEmail: 100, bankName: 100, branchName: 100, ifscCode: 20, uanNumber: 20, esiNumber: 20, permanentMobile: 20, bloodGroup: 10, maritalStatus: 20, gender: 20, wageType: 20, paymentMode: 20 };
    if (typeof to === 'string' && LEN[col] && to.length > LEN[col]) to = to.slice(0, LEN[col]);
    changes.push({ emp: e.employeeCode, table, field, from, to, rowId, col });
  };

  for (const r of xl) {
    const e = byOld.get(s(r['Emp code']));
    if (!e) continue;
    const t = s(r['Title']), g = s(r['Gender']);
    const titleGenderClash = (t === 'Mr' && g === 'Female') || (['Miss', 'Mrs', 'Ms'].includes(t) && g === 'Male');
    if (!titleGenderClash) {
      if (['Mr', 'Mrs', 'Miss', 'Ms', 'Dr'].includes(t)) add(e, 'Employee', 'title', e.title, t, e.id);
      if (['Male', 'Female'].includes(g)) add(e, 'PersonalDetails', 'gender', e.gender, g, e.pdId);
    }
    add(e, 'Employee', 'fatherName', e.fatherName, s(r["Father's name"]).replace(/^-$/, ''), e.id);
    add(e, 'Employee', 'officeEmail', e.officeEmail, email(r['Official email']), e.id);
    add(e, 'JobInfo', 'officialEmail', e.officialEmail, email(r['Official email']), e.jobId);

    for (const [col, m, xcol, bucket, cur] of [
      ['departmentId', dept, 'Department', unmatched.dept, e.departmentId],
      ['designationId', desig, 'Designation', unmatched.desig, e.designationId],
      ['shiftMasterId', shift, 'Shift', unmatched.shift, e.shiftMasterId],
    ] as const) {
      const raw = s(r[xcol]); const name = xcol === 'Shift' ? raw : masterName(xcol, raw); if (!name || name === '-') continue;
      const id = m.get(`${e.companyId}|${key(name)}`);
      if (!id) { bucket.set(name, (bucket.get(name) ?? 0) + 1); continue; }
      add(e, 'JobInfo', col, cur, id, e.jobId);
    }
    add(e, 'JobInfo', 'joinDate', e.joinDate, dmy(r['Join date']), e.jobId);
    const wage = s(r['Wage type']).toLowerCase(); if (['monthly', 'daily'].includes(wage)) add(e, 'JobInfo', 'wageType', e.wageType, wage, e.jobId);
    const pay = s(r['Pay mode']).toLowerCase(); if (['bank', 'cash'].includes(pay)) add(e, 'JobInfo', 'paymentMode', e.paymentMode, pay, e.jobId);

    { const dob = dmy(r['DOB (DD-MM-YYYY)']); if (dob && dob.toISOString().slice(0, 10) !== '1970-01-01' && dob.getUTCFullYear() > 1940 && dob.getUTCFullYear() < 2012) add(e, 'PersonalDetails', 'dateOfBirth', e.dateOfBirth, dob, e.pdId); }
    const bg = s(r['Blood group']).toUpperCase().replace(/\s/g, ''); if (/^(A|B|AB|O)[+-]$/.test(bg)) add(e, 'PersonalDetails', 'bloodGroup', e.bloodGroup, bg, e.pdId);
    const ms = s(r['Marital status']); const msv = ms === 'Single' ? 'Unmarried' : ms;
    if (['Married', 'Unmarried', 'Divorced', 'Widowed'].includes(msv)) add(e, 'PersonalDetails', 'maritalStatus', e.maritalStatus, msv, e.pdId);
    add(e, 'PersonalDetails', 'personalEmail', e.personalEmail, email(r['Personal email']), e.pdId);

    { // column is NVARCHAR(200): overflow goes to line 2
      const addr = s(r['Permanent address']).replace(/^-$/, '').replace(/\s+/g, ' ');
      if (addr && addr.toUpperCase() !== s(e.permanentAddressLine1).toUpperCase()) {
        add(e, 'EmployeeContactDetails', 'permanentAddressLine1', e.permanentAddressLine1, addr.slice(0, 200), e.cdId);
        if (addr.length > 200) add(e, 'EmployeeContactDetails', 'permanentAddressLine2', null, addr.slice(200, 400), e.cdId);
      }
    }
    const mob = digits(r['Mobile']); if (mob.length === 10) add(e, 'EmployeeContactDetails', 'permanentMobile', e.permanentMobile, mob, e.cdId);

    add(e, 'EmployeeBankDetail', 'bankName', e.bankName, s(r['Bank name']).replace(/^-$/, ''), e.bankId);
    add(e, 'EmployeeBankDetail', 'branchName', e.branchName, s(r['Branch']).replace(/^-+$/, ''), e.bankId);
    const acc = digits(r['Account no']); if (acc.length >= 9 && accN.get(acc) === 1) add(e, 'EmployeeBankDetail', 'accountNumber', e.accountNumber, acc, e.bankId);
    const ifsc = s(r['IFSC']).toUpperCase(); if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) add(e, 'EmployeeBankDetail', 'ifscCode', e.ifscCode, ifsc, e.bankId);

    const pan = s(r['PAN']).toUpperCase();
    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan) && panN.get(pan) === 1 && tryDecryptField(e.panNumberEnc) !== pan)
      add(e, 'EmployeeKyc', 'PAN', tryDecryptField(e.panNumberEnc) ? 'xxxx' : '', encryptField(pan), e.kycId, 'panNumberEnc');
    const aad = digits(r['Aadhaar']);
    if (aad.length === 12 && aadhaarN.get(aad) === 1 && tryDecryptField(e.aadhaarNumberEnc) !== aad)
      add(e, 'EmployeeKyc', 'Aadhaar', tryDecryptField(e.aadhaarNumberEnc) ? 'xxxx' : '', encryptField(aad), e.kycId, 'aadhaarNumberEnc');
    const uan = digits(r['UAN']); if (uan.length === 12 && uanN.get(uan) === 1) add(e, 'EmployeeKyc', 'uanNumber', e.uanNumber, uan, e.kycId);
    const esi = digits(r['ESI no']); if (esi.length === 10 && esi === s(r['ESI no'])) add(e, 'EmployeeKyc', 'esiNumber', e.esiNumber, esi, e.kycId);
  }

  const inExcel = new Set(xl.map((r) => s(r['Emp code'])));
  // Not matched by code, but the first name appears in the Excel → probably the
  // same person with a name the matcher couldn't pin down; keep them active.
  const xlNames = xl.map((r) => key(r['Employee name']).replace(/\d/g, ''));
  const nameInExcel = (e: any) => { const f = key(e.firstName).replace(/\d/g, ''); return !!f && xlNames.some((n) => n.startsWith(f)); };
  const toInactive = emps.filter((e) => e.isActive && !inExcel.has(s(e.oldEmployeeCode)) && !nameInExcel(e));
  const keptByName = emps.filter((e) => e.isActive && !inExcel.has(s(e.oldEmployeeCode)) && nameInExcel(e));

  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY RUN'}   Excel rows: ${xl.length}   matched to HRMS: ${xl.filter((r) => byOld.has(s(r['Emp code']))).length}`);
  const byField = new Map<string, { n: number; filled: number; emps: Set<string> }>();
  for (const c of changes) {
    const k = `${c.table}.${c.field}`; const b = byField.get(k) ?? { n: 0, filled: 0, emps: new Set() };
    b.n++; if (c.from == null || s(c.from) === '') b.filled++; b.emps.add(c.emp); byField.set(k, b);
  }
  console.log(`\nField changes (${changes.length} cells on ${new Set(changes.map((c) => c.emp)).size} employees):`);
  for (const [k, b] of [...byField].sort()) console.log(`  ${k.padEnd(40)} ${String(b.n).padStart(4)}  (${b.filled} were empty, ${b.n - b.filled} overwrite)`);
  const ex = (f: string) => changes.filter((c) => c.field === f && s(c.from) !== '').slice(0, 3).map((c) => `${c.emp}: ${c.from instanceof Date ? c.from.toISOString().slice(0, 10) : s(c.from).slice(0, 30)} → ${c.to instanceof Date ? c.to.toISOString().slice(0, 10) : s(c.to).slice(0, 30)}`);
  for (const f of ['departmentId', 'designationId', 'joinDate', 'dateOfBirth', 'accountNumber', 'gender', 'permanentMobile']) if (ex(f).length) console.log(`  e.g. ${f}: ${ex(f).join('; ')}`);
  for (const [k, m] of Object.entries(unmatched)) if (m.size) console.log(`\nExcel ${k} names with no HRMS master (skipped): ${[...m].map(([n, c]) => `${n} (${c})`).join(', ')}`);
  if (noRow.length) console.log(`\nNo detail row to update (skipped): ${noRow.length} — ${[...new Set(noRow)].slice(0, 10).join(', ')}`);
  console.log(`\nMark inactive (not in Excel): ${toInactive.length}`);
  console.log(`Kept active (name is in the Excel, code not linked): ${keptByName.length} — ${keptByName.map((e) => e.employeeCode).join(', ')}`);

  if (!APPLY) { console.log('\nDry run — nothing written.'); return; }
  const f = `backups/ace-before-excel-update-${Date.now()}.json`;
  const backup: Record<string, unknown> = { employees: emps.map((e) => ({ ...e })) };
  writeFileSync(f, JSON.stringify(backup, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  console.log(`Backup written: ${f}`);
  await p.$transaction(async (tx) => {
    for (const c of changes) await tx.$executeRawUnsafe(`UPDATE [${c.table}] SET [${c.col}] = @P1, updatedAt = SYSUTCDATETIME() WHERE id = @P2`, c.to, c.rowId);
    for (const e of toInactive) await tx.$executeRawUnsafe(`UPDATE Employee SET isActive = 0, updatedAt = SYSUTCDATETIME() WHERE id = @P1`, e.id);
  }, { timeout: 300_000 });
  console.log(`Written: ${changes.length} cells, ${toInactive.length} employees marked inactive.`);
}

main().finally(() => p.$disconnect());
