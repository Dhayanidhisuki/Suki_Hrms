/**
 * A labeled, self-verifying test matrix for the LOM (Loss of Minutes)
 * engine — every distinct scenario on its own clearly-dated row, so grace
 * minutes, early-out, permission-excuse and the daily cap can each be
 * checked individually instead of hunting through randomly-generated days.
 *
 * Built on Vikram Shetty (DEMO025, Morning Shift 06:00-15:00, grace 10 min,
 * company LomConfig dailyLomCap 120 min) — upserts specific September 2026
 * dates over whatever the tier7 script's randomized profile put there.
 *
 * The real formula being tested (src/lib/attendanceCalc.ts computeLomMinutes):
 *   lateAfterGrace = max(0, lateMinutes - shiftGraceMinutes)
 *   rawLom         = lateAfterGrace + earlyOutMinutes
 *   afterPermission= max(0, rawLom - approvedPermissionMinutesThatDay)
 *   lom            = dailyCap ? min(afterPermission, dailyCap) : afterPermission
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — upserts by [employeeId, date].
 *
 *   node scripts/seed-demo-tier9-lom-test-matrix.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

const EMPLOYEE_ID = 25; // Vikram Shetty, Morning Shift (06:00-15:00), grace 10
const SHIFT_ID = 2; // DEMO-MORN (seeded by tier7)
const SHIFT_START_H = 6, SHIFT_START_M = 0;
const SHIFT_END_H = 15, SHIFT_END_M = 0;

// Each case: [date, label, lateMinutes, earlyOutMinutes, approvedPermissionMinutes, expectedLomNote]
const CASES = [
  ["2026-09-07", "Within grace (late = grace exactly)", 10, 0, 0, "lateAfterGrace=0 -> LOM=0"],
  ["2026-09-08", "Just over grace", 11, 0, 0, "lateAfterGrace=1 -> LOM=1"],
  ["2026-09-09", "Late, no permission", 90, 0, 0, "lateAfterGrace=80 -> LOM=80"],
  ["2026-09-10", "Late + approved permission partially covers it", 90, 0, 60, "80 - 60 -> LOM=20"],
  ["2026-09-11", "Early-out only (grace does NOT apply to early-out)", 0, 30, 0, "0 + 30 -> LOM=30"],
  ["2026-09-14", "Late + early-out combined", 30, 20, 0, "(30-10) + 20 -> LOM=40"],
  ["2026-09-15", "Extreme lateness hits the daily cap (120)", 250, 0, 0, "lateAfterGrace=240, capped -> LOM=120"],
  ["2026-09-16", "Approved permission fully covers a modest lateness", 20, 0, 30, "(20-10)-30 floored at 0 -> LOM=0"],
];

async function main() {
  await assertDemoDatabase();

  const emp = await prisma.employee.findUnique({ where: { id: EMPLOYEE_ID }, select: { id: true, firstName: true, lastName: true } });
  if (!emp) { console.error(`Employee ${EMPLOYEE_ID} not found — run seed-demo-tier7-five-shift-employees.mjs first.`); process.exit(1); }

  for (const [dateStr, label, lateMinutes, earlyOutMinutes, permissionMinutes] of CASES) {
    const date = new Date(`${dateStr}T00:00:00.000Z`);

    const inTime = new Date(date);
    inTime.setUTCHours(SHIFT_START_H, SHIFT_START_M + lateMinutes, 0, 0);
    const outTime = new Date(date);
    outTime.setUTCHours(SHIFT_END_H, SHIFT_END_M - earlyOutMinutes, 0, 0);
    const workingMinutes = Math.max(0, Math.round((outTime.getTime() - inTime.getTime()) / 60000) - 60);

    await prisma.dailyAttendance.upsert({
      where: { employeeId_date: { employeeId: EMPLOYEE_ID, date } },
      update: {
        shiftMasterId: SHIFT_ID, status: "Present", inTime, outTime, workingMinutes,
        lateMinutes, earlyOutMinutes, otMinutesCalculated: 0, otMinutesApproved: null,
        remarks: `LOM test case: ${label}`,
      },
      create: {
        employeeId: EMPLOYEE_ID, date, shiftMasterId: SHIFT_ID, status: "Present",
        inTime, outTime, workingMinutes, lateMinutes, earlyOutMinutes,
        remarks: `LOM test case: ${label}`,
      },
    });

    if (permissionMinutes > 0) {
      const hours = permissionMinutes / 60;
      const existing = await prisma.permissionRequest.findFirst({ where: { employeeId: EMPLOYEE_ID, date } });
      const fromTime = new Date(`${dateStr}T04:00:00.000Z`);
      const toTime = new Date(fromTime.getTime() + permissionMinutes * 60000);
      const data = {
        employeeId: EMPLOYEE_ID, date,
        fromTime, toTime,
        hours, reason: `LOM test case: ${label}`, status: "approved",
        approvedByUserId: null, approvedAt: new Date(), appliedAt: new Date(`${dateStr}T00:00:00.000Z`),
        exceedsAllowance: false, excessHours: 0,
      };
      if (existing) await prisma.permissionRequest.update({ where: { id: existing.id }, data });
      else await prisma.permissionRequest.create({ data });
    }

    console.log(`${dateStr} — ${label}: late=${lateMinutes} earlyOut=${earlyOutMinutes} permission=${permissionMinutes}min`);
  }

  console.log(`\nDone. ${CASES.length} labeled test-case days set on employee ${EMPLOYEE_ID} (${emp.firstName} ${emp.lastName}).`);
  console.log("Verify each one against the real engine:");
  console.log(`  GET /api/workforce/attendance/daily?date=<date>&employeeId=${EMPLOYEE_ID}`);
  console.log("  -> compare response.data[0].lomMinutes against the expected note above.");
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
