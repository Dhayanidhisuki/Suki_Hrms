/**
 * Inserts the 70 designations used in "Kun- Emp Master.xls" into the Kun
 * HRMS SQL Server Designation table — codes KDS01..KDS70 so they don't
 * clash with any existing/soft-deleted rows.
 *
 * Points at the Kun server explicitly via --url, NOT this project's .env
 * (that .env is the team's separate dev LAN database — see
 * memory/shared_db_migrations.md).
 *
 * Safety: by default this is a DRY RUN — it only reports what it would
 * insert and skips any name that already exists as an active designation
 * (case-insensitive). Nothing is written until you pass --confirm.
 *
 * Usage:
 *   node scripts/insert-designations.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"
 *       -> dry run, prints what would be inserted / skipped
 *
 *   node scripts/insert-designations.cjs --url "..." --confirm
 *       -> actually inserts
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
  console.error('  node scripts/insert-designations.cjs --url "sqlserver://103.182.210.202:1433;database=kun_hrms;user=dhayanithis;password=dhayanithis@123;encrypt=true;trustServerCertificate=true"');
  process.exit(1);
}

const prisma = new PrismaClient({ datasourceUrl: url });

// Distinct DESIGNATION values from "Kun- Emp Master.xls" (438 employees), sorted.
const DESIGNATIONS = [
  { code: 'KDS01', name: 'APPRENTICE' },
  { code: 'KDS02', name: 'ASSISTANT' },
  { code: 'KDS03', name: 'ASSISTANT ENGINEER' },
  { code: 'KDS04', name: 'ASSISTANT GENERAL MANAGER' },
  { code: 'KDS05', name: 'ASSISTANT MANAGER' },
  { code: 'KDS06', name: 'ASSISTANT OFFICER' },
  { code: 'KDS07', name: 'CALIBRATION ENGINEER' },
  { code: 'KDS08', name: 'CARPENTER' },
  { code: 'KDS09', name: 'CMM ENGINEER' },
  { code: 'KDS10', name: 'CNC OPERATOR' },
  { code: 'KDS11', name: 'CUSTOMER QUALITY ENGINEER' },
  { code: 'KDS12', name: 'CUTTING MACHINE OPERATOR' },
  { code: 'KDS13', name: 'CYLINDRICAL & SURFACE GRINDING - ENGINEER' },
  { code: 'KDS14', name: 'DEPUTY MANAGER' },
  { code: 'KDS15', name: 'DEPUTY MANAGER - ACCOUNTS & TAXATION' },
  { code: 'KDS16', name: 'DEPUTY MANAGER - MIS & ACCOUNTS' },
  { code: 'KDS17', name: 'DEPUTY SENIOR MANAGER' },
  { code: 'KDS18', name: 'DESIGN ENGINEER' },
  { code: 'KDS19', name: 'DMG - SETTER CUM OPERATOR' },
  { code: 'KDS20', name: 'DMG MACHINE OPERATOR' },
  { code: 'KDS21', name: 'DOCUMENTATION TRAINEE' },
  { code: 'KDS22', name: 'DRIVER' },
  { code: 'KDS23', name: 'ENGINEER' },
  { code: 'KDS24', name: 'EXECUTIVE' },
  { code: 'KDS25', name: 'EXECUTIVE DIRECTOR' },
  { code: 'KDS26', name: 'FINAL INSPECTOR' },
  { code: 'KDS27', name: 'GET' },
  { code: 'KDS28', name: 'GRADUATE ENGINEER TRAINEE' },
  { code: 'KDS29', name: 'HELPER' },
  { code: 'KDS30', name: 'HOUSE KEEPING' },
  { code: 'KDS31', name: 'IN-CHARGE' },
  { code: 'KDS32', name: 'JR.ENGINEER' },
  { code: 'KDS33', name: 'JR.EXECUTIVE' },
  { code: 'KDS34', name: 'JR.OFFICER' },
  { code: 'KDS35', name: 'L1 SUPPORT' },
  { code: 'KDS36', name: 'LINE INSPECTOR' },
  { code: 'KDS37', name: 'MANAGEMENT REPRESENTATIVE' },
  { code: 'KDS38', name: 'MANAGEMENT TRAINEE' },
  { code: 'KDS39', name: 'MANAGER' },
  { code: 'KDS40', name: 'OFFICER' },
  { code: 'KDS41', name: 'PRESIDENT' },
  { code: 'KDS42', name: 'PROGRAMME MANAGER' },
  { code: 'KDS43', name: 'RUNNER' },
  { code: 'KDS44', name: 'SCRAP MACHINE OPERATOR' },
  { code: 'KDS45', name: 'SENIOR MANAGER' },
  { code: 'KDS46', name: 'SETTER' },
  { code: 'KDS47', name: 'SETTER - JUNIOR' },
  { code: 'KDS48', name: 'SETTER CUM OPERATOR' },
  { code: 'KDS49', name: 'SPM OPERATOR' },
  { code: 'KDS50', name: 'SR.CNC OPERATOR' },
  { code: 'KDS51', name: 'SR.ENGINEER' },
  { code: 'KDS52', name: 'SR.EXECUTIVE' },
  { code: 'KDS53', name: 'SR.TECHNICIAN' },
  { code: 'KDS54', name: 'SUPERVISOR' },
  { code: 'KDS55', name: 'SUPPLIER QUALITY ENGINEER' },
  { code: 'KDS56', name: 'SURFACE GRINDING OPERATOR' },
  { code: 'KDS57', name: 'SYSTEM ADMIN' },
  { code: 'KDS58', name: 'TECHNICIAN' },
  { code: 'KDS59', name: 'THREAD ROLLING OPERATOR' },
  { code: 'KDS60', name: 'TOOL BOM' },
  { code: 'KDS61', name: 'TPM - DATA ENTRY OPERATOR' },
  { code: 'KDS62', name: 'TRAINEE' },
  { code: 'KDS63', name: 'TRAINEE - MR' },
  { code: 'KDS64', name: 'TRAINER' },
  { code: 'KDS65', name: 'VICE PRESIDENT' },
  { code: 'KDS66', name: 'VISUAL INSPECTOR' },
  { code: 'KDS67', name: 'VMC OPERATOR' },
  { code: 'KDS68', name: 'VMC SETTER CUM OPERATOR' },
  { code: 'KDS69', name: 'VTL OPERATOR' },
  { code: 'KDS70', name: 'Y AXIS MACHINE OPERATOR' },
];

async function main() {
  const existing = await prisma.designation.findMany({ where: { deletedAt: null }, select: { code: true, name: true } });
  const existingNames = new Set(existing.map((d) => d.name.trim().toLowerCase()));
  const existingCodes = new Set(existing.map((d) => d.code));

  const toInsert = [];
  for (const d of DESIGNATIONS) {
    if (existingNames.has(d.name.trim().toLowerCase())) {
      console.log(`  SKIP     ${d.name}  <- an active designation with this name already exists`);
      continue;
    }
    if (existingCodes.has(d.code)) {
      console.log(`  SKIP     ${d.name}  <- code ${d.code} is already taken`);
      continue;
    }
    toInsert.push(d);
    console.log(`  INSERT   ${d.code}  ${d.name}`);
  }

  console.log(`\n${toInsert.length} of ${DESIGNATIONS.length} will be inserted; ${DESIGNATIONS.length - toInsert.length} skipped.`);

  if (!confirm) {
    console.log('\nDry run only — nothing was inserted. Re-run with --confirm to actually insert.');
    return;
  }
  if (toInsert.length === 0) {
    console.log('Nothing to insert.');
    return;
  }

  const result = await prisma.designation.createMany({
    data: toInsert.map((d) => ({ code: d.code, name: d.name, isActive: true })),
  });
  console.log(`\nInserted ${result.count} designation(s).`);
}

main()
  .catch((e) => { console.error('Failed:', e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
