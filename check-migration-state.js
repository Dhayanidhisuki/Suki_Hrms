const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

(async () => {
  const tables = await p.$queryRawUnsafe(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME IN (
      'OTRequest','AttendanceSourceDay','AttendanceSyncRun','MispunchPolicy','OnDutyRequest',
      'JobPosting','RecruitmentApplicant','TrainingProgram','FnFSettlementLine','WfhRequest',
      'Assessment','Announcement','DailyAttendance','LeaveApplication','Employee','User'
    ) ORDER BY TABLE_NAME`
  );
  console.log('TABLES:', tables.map(t => t.TABLE_NAME).join(', '));

  const cols = await p.$queryRawUnsafe(
    `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE
      (TABLE_NAME='Announcement' AND COLUMN_NAME IN ('audienceScopeType','audienceScopeValues'))
      OR (TABLE_NAME='Employee' AND COLUMN_NAME IN ('fatherName'))
      OR (TABLE_NAME='DailyAttendance' AND COLUMN_NAME IN ('inLatitude','inSource','leaveApplicationId','leaveDayKind'))
      OR (TABLE_NAME='OnDutyRequest' AND COLUMN_NAME IN ('durationType','latitude','longitude','locationCapturedAt','id'))
      OR (TABLE_NAME='LeaveApplication' AND COLUMN_NAME IN ('daysReversed','reversalNote'))
      OR (TABLE_NAME='User' AND COLUMN_NAME IN ('loginId'))
     ORDER BY TABLE_NAME, COLUMN_NAME`
  );
  console.log('COLUMNS:', cols.map(c => `${c.TABLE_NAME}.${c.COLUMN_NAME}`).join(', '));

  const ident = await p.$queryRawUnsafe(
    `SELECT t.name AS tbl, c.name AS col FROM sys.columns c JOIN sys.tables t ON t.object_id=c.object_id
     WHERE c.is_identity=1 AND t.name IN ('OnDutyRequest')`
  );
  console.log('IDENTITY:', ident.map(r => `${r.tbl}.${r.col}`).join(', ') || 'none');

  // stale _prisma_new_ tables left behind?
  const leftover = await p.$queryRawUnsafe(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME LIKE '%prisma_new%'`
  );
  console.log('LEFTOVER _prisma_new_ tables:', leftover.length);

  await p.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
