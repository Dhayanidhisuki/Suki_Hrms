// ACE (acehrms DB): the 4 "units" under company 1 are really 4 companies.
// Splits them into real companies. Raw SQL only — this DB carries the
// per-company schema (migration 20261117120000_everything_per_company),
// which the `ace` branch's Prisma models don't describe.
//
//   npx tsx scripts/ace-split-units-to-companies.mts            # dry run (rolls back)
//   npx tsx scripts/ace-split-units-to-companies.mts --apply    # backup + commit
//
// Company 1 (CC01 "ACE") is renamed to AEIPL; AEE, ACE-ENGG, ACE-METAL are
// created as copies of it, each with its own copy of the company-1 masters.
// Employees, their unit, their job/salary/shift references, plant HR users
// and their scopes move to the company of their unit. Company-level history
// (sync runs, audit log, notifications) stays on company 1.
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';

const APPLY = process.argv.includes('--apply');
const OLD = 1;
const RENAME_OLD = { code: 'AEIPL', name: 'Ace Electrical Equipments India Pvt Ltd' };
const NEW_COMPANIES = [
  { unitCode: 'AEE', code: 'AEE', name: 'Ace Electrical Engineering' },
  { unitCode: 'ACE-ENGG', code: 'ACE-ENGG', name: 'Ace Engineering' },
  { unitCode: 'ACE-METAL', code: 'ACE-METAL', name: 'Ace Metal Products' },
];
const GROUP = { code: 'ACE', name: 'ACE Group' };
// Company-owned masters copied to each new company, matched old→new by code.
const CODED_MASTERS = ['Department', 'Designation', 'Category', 'EmployeeType', 'ShiftMaster', 'SalaryComponent', 'Role', 'Project'];
// One-row-per-company configs copied as-is.
const SINGLE_ROW = ['EmployeeCodePolicy', 'LomConfig'];

const p = new PrismaClient();

class DryRun extends Error {}

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

async function cols(tx: Tx, table: string): Promise<string[]> {
  const r = await tx.$queryRawUnsafe<{ name: string }[]>(
    `SELECT name FROM sys.columns WHERE object_id = OBJECT_ID(@P1) AND is_identity = 0 AND is_computed = 0 ORDER BY column_id`,
    table,
  );
  return r.map((x) => x.name);
}

async function copyRows(tx: Tx, table: string, toCompany: number): Promise<number> {
  const c = await cols(tx, table);
  const list = c.map((x) => `[${x}]`).join(', ');
  const sel = c.map((x) => (x === 'companyId' ? `${toCompany}` : x === 'updatedAt' ? 'SYSUTCDATETIME()' : `[${x}]`)).join(', ');
  return tx.$executeRawUnsafe(`INSERT INTO [${table}] (${list}) SELECT ${sel} FROM [${table}] WHERE companyId = ${OLD}`);
}

// UPDATE child SET col = new.id FROM old/new rows of `master` matched by code.
async function remap(tx: Tx, child: string, col: string, master: string, to: number, where: string): Promise<number> {
  return tx.$executeRawUnsafe(`
    UPDATE ch SET ch.[${col}] = n.id
    FROM [${child}] ch
    JOIN [${master}] o ON o.id = ch.[${col}] AND o.companyId = ${OLD}
    JOIN [${master}] n ON n.code = o.code AND n.companyId = ${to}
    WHERE ${where}`);
}

const log: string[] = [];
const say = (s: string) => { log.push(s); console.log(s); };

