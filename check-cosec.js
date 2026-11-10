// Cross-check Matrix COSEC punches against HRMS employees.
// Usage: node check-cosec.js [ddmmyyyy]   (defaults to today)
// Reads DATABASE_URL from .env and MATRIX_API_* from .env.local.
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

for (const f of ['.env', '.env.local']) {
  const fp = path.join(__dirname, f);
  if (!fs.existsSync(fp)) continue;
  for (const line of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
}

const ddmmyyyy = process.argv[2] || (() => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`;
})();

// Same normalisation as normaliseDeviceUserId in src/lib/biometricSync.ts.
const norm = process.env.BIOMETRIC_SOURCE === 'matrix-api'
  ? (s) => s.trim().toUpperCase()
  : (s) => s.trim().toUpperCase().replace(/^E/, '').replace(/^0+(?=\d)/, '');

(async () => {
  const auth = 'Basic ' + Buffer.from(`${process.env.MATRIX_API_USER}:${process.env.MATRIX_API_PASSWORD}`).toString('base64');
  const res = await fetch(`${process.env.MATRIX_API_URL}/api.svc/v2/attendance-daily?action=get;date-range=${ddmmyyyy}-${ddmmyyyy}`, {
    headers: { Authorization: auth },
  });
  const body = await res.text();
  if (body.startsWith('failed:')) throw new Error(body.trim());
  const rows = body.split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !l.startsWith('UserID|') && l !== '<EOT>')
    .map((l) => l.split('|'))
    .map(([userid, username, processDate, punch1, punch2]) => ({ userid, username, processDate, punch1: punch1 || null, punch2: punch2 || null }));

  const p = new PrismaClient();
  const companies = await p.company.findMany({ select: { id: true, name: true } });
  console.log('Companies:', companies.map((c) => `${c.id}=${c.name}`).join(', '), '\n');

  const employees = await p.employee.findMany({
    where: { deletedAt: null, isActive: true, oldEmployeeCode: { not: null } },
    select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, companyId: true },
  });
  const byCode = new Map();
  for (const e of employees) if (e.oldEmployeeCode?.trim()) byCode.set(norm(e.oldEmployeeCode), e);

  const punched = rows.filter((r) => r.punch1 || r.punch2);
  const matched = [], unmatched = [];
  for (const r of rows) {
    const e = byCode.get(norm(r.userid));
    (e ? matched : unmatched).push({ ...r, emp: e });
  }

  console.log(`COSEC ${ddmmyyyy}: ${rows.length} enrolled users, ${punched.length} with punches`);
  console.log(`HRMS: ${employees.length} active employees with oldEmployeeCode\n`);

  console.log(`MATCHED (${matched.length}):`);
  for (const r of matched) {
    console.log(`  ${r.userid} -> ${r.emp.employeeCode} ${r.emp.firstName} ${r.emp.lastName ?? ''} | cosec="${r.username}" | in=${r.punch1 ?? '-'} out=${r.punch2 ?? '-'}`);
  }
  console.log(`\nUNMATCHED (${unmatched.length}) — COSEC user has no employee oldEmployeeCode:`);
  for (const r of unmatched) {
    console.log(`  ${r.userid} "${r.username}" | in=${r.punch1 ?? '-'} out=${r.punch2 ?? '-'}`);
  }
  await p.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
