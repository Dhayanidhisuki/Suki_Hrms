/**
 * Creates employees on kunhrms.sukierp.com from "Kun- Emp Master (1).xls",
 * one call to the real POST /api/employees endpoint per row — so employee
 * code allocation, JobInfo creation, lifecycle status, RBAC and validation
 * all run exactly as they do from the Add Employee page. Nothing is written
 * to the database directly.
 *
 * Field mapping:
 *   OLDEMP CD          -> oldEmployeeCode (your existing HR reference — the
 *                          Employee Code you asked about)
 *   (server-generated)  -> employeeCode (the system's Reference Code — the
 *                          server ignores anything sent here, see
 *                          src/app/api/employees/route.ts:126)
 *   FIRST NAME/LAST NAME -> firstName / lastName
 *   TITLE, DEPT NAME, DESIGNATION, EMP TYPE, EMP CAT, JOIN DATE -> matched
 *          against the live Company/Department/Designation/EmployeeType/
 *          Category masters by exact name (case-insensitive)
 *
 * Only the fields the Basic tab needs to create a valid employee are sent
 * (matches basicDetailsSchema in src/lib/validations/employee.ts). Personal,
 * CTC, Salary, KYC etc. are NOT created here — use the Bulk Upload page for
 * those once this has run, matched by the printed employeeCode/oldEmployeeCode.
 *
 * Safety: DRY RUN by default — resolves and prints every row, flags any
 * that can't be resolved (unknown department/designation/etc.), and creates
 * nothing. Pass --confirm to actually create.
 *
 * Usage:
 *   node scripts/create-kun-employees.cjs --email kunadmin@hrms.com --password '...' \
 *     --file "C:/Users/franklin/Downloads/Kun- Emp Master (1).xls"
 *
 *   node scripts/create-kun-employees.cjs --email kunadmin@hrms.com --password '...' \
 *     --file "C:/Users/franklin/Downloads/Kun- Emp Master (1).xls" --confirm
 *
 * Options:
 *   --base    site origin, default https://kunhrms.sukierp.com
 *   --company exact Company name to create under, default "KUN AEROSPACE PRIVATE LIMITED"
 *   --limit   only process the first N rows (for a quick test)
 */

const XLSX = require('xlsx');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? def : process.argv[i + 1];
}

const BASE = (arg('base', 'https://kunhrms.sukierp.com')).replace(/\/$/, '');
const EMAIL = arg('email');
const PASSWORD = arg('password');
const FILE = arg('file');
const COMPANY_NAME = arg('company', 'KUN AEROSPACE PRIVATE LIMITED');
const LIMIT = arg('limit') ? Number(arg('limit')) : Infinity;
const CONFIRM = process.argv.includes('--confirm');

if (!EMAIL || !PASSWORD || !FILE) {
  console.error('Usage: node scripts/create-kun-employees.cjs --email <email> --password <password> --file "<path to xls>" [--confirm] [--base <url>] [--company "<name>"] [--limit N]');
  process.exit(1);
}

const S = (v) => String(v ?? '').trim();
const iso = (d) => {
  const m = S(d).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const byNameCI = (list, name) => {
  const t = S(name).toLowerCase();
  return list.find((o) => S(o.name).toLowerCase() === t);
};

let cookie = null;

async function login() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, remember: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Login failed: ${res.status} ${JSON.stringify(body)}`);
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) throw new Error('Login succeeded but no session cookie was returned');
  cookie = setCookie.split(';')[0]; // "hrms-token=..."
  console.log(`Logged in as ${body.user?.email} (${body.user?.roleCode ?? (body.user?.isSuperAdmin ? 'superadmin' : '?')})`);
}

async function apiGet(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } });
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
  const json = await res.json();
  return json.data ?? json;
}

async function apiPostEmployee(payload) {
  const res = await fetch(`${BASE}/api/employees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function main() {
  await login();

  const [companies, departments, designations, employeeTypes, categories] = await Promise.all([
    apiGet('/api/masters/companies?limit=500'),
    apiGet('/api/masters/departments?limit=500'),
    apiGet('/api/masters/designations?limit=500'),
    apiGet('/api/masters/employee-types?limit=500'),
    apiGet('/api/masters/categories?limit=500'),
  ]);

  const company = byNameCI(companies, COMPANY_NAME);
  if (!company) {
    console.error(`Company "${COMPANY_NAME}" not found. Available: ${companies.map((c) => c.name).join(', ')}`);
    process.exit(1);
  }
  console.log(`Company: ${company.name} (id ${company.id})`);

  const wb = XLSX.readFile(FILE);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
    .filter((r) => S(r['FIRST NAME']))
    .slice(0, LIMIT);
  console.log(`${rows.length} employee row(s) in the file.\n`);

  let created = 0, skipped = 0, failed = 0;

  for (const r of rows) {
    const oldCode = S(r['OLDEMP CD']);
    const firstName = S(r['FIRST NAME']);
    const lastName = S(r['LAST NAME']);
    const deptName = S(r['DEPT NAME']);
    const desigName = S(r['DESIGNATION']);
    const typeName = S(r['EMP TYPE']);
    const catName = S(r['EMP CAT']);
    const joinDate = iso(r['JOIN DATE']);

    const dept = byNameCI(departments, deptName);
    const desig = byNameCI(designations, desigName);
    const type = byNameCI(employeeTypes, typeName);
    const cat = catName ? byNameCI(categories, catName) : undefined;

    const problems = [];
    if (!firstName) problems.push('missing First Name');
    if (!lastName) problems.push('missing Last Name');
    if (!dept) problems.push(`Department "${deptName}" not found`);
    if (!desig) problems.push(`Designation "${desigName}" not found`);
    if (!type) problems.push(`Employee Type "${typeName}" not found`);
    if (!joinDate) problems.push(`bad Join Date "${r['JOIN DATE']}"`);

    if (problems.length) {
      console.log(`  SKIP   ${oldCode || '(no code)'}  ${firstName} ${lastName}  <- ${problems.join('; ')}`);
      skipped++;
      continue;
    }

    const payload = {
      companyId: company.id,
      title: S(r.TITLE).replace(/\.$/, '') || undefined,
      firstName,
      lastName,
      oldEmployeeCode: oldCode || undefined,
      status: 'active',
      departmentId: dept.id,
      designationId: desig.id,
      employeeTypeId: type.id,
      categoryId: cat?.id,
      joinDate,
    };

    if (!CONFIRM) {
      console.log(`  OK     ${oldCode}  ${firstName} ${lastName}  -> ${dept.name} / ${desig.name} / ${type.name}, joined ${joinDate}`);
      continue;
    }

    const { ok, status, body } = await apiPostEmployee(payload);
    if (ok) {
      console.log(`  CREATED ${oldCode} -> ${body.employeeCode ?? body.id}  ${firstName} ${lastName}`);
      created++;
    } else {
      console.log(`  FAILED ${oldCode}  ${firstName} ${lastName}  <- ${status} ${JSON.stringify(body.error ?? body)}`);
      failed++;
    }
  }

  console.log('');
  if (!CONFIRM) {
    console.log(`Dry run: ${rows.length - skipped} would be created, ${skipped} would be skipped. Re-run with --confirm to actually create them.`);
  } else {
    console.log(`Created ${created}, skipped ${skipped}, failed ${failed}, out of ${rows.length}.`);
  }
}

main().catch((e) => { console.error('Failed:', e.message); process.exitCode = 1; });
