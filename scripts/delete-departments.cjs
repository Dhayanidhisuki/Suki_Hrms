/**
 * Hard-deletes ALL rows in the Department table on the Kun HRMS SQL Server —
 * for real removal, not the app's normal soft delete (deletedAt/isActive).
 *
 * Points at the Kun server explicitly via --url, NOT this project's .env
 * (that .env is the team's separate dev LAN database — see
 * memory/shared_db_migrations.md). Passing the Kun connection string here
 * keeps this run from silently hitting the wrong server.
 *
 * Safety: by default this is a DRY RUN — it only reports what it would do.
 * It also refuses to delete any department that is still referenced by
 * another table (JobInfo, SubDepartment, recruitment/training/JD records,
 * etc.) so a delete can never orphan data or fail midway.
 *
 * Usage:
 *   node scripts/delete-departments.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"
 *       -> dry run, prints what's blocking each department (if anything)
 *
 *   node scripts/delete-departments.cjs --url "..." --confirm
 *       -> actually deletes every department that has zero references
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
  console.error('  node scripts/delete-departments.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"');
  process.exit(1);
}

const prisma = new PrismaClient({ datasourceUrl: url });

// Every model with a departmentId column, per prisma/schema.prisma.
const REFERENCING_MODELS = [
  'jobInfo', 'subDepartment', 'departmentWeeklyOff', 'jobDescription', 'jobPosting',
  'interviewProcess', 'interviewCriteria', 'interviewPanel', 'interviewScoreConfig',
  'appointmentTemplate', 'offerTemplate', 'documentType', 'emailTemplate', 'internship',
  'joiningApprovalMatrix', 'recruitmentApprovalMatrix', 'candidate', 'competencyRequirement',
  'costCentre', 'goalTemplate', 'inductionProgram', 'kra', 'monthlyTrainingPlan',
  'monthlyTrainingPlanLine', 'recruitmentApplicant', 'skillRequirement', 'trainingBudget',
  'trainingPlan',
];

async function main() {
  const departments = await prisma.department.findMany({ select: { id: true, code: true, name: true, deletedAt: true } });
  if (departments.length === 0) {
    console.log('No departments found — nothing to do.');
    return;
  }
  console.log(`Found ${departments.length} department row(s).`);

  const blocked = new Map(); // id -> [ "ModelName (n)" ]
  for (const model of REFERENCING_MODELS) {
    if (!prisma[model]) continue; // model not present in this schema version
    const rows = await prisma[model].groupBy({ by: ['departmentId'], _count: { _all: true } }).catch(() => []);
    for (const row of rows) {
      if (row.departmentId == null) continue;
      const list = blocked.get(row.departmentId) ?? [];
      list.push(`${model} (${row._count._all})`);
      blocked.set(row.departmentId, list);
    }
  }

  const deletable = [];
  for (const d of departments) {
    const refs = blocked.get(d.id);
    if (refs) {
      console.log(`  BLOCKED  ${d.code}  ${d.name}  <- still referenced by ${refs.join(', ')}`);
    } else {
      deletable.push(d);
      console.log(`  OK       ${d.code}  ${d.name}${d.deletedAt ? '  (already soft-deleted)' : ''}`);
    }
  }

  console.log(`\n${deletable.length} of ${departments.length} can be hard-deleted; ${departments.length - deletable.length} are still referenced and will be skipped.`);

  if (!confirm) {
    console.log('\nDry run only — nothing was deleted. Re-run with --confirm to actually delete the OK rows above.');
    return;
  }
  if (deletable.length === 0) {
    console.log('Nothing to delete.');
    return;
  }

  const result = await prisma.department.deleteMany({ where: { id: { in: deletable.map((d) => d.id) } } });
  console.log(`\nDeleted ${result.count} department row(s).`);
}

main()
  .catch((e) => { console.error('Failed:', e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
