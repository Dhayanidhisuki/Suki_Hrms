/**
 * Seeds January 2026 DailyAttendance for three company-3 test employees.
 * Sundays (4, 11, 18, 25) are left unseeded so the Finalize route's
 * weekly-off auto-generation path is exercised too.
 *
 *   EL001 (5017): 27 Present            -> floor(27/20) = 1 EL
 *   EL002 (5018): 20 Present + 7 LOP    -> floor(20/20) = 1 EL  (boundary)
 *   EL003 (5019): 19 Present + 8 LOP    -> floor(19/20) = 0 EL  (just below)
 *
 *   node seed-jan-attendance.mjs
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const YEAR = 2026, MONTH = 1; // January
const SUNDAYS = new Set([4, 11, 18, 25]);

const PLAN = [
  { employeeId: 5017, lopDays: [] },                                    // 27 present
  { employeeId: 5018, lopDays: [5, 6, 7, 8, 12, 13, 14] },              // 20 present
  { employeeId: 5019, lopDays: [5, 6, 7, 8, 9, 12, 13, 14] },           // 19 present
];

async function main() {
  for (const { employeeId, lopDays } of PLAN) {
    const lopSet = new Set(lopDays);
    let created = 0, present = 0, lop = 0;
    for (let day = 1; day <= 31; day++) {
      if (SUNDAYS.has(day)) continue; // let Finalize auto-generate WeeklyOff
      const date = new Date(Date.UTC(YEAR, MONTH - 1, day));
      const isLop = lopSet.has(day);
      await prisma.dailyAttendance.upsert({
        where: { employeeId_date: { employeeId, date } },
        update: {},
        create: isLop
          ? { employeeId, date, status: 'LOP', source: 'manual', remarks: 'EL flow test seed' }
          : {
              employeeId, date, status: 'Present', source: 'manual',
              inTime: new Date(Date.UTC(YEAR, MONTH - 1, day, 9, 0)),
              outTime: new Date(Date.UTC(YEAR, MONTH - 1, day, 17, 30)),
              workingMinutes: 510,
              remarks: 'EL flow test seed',
            },
      });
      created++;
      isLop ? lop++ : present++;
    }
    console.log(`emp ${employeeId}: seeded ${created} rows (${present} Present, ${lop} LOP)`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
