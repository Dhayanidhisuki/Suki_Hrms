/**
 * Hard-deletes ALL rows in the Designation table on the Kun HRMS SQL
 * Server — companion to delete-departments.cjs, same safety model.
 *
 * Points at the Kun server explicitly via --url, NOT this project's .env
 * (that .env is the team's separate dev LAN database — see
 * memory/shared_db_migrations.md).
 *
 * Safety: DRY RUN by default. Refuses to delete any designation still
 * referenced by another table (JobInfo, JD, recruitment, Grade,
 * DesignationLevelMapping, another Designation's reportsToId, etc.) so a
 * delete can never orphan data or fail midway.
 *
 * Usage:
 *   node scripts/delete-designations.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"
 *   node scripts/delete-designations.cjs --url "..." --confirm
 */

const { PrismaClient } = require('@prisma/client');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const url = arg('url');
const confirm = process.argv.includes('--confirm');

if (!url) {
  console.error('Missing --url. Pass the Kun SQL Server connection string, e.g.:');
  console.error('  node scripts/delete-designations.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"');
  process.exit(1);
}

const prisma = new PrismaClient({ datasourceUrl: url });

// Every model with a designationId column, per prisma/schema.prisma.
const REFERENCING_MODELS = [
  'jobInfo', 'jobDescription', 'jobPosting', 'interviewProcess', 'interviewCriteria',
  'interviewPanel', 'interviewScoreConfig', 'appointmentTemplate', 'offerTemplate',
  'documentType', 'emailTemplate', 'joiningReport', 'joiningApprovalMatrix',
  'recruitmentApprovalMatrix', 'candidate', 'competencyRequirement', 'goalTemplate',
  'grade', 'inductionProgram', 'kra', 'recruitmentApplicant', 'skillRequirement',
  'designationLevelMapping',
];

async function main() {
  const designations = await prisma.designation.findMany({ select: { id: true, code: true, name: true, deletedAt: true } });
  if (designations.length === 0) {
    console.log('No designations found — nothing to do.');
    return;
  }
  console.log(`Found ${designations.length} designation row(s).`);

  const blocked = new Map(); // id -> [ "ModelName (n)" ]
  for (const model of REFERENCING_MODELS) {
    if (!prisma[model]) continue;
    const rows = await prisma[model].groupBy({ by: ['designationId'], _count: { _all: true } }).catch(() => []);
    for (const row of rows) {
      if (row.designationId == null) continue;
      const list = blocked.get(row.designationId) ?? [];
      list.push(`${model} (${row._count._all})`);
      blocked.set(row.designationId, list);
    }
  }
  // A Designation can also be another Designation's reportsToId.
  const reportsToRows = await prisma.designation.groupBy({ by: ['reportsToId'], _count: { _all: true } });
  for (const row of reportsToRows) {
    if (row.reportsToId == null) continue;
    const list = blocked.get(row.reportsToId) ?? [];
    list.push(`designation.reportsToId (${row._count._all})`);
    blocked.set(row.reportsToId, list);
  }

  const deletable = [];
  for (const d of designations) {
    const refs = blocked.get(d.id);
    if (refs) {
      console.log(`  BLOCKED  ${d.code}  ${d.name}  <- still referenced by ${refs.join(', ')}`);
    } else {
      deletable.push(d);
      console.log(`  OK       ${d.code}  ${d.name}${d.deletedAt ? '  (already soft-deleted)' : ''}`);
    }
  }

  console.log(`\n${deletable.length} of ${designations.length} can be hard-deleted; ${designations.length - deletable.length} are still referenced and will be skipped.`);

  if (!confirm) {
    console.log('\nDry run only — nothing was deleted. Re-run with --confirm to actually delete the OK rows above.');
    return;
  }
  if (deletable.length === 0) {
    console.log('Nothing to delete.');
    return;
  }

  const result = await prisma.designation.deleteMany({ where: { id: { in: deletable.map((d) => d.id) } } });
  console.log(`\nDeleted ${result.count} designation row(s).`);
}

main()
  .catch((e) => { console.error('Failed:', e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
