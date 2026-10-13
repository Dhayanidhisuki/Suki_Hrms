/**
 * Fake daily attendance for the seeded DEMO employees, covering every
 * scenario the Workforce module needs to be clickable:
 *   - normal present (on time, per the assigned shift)
 *   - late arrival (beyond grace -> LOM candidate)
 *   - early checkout (-> LOM candidate)
 *   - absent / half-day / missing-punch
 *   - weekly-off, including a few WORKED weekly-offs (comp-off/OT candidate)
 *   - overtime at every approval stage (none / pending_manager / pending_hr
 *     / approved / rejected), including a few settled as COMP_OFF
 *   - LOM at every approval stage (pending / approved / rejected)
 *
 * SAFETY: same guard as seed-demo-full.mjs — refuses to run against
 * anything but a database literally named "hrmsdemo". Idempotent: skips
 * entirely if any DailyAttendance already exists for a DEMO employee.
 *
 *   node scripts/seed-demo-attendance.mjs [days] [anchorEndDateISO]
 *     days: window size, default 60.
 *     anchorEndDateISO: the window's last day (YYYY-MM-DD), default today.
 *       Pass this explicitly when regenerating to preserve a previously
 *       seeded window exactly (so dependent data — leave applications,
 *       comp-off, an already-calculated payroll run — stays dated against
 *       the same days), rather than drifting to whatever "today" is now.
 *
 * FIX (2026-10-07): originally built every date with LOCAL-time methods
 * (`new Date()`, `.getDate()`, `.getDay()`, `.setHours()`). On a machine
 * whose local timezone is ahead of UTC (this one runs IST, UTC+5:30),
 * local midnight serializes to the PREVIOUS UTC calendar day — the whole
 * 60-day window silently shifted back one day, so "isSunday" was computed
 * correctly but landed on Saturday's stored date. Now entirely UTC-safe:
 * the anchor, the per-day loop, the weekday check (`getUTCDay`), and the
 * in/out punch times (`setUTCHours`) never touch the local clock.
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

const DAYS = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : 60;
const ANCHOR_END_DATE = process.argv[3] || null; // "YYYY-MM-DD", or null = today (UTC)
const MAX_EMPLOYEE_ID = Number(process.argv[4]) > 0 ? Number(process.argv[4]) : null; // restrict to this seed script's original cohort when re-running a correction

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

// Simple deterministic pseudo-random so re-running after a partial failure
// reproduces the same plan rather than drawing a fresh one.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function atTime(date, hh, mm) {
  const d = new Date(date);
  d.setUTCHours(hh, mm, 0, 0);
  return d;
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  const employeeScope = MAX_EMPLOYEE_ID ? { companyId: company.id, deletedAt: null, id: { lte: MAX_EMPLOYEE_ID } } : { companyId: company.id, deletedAt: null };

  const existing = await prisma.dailyAttendance.count({ where: { employee: employeeScope } });
  if (existing > 0) {
    console.log(`${existing} DailyAttendance rows already exist for this scope — skipping (idempotent, not re-seeding). Clear them first if you're regenerating a correction.`);
    await prisma.$disconnect();
    return;
  }

  const employees = await prisma.employee.findMany({
    where: employeeScope,
    include: { jobInfos: { where: { effectiveTo: null }, include: { shiftMaster: true } } },
  });
  if (employees.length === 0) { console.error("No employees found — run seed-demo-full.mjs first."); process.exit(1); }

  // UTC-anchored "today" — note this script's window ends the day BEFORE
  // this anchor (the loop below starts at i=DAYS and stops at i=1, i.e.
  // [anchor-DAYS, anchor-1]), matching the original window's inclusive
  // last day being one day before whatever "today" was.
  const today = ANCHOR_END_DATE
    ? new Date(`${ANCHOR_END_DATE}T00:00:00.000Z`)
    : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));

  let rows = 0;
  const otByEmployeeCycle = ["none", "none", "none", "pending_manager", "pending_hr", "approved", "approved", "rejected"];
  const lomStages = ["pending", "approved", "rejected"];

  for (const emp of employees) {
    const shift = emp.jobInfos[0]?.shiftMaster;
    const shiftMasterId = shift?.id ?? null;
    const [shiftHh, shiftMm] = (shift?.startTime ?? "09:00").split(":").map(Number);
    const [endHh, endMm] = (shift?.endTime ?? "18:00").split(":").map(Number);

    const rnd = mulberry32(emp.id * 7919);
    let otCycleIdx = emp.id % otByEmployeeCycle.length;

    const data = [];
    for (let i = DAYS; i >= 1; i--) {
      const date = new Date(today.getTime() - i * 86400000);
      const isSunday = date.getUTCDay() === 0;
      const r = rnd();

      if (isSunday) {
        // ~1 in 8 weekly-offs is worked — a comp-off/OT-on-weekly-off candidate.
        if (r < 0.12) {
          const inTime = atTime(date, shiftHh, shiftMm);
          const outTime = atTime(date, endHh + 2, endMm); // worked +2h past normal end
          const otMinutes = 120;
          const stage = otByEmployeeCycle[otCycleIdx++ % otByEmployeeCycle.length];
          // status MUST be "Present" (+ isWeeklyOffWorked: true), not
          // "WeeklyOff" — src/lib/payroll/otCalculation.ts only queries
          // status IN (Present, HalfDay, OnDuty) for cash OT, and prices a
          // worked-weekly-off day at OTPlan.weeklyOffFactor only when
          // isWeeklyOffWorked is true. A worked weekly-off stored as plain
          // "WeeklyOff" silently never gets paid even once approved as
          // cash OT — found live when an employee's weekly-off OT was
          // approved as 'OT' but never appeared on their payslip.
          data.push({
            employeeId: emp.id, date, shiftMasterId, status: "Present", isWeeklyOffWorked: true,
            inTime, outTime, workingMinutes: 600, otMinutesCalculated: otMinutes,
            otMinutesApproved: stage === "approved" ? otMinutes : null,
            otApprovalStatus: stage === "none" ? null : stage,
            otSettlementType: stage === "approved" ? (rnd() < 0.5 ? "COMP_OFF" : "OT") : null,
          });
        } else {
          data.push({ employeeId: emp.id, date, shiftMasterId, status: "WeeklyOff" });
        }
        continue;
      }

      if (r < 0.05) {
        // Absent
        data.push({ employeeId: emp.id, date, shiftMasterId, status: "Absent" });
      } else if (r < 0.07) {
        // Missing punch — in but no out
        data.push({ employeeId: emp.id, date, shiftMasterId, status: "MissingPunch", inTime: atTime(date, shiftHh, shiftMm) });
      } else if (r < 0.10) {
        // Half day
        data.push({
          employeeId: emp.id, date, shiftMasterId, status: "HalfDay",
          inTime: atTime(date, shiftHh, shiftMm), outTime: atTime(date, 13, 30), workingMinutes: 270,
        });
      } else if (r < 0.20) {
        // Late arrival beyond grace -> LOM candidate
        const lateMinutes = 15 + Math.floor(rnd() * 30);
        const inTime = atTime(date, shiftHh, shiftMm + lateMinutes);
        const outTime = atTime(date, endHh, endMm);
        const lomStage = lomStages[Math.floor(rnd() * lomStages.length)];
        data.push({
          employeeId: emp.id, date, shiftMasterId, status: "Present",
          inTime, outTime, workingMinutes: 480 - lateMinutes, lateMinutes,
          lomApprovalStatus: lomStage, lomApprovedMinutes: lomStage === "approved" ? lateMinutes : null,
        });
      } else if (r < 0.27) {
        // Early checkout -> LOM candidate
        const earlyOutMinutes = 15 + Math.floor(rnd() * 30);
        const inTime = atTime(date, shiftHh, shiftMm);
        const outTime = atTime(date, endHh, endMm - earlyOutMinutes);
        const lomStage = lomStages[Math.floor(rnd() * lomStages.length)];
        data.push({
          employeeId: emp.id, date, shiftMasterId, status: "Present",
          inTime, outTime, workingMinutes: 480 - earlyOutMinutes, earlyOutMinutes,
          lomApprovalStatus: lomStage, lomApprovedMinutes: lomStage === "approved" ? earlyOutMinutes : null,
        });
      } else if (r < 0.32) {
        // Worked weekday overtime
        const otMinutes = 60 + Math.floor(rnd() * 90);
        const inTime = atTime(date, shiftHh, shiftMm);
        const outTime = atTime(date, endHh, endMm + otMinutes);
        const stage = otByEmployeeCycle[otCycleIdx++ % otByEmployeeCycle.length];
        data.push({
          employeeId: emp.id, date, shiftMasterId, status: "Present",
          inTime, outTime, workingMinutes: 480, otMinutesCalculated: otMinutes,
          otMinutesApproved: stage === "approved" ? otMinutes : null,
          otApprovalStatus: stage === "none" ? null : stage,
          otSettlementType: stage === "approved" ? "OT" : null,
        });
      } else {
        // Normal present, on time
        data.push({
          employeeId: emp.id, date, shiftMasterId, status: "Present",
          inTime: atTime(date, shiftHh, shiftMm), outTime: atTime(date, endHh, endMm), workingMinutes: 480,
        });
      }
    }

    await prisma.dailyAttendance.createMany({ data });
    rows += data.length;
  }

  console.log(`Created ${rows} DailyAttendance rows across ${employees.length} employees, last ${DAYS} days.`);
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
