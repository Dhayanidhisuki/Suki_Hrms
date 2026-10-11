/**
 * PERMANENTLY deletes employees — and every row that depends on them — from the
 * database. Unlike remove-employees-except.mjs this cannot be undone except from
 * the backup file it writes first.
 *
 *   node scripts/hard-delete-employees.mjs --company-id 1 --from-backup backups/employees-before-removal-<ts>.json
 *   node scripts/hard-delete-employees.mjs --company-id 1 --from-backup <file> --execute
 *   node scripts/hard-delete-employees.mjs --company-id 1 --keep EMP070,EMP003 [--execute]
 *
 * Which employees: either exactly the ids in the --from-backup file (the list
 * the soft removal wrote; each must still be soft-deleted and belong to
 * --company-id, otherwise the run aborts and changes nothing), or — with
 * --keep — every employee of --company-id whose employeeCode is NOT in the
 * keep list (soft-deleted or not; the codes must exist and belong to the
 * company).
 *
 * How dependents are handled (found from the database's own foreign keys, so no
 * table is missed):
 *   - a row that belongs to a deleted row (NOT NULL foreign key) is deleted, and
 *     so are the rows that belong to THAT row, recursively;
 *   - a NULLABLE reference that is not an "employeeId" ownership link (for
 *     example reportingManagerId, mentorId) is set to NULL instead — the other
 *     person's record survives, it just loses the pointer.
 * User login accounts are not touched. Uploaded files on disk are not touched.
 *
 * Everything runs in ONE transaction: if any statement fails, nothing changes.
 * Dry run (default) prints the plan with row counts and writes nothing.
 * Runs against DATABASE_URL — on this project the shared team/live database.
 */
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const value = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const execute = args.includes('--execute');
const companyId = Number(value('--company-id'));
const backupIn = value('--from-backup');
const keepArg = value('--keep');

const prisma = new PrismaClient();
const q = (sql) => prisma.$queryRawUnsafe(sql);
const fqn = (s, t) => `[${s}].[${t}]`;
const num = (v) => Number(v);

// ---- schema introspection ------------------------------------------------
const fkCache = new Map();
async function childrenOf(schema, table) {
  const key = `${schema}.${table}`;
  if (fkCache.has(key)) return fkCache.get(key);
  const rows = await q(`
    SELECT OBJECT_SCHEMA_NAME(fk.parent_object_id) AS cs, OBJECT_NAME(fk.parent_object_id) AS ct,
           COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS ccol,
           COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS pcol,
           c.is_nullable AS nullable,
           (SELECT COUNT(*) FROM sys.foreign_key_columns x WHERE x.constraint_object_id = fk.object_id) AS ncols
    FROM sys.foreign_keys fk
    JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
    JOIN sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
    WHERE fk.referenced_object_id = OBJECT_ID('${fqn(schema, table)}')
    ORDER BY 2, 3`);
  const out = rows.map((r) => ({ cs: r.cs, ct: r.ct, ccol: r.ccol, pcol: r.pcol, nullable: !!r.nullable, ncols: num(r.ncols) }));
  fkCache.set(key, out);
  return out;
}

// ---- deletion plan -------------------------------------------------------
// step = { kind: 'delete' | 'nullify', schema, table, col?, cond }
const plan = [];
async function walk(schema, table, cond, trail, isRoot) {
  console.error(`  planning ${trail.join(' > ')}`);
  for (const fk of await childrenOf(schema, table)) {
    if (fk.ncols > 1) throw new Error(`Composite foreign key on ${fk.ct}.${fk.ccol} — not supported, nothing changed.`);
    const selfRef = fk.cs === schema && fk.ct === table;
    const inCond = `[${fk.ccol}] IN (SELECT [${fk.pcol}] FROM ${fqn(schema, table)} WHERE ${cond})`;
    const ownership = fk.ccol === 'employeeId' || !fk.nullable;
    if (isRoot && (selfRef || (fk.nullable && fk.ccol !== 'employeeId'))) {
      plan.push({ kind: 'nullify', schema: fk.cs, table: fk.ct, col: fk.ccol, cond: inCond });
      continue;
    }
    if (!isRoot && fk.nullable) {
      plan.push({ kind: 'nullify', schema: fk.cs, table: fk.ct, col: fk.ccol, cond: inCond });
      continue;
    }
    if (!ownership) continue;
    const id = `${fk.cs}.${fk.ct}`;
    if (trail.includes(id)) throw new Error(`Foreign-key cycle through ${id} — not supported, nothing changed.`);
    const pk = await q(`
      SELECT c.name FROM sys.indexes i JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
      JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
      WHERE i.is_primary_key = 1 AND i.object_id = OBJECT_ID('${fqn(fk.cs, fk.ct)}')`);
    // Deeper first: rows that belong to these rows go before the rows themselves.
    if (pk.length === 1) await walk(fk.cs, fk.ct, inCond, [...trail, id], false);
    else if ((await childrenOf(fk.cs, fk.ct)).length) throw new Error(`${id} is referenced by other tables but has no single-column key — not supported, nothing changed.`);
    plan.push({ kind: 'delete', schema: fk.cs, table: fk.ct, cond: inCond });
  }
}