async function backup() {
  const tables = ['Company', 'Unit', 'Employee', 'JobInfo', 'User', 'UserScope', 'EmployeeSalaryComponent', 'EmployeeReportingHistory', 'EmployeeStateTransition', ...CODED_MASTERS, ...SINGLE_ROW];
  const out: Record<string, unknown> = {};
  for (const t of tables) out[t] = await p.$queryRawUnsafe(`SELECT * FROM [${t}]`);
  out.DailyAttendanceShift = await p.$queryRawUnsafe(`SELECT id, shiftMasterId FROM DailyAttendance WHERE shiftMasterId IS NOT NULL`);
  out.RolePermission = await p.$queryRawUnsafe(`SELECT * FROM RolePermission`);
  const file = `backups/ace-before-company-split-${Date.now()}.json`;
  writeFileSync(file, JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  say(`Backup written: ${file}`);
}

async function main() {
  const db = await p.$queryRawUnsafe<{ d: string }[]>(`SELECT DB_NAME() d`);
  say(`Database: ${db[0].d}  Mode: ${APPLY ? 'APPLY' : 'DRY RUN (rolled back)'}`);
  const existing = await p.$queryRawUnsafe<{ code: string }[]>(`SELECT code FROM Company`);
  if (existing.length !== 1) throw new Error(`Expected exactly 1 company, found ${existing.length} — already split?`);
  if (APPLY) await backup();

  try {
    await p.$transaction(async (tx) => {
      // Group + rename company 1.
      await tx.$executeRawUnsafe(`INSERT INTO CompanyGroup (code, name, isActive, createdAt, updatedAt) VALUES (@P1, @P2, 1, SYSUTCDATETIME(), SYSUTCDATETIME())`, GROUP.code, GROUP.name);
      const [{ gid }] = await tx.$queryRawUnsafe<{ gid: number }[]>(`SELECT id gid FROM CompanyGroup WHERE code = @P1`, GROUP.code);
      await tx.$executeRawUnsafe(`UPDATE Company SET code = @P1, name = @P2, groupId = ${gid}, updatedAt = SYSUTCDATETIME() WHERE id = ${OLD}`, RENAME_OLD.code, RENAME_OLD.name);
      say(`Company ${OLD}: renamed to ${RENAME_OLD.code} — ${RENAME_OLD.name}; group "${GROUP.name}" created`);

      const companyCols = (await cols(tx, 'Company')).filter((c) => !['code', 'name', 'createdAt', 'updatedAt'].includes(c));
      for (const nc of NEW_COMPANIES) {
        await tx.$executeRawUnsafe(
          `INSERT INTO Company (code, name, createdAt, updatedAt, ${companyCols.map((c) => `[${c}]`).join(', ')})
           SELECT @P1, @P2, SYSUTCDATETIME(), SYSUTCDATETIME(), ${companyCols.map((c) => `[${c}]`).join(', ')} FROM Company WHERE id = ${OLD}`,
          nc.code, nc.name,
        );
        const [{ id: to }] = await tx.$queryRawUnsafe<{ id: number }[]>(`SELECT id FROM Company WHERE code = @P1`, nc.code);
        say(`\n== ${nc.code} — ${nc.name} (new company id ${to})`);

        const copied: string[] = [];
        for (const t of [...CODED_MASTERS, ...SINGLE_ROW]) copied.push(`${t} ${await copyRows(tx, t, to)}`);
        await tx.$executeRawUnsafe(`
          UPDATE n SET n.reportsToId = nr.id
          FROM Designation n
          JOIN Designation o ON o.code = n.code AND o.companyId = ${OLD}
          JOIN Designation orr ON orr.id = o.reportsToId
          JOIN Designation nr ON nr.code = orr.code AND nr.companyId = ${to}
          WHERE n.companyId = ${to}`);
        const rp = await tx.$executeRawUnsafe(`
          INSERT INTO RolePermission (roleId, permissionId)
          SELECT n.id, rp.permissionId FROM RolePermission rp
          JOIN Role o ON o.id = rp.roleId AND o.companyId = ${OLD}
          JOIN Role n ON n.code = o.code AND n.companyId = ${to}`);
        say(`  masters copied: ${copied.join(', ')}, RolePermission ${rp}`);

        const [{ uid }] = await tx.$queryRawUnsafe<{ uid: number }[]>(`SELECT id uid FROM Unit WHERE companyId = ${OLD} AND code = @P1`, nc.unitCode);
        const inUnit = `employeeId IN (SELECT employeeId FROM JobInfo WHERE unitId = ${uid})`;
        const emp = await tx.$executeRawUnsafe(`UPDATE Employee SET companyId = ${to} WHERE id IN (SELECT employeeId FROM JobInfo WHERE unitId = ${uid})`);
        const r = {
          dept: await remap(tx, 'JobInfo', 'departmentId', 'Department', to, `ch.unitId = ${uid}`),
          desig: await remap(tx, 'JobInfo', 'designationId', 'Designation', to, `ch.unitId = ${uid}`),
          type: await remap(tx, 'JobInfo', 'employeeTypeId', 'EmployeeType', to, `ch.unitId = ${uid}`),
          cat: await remap(tx, 'JobInfo', 'categoryId', 'Category', to, `ch.unitId = ${uid}`),
          shift: await remap(tx, 'JobInfo', 'shiftMasterId', 'ShiftMaster', to, `ch.unitId = ${uid}`),
          dailyShift: await remap(tx, 'DailyAttendance', 'shiftMasterId', 'ShiftMaster', to, `ch.${inUnit}`),
          salComp: await remap(tx, 'EmployeeSalaryComponent', 'salaryComponentId', 'SalaryComponent', to,
            `ch.salaryRevisionId IN (SELECT id FROM EmployeeSalaryRevision WHERE ${inUnit})`),
        };
        await tx.$executeRawUnsafe(`UPDATE Unit SET companyId = ${to}, updatedAt = SYSUTCDATETIME() WHERE id = ${uid}`);
        say(`  employees moved: ${emp}; JobInfo dept ${r.dept}, desig ${r.desig}, type ${r.type}, category ${r.cat}, shift ${r.shift}`);
        say(`  DailyAttendance shifts ${r.dailyShift}, salary components ${r.salComp}; unit ${nc.unitCode} moved`);

        // Every table carrying both companyId and employeeId follows the employee.
        const both = await tx.$queryRawUnsafe<{ name: string }[]>(`
          SELECT t.name FROM sys.tables t
          WHERE EXISTS (SELECT 1 FROM sys.columns c WHERE c.object_id = t.object_id AND c.name = 'companyId')
            AND EXISTS (SELECT 1 FROM sys.columns c WHERE c.object_id = t.object_id AND c.name = 'employeeId')`);
        const moved: string[] = [];
        for (const { name } of both) {
          const n = await tx.$executeRawUnsafe(`UPDATE [${name}] SET companyId = ${to} WHERE companyId = ${OLD} AND ${inUnit}`);
          if (n) moved.push(`${name} ${n}`);
        }
        if (moved.length) say(`  employee history moved: ${moved.join(', ')}`);

        // Plant HR users scoped to this unit.
        const users = await tx.$queryRawUnsafe<{ userId: number }[]>(
          `SELECT userId FROM UserScope WHERE companyId = ${OLD} AND scopeType = 'UNIT' AND scopeValues = @P1`, nc.unitCode);
        for (const { userId } of users) {
          await remap(tx, 'User', 'roleId', 'Role', to, `ch.id = ${userId}`);
          await tx.$executeRawUnsafe(`UPDATE [User] SET companyId = ${to} WHERE id = ${userId}`);
          await tx.$executeRawUnsafe(`UPDATE UserScope SET companyId = ${to} WHERE userId = ${userId}`);
        }
        say(`  users moved: ${users.length}`);
        await tx.$executeRawUnsafe(`UPDATE Company SET groupId = ${gid} WHERE id = ${to}`);
      }

      say('\n== After');
      const summary = await tx.$queryRawUnsafe<any[]>(`
        SELECT c.id, c.code, c.name,
          (SELECT COUNT(*) FROM Employee e WHERE e.companyId = c.id) employees,
          (SELECT COUNT(*) FROM Unit u WHERE u.companyId = c.id) units,
          (SELECT COUNT(*) FROM [User] u WHERE u.companyId = c.id) users,
          (SELECT COUNT(*) FROM Department d WHERE d.companyId = c.id) depts
        FROM Company c ORDER BY c.id`);
      for (const s of summary) say(`  ${s.id} ${s.code} — ${s.name}: ${s.employees} employees, ${s.units} unit, ${s.users} users, ${s.depts} departments`);
      const bad = await tx.$queryRawUnsafe<{ n: number }[]>(`
        SELECT COUNT(*) n FROM JobInfo j JOIN Employee e ON e.id = j.employeeId
        JOIN Department d ON d.id = j.departmentId JOIN Designation g ON g.id = j.designationId
        WHERE d.companyId <> e.companyId OR g.companyId <> e.companyId`);
      say(`  check — job records pointing at another company's dept/designation: ${bad[0].n}`);
      if (Number(bad[0].n) !== 0) throw new Error('Cross-company references remain — aborting');

      if (!APPLY) throw new DryRun();
    }, { timeout: 300_000, maxWait: 30_000 });
    say('\nCOMMITTED.');
  } catch (e) {
    if (e instanceof DryRun) say('\nDry run — everything rolled back, nothing changed.');
    else throw e;
  }
}

main().finally(() => p.$disconnect());
