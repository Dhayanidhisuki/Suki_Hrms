/**
 * Soft-removes every employee from Employee Master except the ones you keep.
 *
 *   node scripts/remove-employees-except.mjs --company-id 1 --keep EMP070,EMP003            (dry run — changes nothing)
 *   node scripts/remove-employees-except.mjs --company-id 1 --keep EMP070,EMP003 --execute  (backs up, then removes)
 *   node scripts/remove-employees-except.mjs --restore backups/<file>.json --execute   (undo)
 *
 * --company-id is REQUIRED: only that company's employees are considered. The database
 * also holds other companies' and test-fixture employees this must never touch.
 * --keep-departments "Admin,HR & ADMIN" also keeps everyone whose CURRENT job
 * department (JobInfo with no effectiveTo) has one of those names. It combines
 * with --keep: an employee is kept if either rule matches.
 * --keep takes employee codes OR reference (old) codes; a person matches on either.
 *
 * "Remove" = the same soft delete the rest of the app respects: deletedAt is set
 * and isActive is turned off, so the person disappears from Employee Master and
 * every list that filters deletedAt. Nothing is hard-deleted, so attendance,
 * payroll and leave history that points at them stays intact, and it is fully
 * reversible with --restore.
 *
 * Employees who own a login account (Employee.userId) are SKIPPED unless you
 * add --include-linked-users — removing one can lock that user out (the admin
 * account is usually one of these). The login account itself is never touched.
 *
 * Runs against whatever DATABASE_URL points to. On this project that is the
 * shared team database, which the live site also uses.
 */
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};

const execute = flag('--execute');
const includeLinked = flag('--include-linked-users');
const keepCodes = (value('--keep') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const restoreFile = value('--restore');
const keepDepartments = (value('--keep-departments') ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
const companyId = Number(value('--company-id'));

const prisma = new PrismaClient();

const label = (e) => `${e.employeeCode ?? '—'} / ${e.oldEmployeeCode ?? '—'}  ${e.firstName} ${e.lastName ?? ''}`.trim();

async function restore() {
  const snap = JSON.parse(fs.readFileSync(restoreFile, 'utf8'));
  console.log(`Restore ${snap.employees.length} employee(s) from ${restoreFile}`);
  if (!execute) return console.log('Dry run — add --execute to restore.');
  for (const e of snap.employees) {
    await prisma.employee.update({ where: { id: e.id }, data: { deletedAt: e.deletedAt ? new Date(e.deletedAt) : null, isActive: e.isActive } });
  }
  console.log('Restored.');
}

async function remove() {
  if (!Number.isInteger(companyId) || companyId <= 0) throw new Error('Pass --company-id <n> (the company shown in Employee Master).');
  if (keepCodes.length === 0 && keepDepartments.length === 0) throw new Error('Pass --keep <codes> and/or --keep-departments <names>.');

  const all = await prisma.employee.findMany({ where: { companyId, deletedAt: null }, orderBy: { id: 'asc' } });
  // Current department per employee (the JobInfo row that has not ended).
  const jobs = keepDepartments.length
    ? await prisma.jobInfo.findMany({ where: { employeeId: { in: all.map((e) => e.id) }, effectiveTo: null }, select: { employeeId: true, department: { select: { name: true } } } })
    : [];
  const deptOf = new Map(jobs.map((j) => [j.employeeId, (j.department?.name ?? '').toUpperCase()]));
  if (keepDepartments.length) {
    const seen = new Set(deptOf.values());
    const missing = keepDepartments.filter((d) => !seen.has(d));
    if (missing.length) throw new Error(`No current employee is in department(s): ${missing.join(', ')} — nothing changed.`);
  }
  const byCode = (e) => keepCodes.includes((e.employeeCode ?? '').toUpperCase()) || keepCodes.includes((e.oldEmployeeCode ?? '').toUpperCase());
  const byDept = (e) => keepDepartments.includes(deptOf.get(e.id) ?? '');
  const isKept = (e) => byCode(e) || byDept(e);

  const keep = all.filter(isKept);
  const unmatched = keepCodes.filter((c) => !keep.some((e) => (e.employeeCode ?? '').toUpperCase() === c || (e.oldEmployeeCode ?? '').toUpperCase() === c));
  if (unmatched.length) throw new Error(`No employee matches --keep code(s): ${unmatched.join(', ')} — nothing changed.`);

  const rest = all.filter((e) => !isKept(e));
  const linked = rest.filter((e) => e.userId != null);
  const toRemove = includeLinked ? rest : rest.filter((e) => e.userId == null);

  console.log(`\nKEEP (${keep.length}):`);
  keep.forEach((e) => console.log('  ✔', label(e)));
  console.log(`\nREMOVE (${toRemove.length}):`);
  toRemove.forEach((e) => console.log('  ✖', label(e)));
  if (!includeLinked && linked.length) {
    console.log(`\nSKIPPED — owns a login account (${linked.length}); add --include-linked-users to remove:`);
    linked.forEach((e) => console.log('  ⚠', label(e), `(userId ${e.userId})`));
  }

  // Managers pointing at someone being removed would be left dangling — report only.
  const removeIds = new Set(toRemove.map((e) => e.id));
  const orphaned = keep.filter((e) => (e.reportingManagerId && removeIds.has(e.reportingManagerId)) || (e.secondReportingManagerId && removeIds.has(e.secondReportingManagerId)));
  if (orphaned.length) console.log('\nNote: these kept employees report to someone being removed:', orphaned.map(label).join('; '));

  if (!execute) return console.log('\nDRY RUN — nothing changed. Add --execute to apply.');
  if (toRemove.length === 0) return console.log('\nNothing to remove.');

  fs.mkdirSync('backups', { recursive: true });
  const file = path.join('backups', `employees-before-removal-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ takenAt: new Date(), employees: toRemove }, null, 2));
  console.log(`\nBackup written: ${file}`);

  const now = new Date();
  const res = await prisma.employee.updateMany({ where: { id: { in: [...removeIds] } }, data: { deletedAt: now, isActive: false } });
  console.log(`Removed ${res.count} employee(s). Undo with: node scripts/remove-employees-except.mjs --restore ${file} --execute`);
}

try {
  await (restoreFile ? restore() : remove());
} catch (e) {
  console.error('\nERROR:', e.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