// ---- main ----------------------------------------------------------------
async function main() {
  if (!Number.isInteger(companyId) || companyId <= 0) throw new Error('Pass --company-id <n>.');
  if (!backupIn && !keepArg) throw new Error('Pass --from-backup <employees-before-removal-*.json> or --keep <code,code,...>.');
  if (backupIn && keepArg) throw new Error('Pass either --from-backup or --keep, not both.');

  let ids;
  if (keepArg) {
    const keepCodes = keepArg.split(',').map((s) => s.trim()).filter(Boolean);
    if (!keepCodes.length) throw new Error('Pass --keep <code,code,...>.');
    const all = await prisma.employee.findMany({ where: { companyId }, select: { id: true, employeeCode: true } });
    const missing = keepCodes.filter((c) => !all.some((e) => e.employeeCode === c));
    if (missing.length) throw new Error(`--keep codes not found in company ${companyId}: ${missing.join(', ')}`);
    const keep = new Set(keepCodes);
    ids = all.filter((e) => !keep.has(e.employeeCode)).map((e) => e.id);
    if (!ids.length) throw new Error('Nothing to delete — only the kept employees exist.');
  } else {
    ids = JSON.parse(fs.readFileSync(backupIn, 'utf8')).employees.map((e) => e.id);
    if (!ids.length) throw new Error('The backup lists no employees.');
  }

  const emps = await prisma.employee.findMany({ where: { id: { in: ids } } });
  if (emps.length !== ids.length) throw new Error(`Only ${emps.length} of ${ids.length} employees still exist — nothing changed.`);
  const bad = emps.filter((e) => e.companyId !== companyId || (!keepArg && e.deletedAt == null));
  if (bad.length) throw new Error(`Refusing: ${keepArg ? 'wrong company' : 'not soft-deleted or wrong company'}: ${bad.map((e) => e.employeeCode).join(', ')}`);

  const rootCond = `[id] IN (${ids.join(',')})`;
  await walk('dbo', 'Employee', rootCond, ['dbo.Employee'], true);

  console.log(`Employees to delete (${emps.length}):`);
  emps.forEach((e) => console.log('  ✖', e.employeeCode, e.firstName, e.lastName ?? ''));

  const counted = [];
  for (const s of plan) {
    const where = s.kind === 'nullify' ? `${s.cond} AND [${s.col}] IS NOT NULL` : s.cond;
    console.error(`  counting ${s.kind} ${s.table}${s.col ? '.' + s.col : ''}`);
    const n = num((await q(`SELECT COUNT(*) AS n FROM ${fqn(s.schema, s.table)} WHERE ${where}`))[0].n);
    if (n > 0) counted.push({ ...s, n });
  }
  console.log('\nPlan (in execution order):');
  counted.forEach((s) => console.log(`  ${s.kind === 'delete' ? 'DELETE ' : 'NULL   '} ${s.table}${s.col ? '.' + s.col : ''}: ${s.n}`));
  console.log(`  DELETE  Employee: ${emps.length}`);
  const total = counted.filter((s) => s.kind === 'delete').reduce((a, s) => a + s.n, 0) + emps.length;
  console.log(`\nTotal rows deleted: ${total}`);

  if (!execute) return console.log('\nDRY RUN — nothing changed. Add --execute to apply.');

  // Backup everything that will be deleted or nulled, before touching anything.
  fs.mkdirSync('backups', { recursive: true });
  const file = path.join('backups', `hard-delete-employees-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const backup = { takenAt: new Date(), employeeIds: ids, deleted: {}, nullified: [] };
  for (const s of counted) {
    if (s.kind === 'delete') {
      const rows = await q(`SELECT * FROM ${fqn(s.schema, s.table)} WHERE ${s.cond}`);
      backup.deleted[s.table] = (backup.deleted[s.table] ?? []).concat(rows);
    } else {
      backup.nullified.push({ table: s.table, col: s.col, rows: await q(`SELECT * FROM ${fqn(s.schema, s.table)} WHERE ${s.cond} AND [${s.col}] IS NOT NULL`) });
    }
  }
  backup.deleted.Employee = await q(`SELECT * FROM [dbo].[Employee] WHERE ${rootCond}`);
  fs.writeFileSync(file, JSON.stringify(backup, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
  console.log(`\nBackup written: ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);

  await prisma.$transaction(async (tx) => {
    for (const s of counted) {
      if (s.kind === 'nullify') await tx.$executeRawUnsafe(`UPDATE ${fqn(s.schema, s.table)} SET [${s.col}] = NULL WHERE ${s.cond}`);
    }
    for (const s of counted) {
      if (s.kind === 'delete') await tx.$executeRawUnsafe(`DELETE FROM ${fqn(s.schema, s.table)} WHERE ${s.cond}`);
    }
    await tx.$executeRawUnsafe(`DELETE FROM [dbo].[Employee] WHERE ${rootCond}`);
  }, { timeout: 300000, maxWait: 30000 });

  const left = num((await q(`SELECT COUNT(*) AS n FROM [dbo].[Employee] WHERE ${rootCond}`))[0].n);
  console.log(`Done. Employees still present from the list: ${left}. Total rows deleted: ${total}.`);
}

try {
  await main();
} catch (e) {
  console.error('\nERROR:', e.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
