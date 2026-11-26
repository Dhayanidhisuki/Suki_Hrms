// ACE (acehrms): before re-running scripts/ace-update-from-excel.mts —
//  1. create the departments / designations the client Excel uses that the
//     employee's own company doesn't have yet (typos and obvious aliases are
//     mapped to the existing master instead of creating a near-duplicate);
//  2. create empty PersonalDetails / EmployeeContactDetails / EmployeeBankDetail /
//     EmployeeKyc rows for Excel-matched employees that have none, so the update
//     script has a row to fill.
//
//   npx tsx scripts/ace-add-masters-and-rows.mts <emp.json>            # dry run
//   npx tsx scripts/ace-add-masters-and-rows.mts <emp.json> --apply
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { masterName } from './ace-master-names.mjs';

const [jsonPath] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
const p = new PrismaClient();
const xl: Record<string, string | null>[] = JSON.parse(readFileSync(jsonPath, 'utf8'));
const s = (v: unknown) => (v == null ? '' : String(v).trim());
const key = (v: unknown) => s(v).toUpperCase().replace(/[^A-Z0-9]/g, '');

async function main() {
  const emps: any[] = await p.$queryRawUnsafe(`SELECT id, employeeCode, oldEmployeeCode, companyId FROM Employee WHERE deletedAt IS NULL AND oldEmployeeCode IS NOT NULL`);
  const byOld = new Map(emps.map((e) => [s(e.oldEmployeeCode), e]));

  const plan: { table: 'Department' | 'Designation'; companyId: number; name: string; users: number }[] = [];
  for (const [table, col] of [['Department', 'Department'], ['Designation', 'Designation']] as const) {
    const rows: any[] = await p.$queryRawUnsafe(`SELECT companyId, code, name FROM [${table}] WHERE deletedAt IS NULL`);
    const have = new Set(rows.flatMap((r) => [`${r.companyId}|${key(r.name)}`, `${r.companyId}|${key(r.code)}`]));
    const want = new Map<string, { companyId: number; name: string; users: number }>();
    for (const r of xl) {
      const e = byOld.get(s(r['Emp code'])); if (!e) continue;
      const name = masterName(table, s(r[col])); if (!name || name === '-') continue;
      const k = `${e.companyId}|${key(name)}`; if (have.has(k)) continue;
      const w = want.get(k) ?? { companyId: e.companyId, name: name.toUpperCase(), users: 0 }; w.users++; want.set(k, w);
    }
    for (const w of want.values()) plan.push({ table, ...w });
  }

  const missingRows: { table: string; empId: number; code: string }[] = [];
  for (const t of ['PersonalDetails', 'EmployeeContactDetails', 'EmployeeBankDetail', 'EmployeeKyc']) {
    const r: any[] = await p.$queryRawUnsafe(`SELECT e.id, e.employeeCode, e.oldEmployeeCode FROM Employee e WHERE e.deletedAt IS NULL AND NOT EXISTS (SELECT 1 FROM [${t}] x WHERE x.employeeId = e.id)`);
    for (const e of r) if (xl.some((x) => s(x['Emp code']) === s(e.oldEmployeeCode))) missingRows.push({ table: t, empId: e.id, code: e.employeeCode });
  }

  const co: any[] = await p.$queryRawUnsafe(`SELECT id, code FROM Company`);
  const coCode = new Map(co.map((c) => [c.id, c.code]));
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY RUN'}`);
  for (const t of ['Department', 'Designation']) {
    const list = plan.filter((x) => x.table === t);
    console.log(`\nNew ${t}s: ${list.length}`);
    for (const x of list.sort((a, b) => a.companyId - b.companyId || a.name.localeCompare(b.name))) console.log(`  ${coCode.get(x.companyId)}  ${x.name}  (${x.users} employee${x.users > 1 ? 's' : ''})`);
  }
  console.log(`\nEmpty detail rows to add: ${missingRows.length} — ${[...new Set(missingRows.map((m) => m.code))].join(', ')}`);
  if (!APPLY) { console.log('\nDry run — nothing written.'); return; }

  await p.$transaction(async (tx) => {
    for (const x of plan) {
      const prefix = x.table === 'Department' ? 'D' : 'DS';
      const [{ n }] = await tx.$queryRawUnsafe<{ n: number | null }[]>(
        `SELECT MAX(TRY_CAST(SUBSTRING(code, ${prefix.length + 1}, 10) AS INT)) n FROM [${x.table}] WHERE companyId = ${x.companyId} AND code LIKE '${prefix}[0-9]%'`);
      const code = `${prefix}${String((n ?? 0) + 1).padStart(3, '0')}`;
      await tx.$executeRawUnsafe(`INSERT INTO [${x.table}] (code, name, isActive, createdAt, updatedAt, companyId) VALUES (@P1, @P2, 1, SYSUTCDATETIME(), SYSUTCDATETIME(), @P3)`, code, x.name.slice(0, 100), x.companyId);
    }
    for (const m of missingRows)
      await tx.$executeRawUnsafe(`INSERT INTO [${m.table}] (employeeId, createdAt, updatedAt) VALUES (@P1, SYSUTCDATETIME(), SYSUTCDATETIME())`, m.empId);
  }, { timeout: 120_000 });
  console.log(`\nWritten: ${plan.length} masters, ${missingRows.length} detail rows.`);
}

main().finally(() => p.$disconnect());
