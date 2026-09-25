const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

(async () => {
  console.log('Adding verification columns to MonthlyAttendanceSummary...');
  await p.$executeRaw`ALTER TABLE [MonthlyAttendanceSummary] ADD [verifiedAt] DATETIME2 NULL`;
  console.log('  + verifiedAt');
  await p.$executeRaw`ALTER TABLE [MonthlyAttendanceSummary] ADD [verifiedByUserId] INT NULL`;
  console.log('  + verifiedByUserId');

  const result = await p.$queryRaw`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'MonthlyAttendanceSummary'
    AND COLUMN_NAME LIKE '%verif%'
  `;
  console.log('\nVerification columns now in MonthlyAttendanceSummary:');
  result.forEach((r) => console.log(`  ${r.COLUMN_NAME}`));

  await p.$disconnect();
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
