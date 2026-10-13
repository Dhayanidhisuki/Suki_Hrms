/**
 * Adds 5 new DEMO employees (ids auto-increment after the existing 24),
 * each on a DIFFERENT shift, each with a DIFFERENT Time Office scenario
 * profile — so between them every LOP/LOM/Leave/Comp-Off/Permission case
 * is represented on a distinct person, not reused from the existing 24.
 *
 * ShiftMaster is a GLOBAL table (no companyId) — only one shift ("General
 * Shift") existed before this script. It adds 4 more (Morning/Evening/
 * Night/Rotational), idempotent by code, visible to every company, not
 * just DEMO. The 5th new employee reuses the existing General Shift, so
 * the 5 employees land on 5 distinct shifts.
 *
 * Deliberately does NOT touch PayrollRun #1 (September 2026) — it's
 * already Approved, and the real engine refuses to recalculate an
 * Approved/Locked run (checkPayrollRunEditable), so retrofitting these 5
 * into it would mean either faking a PayrollLine by hand (the exact
 * mistake the LOP-STD bug came from) or un-approving a run the demo
 * already relies on. Their salary structure IS seeded, so running the
 * real Calculate on the October 2026 run (still DRAFT) will pick them up
 * live — see scripts/seed-demo-payroll-run.mjs for that pattern, run it
 * with MONTH=10 (or just click Calculate in the UI) when ready.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips an employee if one with that exact code
 * already exists.
 *
 *   node scripts/seed-demo-tier7-five-shift-employees.mjs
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

const ATT_FROM = new Date(Date.UTC(2026, 8, 1)); // Sep 1 2026 — same 60-day window the other 24 use
const ATT_TO = new Date(Date.UTC(2026, 9, 5));   // through Oct 4 2026, exclusive

async function seedShifts() {
  const defs = [
    { code: "DEMO-MORN", name: "Morning Shift", startTime: "06:00", endTime: "15:00", graceMinutes: 10, nightAllowed: false, breakMinutes: 30 },
    { code: "DEMO-EVE", name: "Evening Shift", startTime: "14:00", endTime: "23:00", graceMinutes: 10, nightAllowed: false, breakMinutes: 30 },
    { code: "DEMO-NIGHT", name: "Night Shift", startTime: "22:00", endTime: "07:00", graceMinutes: 15, nightAllowed: true, breakMinutes: 30, nightAllowanceAmount: 150, nightAllowanceFromHour: 22 },
    { code: "DEMO-ROT", name: "Rotational Shift", startTime: "10:00", endTime: "19:00", graceMinutes: 10, nightAllowed: false, breakMinutes: 30 },
  ];
  const byCode = {};
  for (const d of defs) {
    let row = await prisma.shiftMaster.findUnique({ where: { code: d.code } });
    if (!row) {
      row = await prisma.shiftMaster.create({ data: d });
      console.log(`Created ShiftMaster "${d.name}" (${d.code}).`);
    }
    byCode[d.code] = row;
  }
  const general = await prisma.shiftMaster.findUnique({ where: { code: "DEMO-GEN" } });
  return { morning: byCode["DEMO-MORN"], evening: byCode["DEMO-EVE"], night: byCode["DEMO-NIGHT"], rotational: byCode["DEMO-ROT"], general };
}

// status: Present | Absent | HalfDay | WeeklyOff | LOP | MissingPunch
function buildDays(profile) {
  const days = [];
  for (let d = new Date(ATT_FROM); d < ATT_TO; d = new Date(d.getTime() + 86400000)) {
    const dow = d.getUTCDay(); // 0 = Sunday
    days.push({ date: new Date(d), dow });
  }
  return days;
}

async function seedAttendanceFor(employeeId, shift, profile) {
  const shiftId = shift?.id;
  // Parse this employee's ACTUAL assigned shift start/end ("HH:MM" strings)
  // instead of hardcoding General Shift's 09:00-18:00 for everyone — that
  // was the original bug (every employee's punches showed General Shift
  // timing regardless of which shift they were actually on).
  const [startH, startM] = (shift?.startTime ?? "09:00").split(":").map(Number);
  const [endH, endM] = (shift?.endTime ?? "18:00").split(":").map(Number);
  const crossesMidnight = endH < startH || (endH === startH && endM <= startM); // e.g. Night Shift 22:00-07:00
  const shiftSpanMinutes = crossesMidnight ? (endH * 60 + endM + 1440) - (startH * 60 + startM) : (endH * 60 + endM) - (startH * 60 + startM);
  const existing = await prisma.dailyAttendance.count({ where: { employeeId } });
  if (existing > 0) return console.log(`  DailyAttendance already exists for employee ${employeeId} — skipping.`);

  const days = buildDays();
  let idx = 0;
  for (const { date, dow } of days) {
    idx++;
    let status = "Present";
    let lateMinutes = 0, earlyOutMinutes = 0, otCalc = 0, otApproved = null, workingMinutes = 0;
    let inTime = null, outTime = null;

    if (dow === 0) {
      status = "WeeklyOff";
    } else if (profile === "lom-heavy" && idx % 4 === 0) {
      lateMinutes = 20 + (idx % 5) * 10; // frequent, escalating lateness
    } else if (profile === "lop-heavy" && idx % 9 === 0) {
      status = "LOP";
    } else if (profile === "ot-earlyout" && idx % 6 === 0) {
      otCalc = 60 + (idx % 3) * 30;
      otApproved = otCalc;
    } else if (profile === "ot-earlyout" && idx % 5 === 0) {
      earlyOutMinutes = 15 + (idx % 4) * 10;
    } else if (profile === "absence-heavy" && idx % 8 === 0) {
      status = "Absent";
    } else if (profile === "absence-heavy" && idx % 11 === 0) {
      status = "HalfDay";
    } else if (profile === "clean" && idx % 15 === 0) {
      // one single mild late day, otherwise a clean record
      lateMinutes = 12;
    }

    // Same convention as the existing (correct) 24 employees' data:
    // - Present: workingMinutes = raw (out - in) duration minus a 60-minute
    //   lunch break. Late arrival / early-out / OT all show up by actually
    //   moving in/out, which is what makes workingMinutes vary day to day —
    //   the original bug here hardcoded workingMinutes=480 for every single
    //   day regardless of lateness, so it never visibly changed.
    // - HalfDay: out-punch at exactly half the shift's span, no break
    //   subtracted (a 9h shift's half day is 270 min, not 240).
    if (status === "Present") {
      const baseIn = new Date(date);
      baseIn.setUTCHours(startH, startM + lateMinutes, 0, 0);
      inTime = baseIn;
      const baseOut = new Date(date);
      if (crossesMidnight) baseOut.setUTCDate(baseOut.getUTCDate() + 1);
      baseOut.setUTCHours(endH, endM - earlyOutMinutes + otCalc, 0, 0);
      outTime = baseOut;
      workingMinutes = Math.max(0, Math.round((outTime.getTime() - inTime.getTime()) / 60000) - 60);
    } else if (status === "HalfDay") {
      const baseIn = new Date(date);
      baseIn.setUTCHours(startH, startM, 0, 0);
      inTime = baseIn;
      outTime = new Date(baseIn.getTime() + (shiftSpanMinutes / 2) * 60000);
      workingMinutes = Math.round(shiftSpanMinutes / 2);
    }

    await prisma.dailyAttendance.create({
      data: {
        employeeId, date, shiftMasterId: shiftId, status,
        inTime, outTime, workingMinutes, lateMinutes, earlyOutMinutes,
        otMinutesCalculated: otCalc, otMinutesApproved: otApproved,
        otApprovalStatus: otApproved ? "approved" : null,
        otSettlementType: otApproved ? "OT" : null,
      },
    });
  }
  console.log(`  Seeded ${days.length} DailyAttendance rows for employee ${employeeId} (profile: ${profile}).`);
}

async function rollUpSeptember(employeeId) {
  const existing = await prisma.monthlyAttendanceSummary.findFirst({ where: { employeeId, year: 2026, month: 9 } });
  if (existing) return;
  const from = new Date(Date.UTC(2026, 8, 1));
  const to = new Date(Date.UTC(2026, 9, 1));
  const rows = await prisma.dailyAttendance.findMany({ where: { employeeId, date: { gte: from, lt: to } } });
  const count = (s) => rows.filter((r) => r.status === s).length;
  const totalWorkingDays = 30;
  const weeklyOffCount = count("WeeklyOff");
  const absentDays = count("Absent") + count("MissingPunch") + count("LOP");
  const halfDays = count("HalfDay");
  const presentDays = count("Present") + halfDays * 0.5;
  const payableDays = totalWorkingDays - weeklyOffCount - absentDays - halfDays * 0.5;
  const otMinutesTotal = rows.reduce((s, r) => s + (r.otMinutesApproved ?? 0), 0);
  const lateMinutesTotal = rows.reduce((s, r) => s + (r.lateMinutes ?? 0), 0);
  const earlyOutMinutesTotal = rows.reduce((s, r) => s + (r.earlyOutMinutes ?? 0), 0);
  await prisma.monthlyAttendanceSummary.create({
    data: {
      employeeId, year: 2026, month: 9,
      totalWorkingDays: totalWorkingDays - weeklyOffCount,
      payableDays, presentDays, absentDays, lopDays: absentDays,
      otMinutesTotal, lateMinutesTotal, earlyOutMinutesTotal,
      status: "READY_FOR_PAYROLL",
      finalizedAt: new Date(), readyForPayrollAt: new Date(), verifiedAt: new Date(),
    },
  });
}

async function seedSalary(employeeId, base) {
  const existing = await prisma.employeeSalaryRevision.findFirst({ where: { employeeId } });
  if (existing) return;
  const comps = await prisma.salaryComponent.findMany({ where: { companyId: 1, code: { in: ["BASIC", "HRA", "CONVEYANCE", "SPL_ALLOW"] } } });
  const byCode = Object.fromEntries(comps.map((c) => [c.code, c]));
  const basic = Math.round(base * 0.4);
  const hra = Math.round(base * 0.2);
  const conveyance = 1600;
  const splAllow = base - basic - hra - conveyance;
  const gross = basic + hra + conveyance + splAllow;
  const revision = await prisma.employeeSalaryRevision.create({
    data: { employeeId, financialYear: "2026-27", grossSalary: gross, netSalary: Math.round(gross * 0.85), effectiveFrom: new Date("2025-06-01") },
  });
  for (const [code, amount] of [["BASIC", basic], ["HRA", hra], ["CONVEYANCE", conveyance], ["SPL_ALLOW", splAllow]]) {
    if (!byCode[code]) continue;
    await prisma.employeeSalaryComponent.create({ data: { salaryRevisionId: revision.id, salaryComponentId: byCode[code].id, amount } });
  }
}

async function seedLeaveBalance(employeeId) {
  const leaveTypes = await prisma.leaveMaster.findMany({ where: { code: { in: ["CL", "SL", "EL"] } } });
  for (const lt of leaveTypes) {
    const existing = await prisma.leaveBalance.findFirst({ where: { employeeId, leaveMasterId: lt.id, year: 2026 } });
    if (existing) continue;
    await prisma.leaveBalance.create({
      data: { employeeId, leaveMasterId: lt.id, year: 2026, openingBalance: 0, closingBalance: Number(lt.defaultAnnualDays), accrued: Number(lt.defaultAnnualDays), availed: 0 },
    });
  }
}

async function seedLeaveApplication(employeeId, leaveCode, status, fromDate, toDate, days) {
  const existing = await prisma.leaveApplication.findFirst({ where: { employeeId } });
  if (existing) return;
  const leaveMaster = await prisma.leaveMaster.findUnique({ where: { code: leaveCode } });
  if (!leaveMaster) return;
  await prisma.leaveApplication.create({
    data: {
      employeeId, leaveMasterId: leaveMaster.id, fromDate, toDate, numberOfDays: days,
      reason: "Demo seed scenario.", status, appliedAt: new Date("2026-09-20"),
    },
  });
}

async function seedCompOff(employeeId, balance, earned, used) {
  const existing = await prisma.compOffBalance.findFirst({ where: { employeeId } });
  if (existing) return;
  await prisma.compOffBalance.create({ data: { employeeId, balance, earned, used, expired: 0, encashed: 0 } });
  let running = 0;
  for (let i = 0; i < earned; i++) {
    running += 1;
    await prisma.compOffTransaction.create({
      data: {
        employeeId, date: new Date(2026, 7, 10 + i * 5), type: "CREDIT", days: 1, balanceAfter: running,
        reason: "Worked a weekly-off day — OT approved as COMP_OFF.", sourceType: "OT_APPROVAL",
      },
    });
  }
  for (let i = 0; i < used; i++) {
    running -= 1;
    await prisma.compOffTransaction.create({
      data: {
        employeeId, date: new Date(2026, 8, 15 + i * 3), type: "DEBIT", days: -1, balanceAfter: running,
        reason: "Availed against a leave application.", sourceType: "LEAVE",
      },
    });
  }
}

async function seedPermission(employeeId, status) {
  const existing = await prisma.permissionRequest.findFirst({ where: { employeeId } });
  if (existing) return;
  await prisma.permissionRequest.create({
    data: {
      employeeId, date: new Date("2026-10-03"),
      fromTime: new Date("2026-10-03T10:00:00Z"), toTime: new Date("2026-10-03T12:00:00Z"), hours: 2,
      reason: "Demo seed scenario.", status, appliedAt: new Date("2026-10-02"),
      exceedsAllowance: false, excessHours: 0,
    },
  });
}

const PLAN = [
  {
    code: "DEMO025", firstName: "Vikram", lastName: "Shetty",
    deptName: "PLANNING", desigName: "SUPERVISOR", shiftKey: "morning",
    base: 26500, profile: "lom-heavy",
    leave: { code: "SL", status: "pending_manager", from: new Date("2026-10-10"), to: new Date("2026-10-11"), days: 2 },
    compOff: { balance: 1, earned: 2, used: 1 },
    permission: "pending_manager",
  },
  {
    code: "DEMO026", firstName: "Nandini", lastName: "Krishnan",
    deptName: "PACKING", desigName: "PACKING", shiftKey: "evening",
    base: 24000, profile: "lop-heavy",
    leave: { code: "CL", status: "pending_hr", from: new Date("2026-10-08"), to: new Date("2026-10-08"), days: 1 },
    compOff: { balance: 0, earned: 1, used: 1 },
    permission: "approved",
  },
  {
    code: "DEMO027", firstName: "Ashwin", lastName: "Varma",
    deptName: "EXPORTS & LOGISTICS", desigName: "EXECUTIVE", shiftKey: "night",
    base: 32000, profile: "ot-earlyout",
    leave: { code: "EL", status: "approved", from: new Date("2026-09-22"), to: new Date("2026-09-23"), days: 2 },
    compOff: { balance: 3, earned: 3, used: 0 },
    permission: "rejected",
  },
  {
    code: "DEMO028", firstName: "Swathi", lastName: "Balan",
    deptName: "MAINTENANCE", desigName: "MAINTENANCE", shiftKey: "rotational",
    base: 27000, profile: "absence-heavy",
    leave: { code: "SL", status: "returned", from: new Date("2026-09-26"), to: new Date("2026-09-27"), days: 2 },
    compOff: { balance: 0, earned: 0, used: 0 },
    permission: "pending_hr",
  },
  {
    code: "DEMO029", firstName: "Harish", lastName: "Chandran",
    deptName: "ENGINEERING", desigName: "ENGINEER", shiftKey: "general",
    base: 38000, profile: "clean",
    leave: { code: "EL", status: "approved", from: new Date("2026-10-15"), to: new Date("2026-10-17"), days: 3 },
    compOff: { balance: 2, earned: 2, used: 0 },
    permission: "approved",
  },
];

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  const shifts = await seedShifts();
  const shiftByKey = { morning: shifts.morning, evening: shifts.evening, night: shifts.night, rotational: shifts.rotational, general: shifts.general };

  const manager = await prisma.employee.findFirst({ where: { companyId: company.id, firstName: "Arun", lastName: "Kumar" }, select: { id: true } });

  for (const p of PLAN) {
    let emp = await prisma.employee.findFirst({ where: { companyId: company.id, oldEmployeeCode: p.code } });
    if (emp) {
      console.log(`${p.code} (${p.firstName} ${p.lastName}) already exists as employee ${emp.id} — skipping creation, still topping up related data.`);
    } else {
      const dept = await prisma.department.findFirst({ where: { name: p.deptName } });
      const desig = await prisma.designation.findFirst({ where: { name: p.desigName } });
      const empType = await prisma.employeeType.findFirst({ where: { name: "PERMANENT" } });
      const unit = await prisma.unit.findFirst();
      const shift = shiftByKey[p.shiftKey];

      emp = await prisma.employee.create({
        data: {
          companyId: company.id, employeeCode: p.code, oldEmployeeCode: p.code, firstName: p.firstName, lastName: p.lastName,
          status: "active", isActive: true, reportingManagerId: manager?.id ?? null,
        },
      });
      await prisma.jobInfo.create({
        data: {
          employeeId: emp.id, departmentId: dept?.id, designationId: desig?.id, employeeTypeId: empType?.id,
          unitId: unit?.id, shiftMasterId: shift?.id,
          joinDate: new Date("2025-06-01"), effectiveFrom: new Date("2025-06-01"), effectiveTo: null,
          esiApplicable: p.base <= 21000, professionalTaxApplicable: false, pfApplicable: true, overtimeAllowed: true,
        },
      });
      console.log(`Created employee ${emp.id}: ${p.firstName} ${p.lastName} — ${p.deptName} / ${p.desigName} — shift "${shift?.name}".`);
    }

    console.log(`  Seeding Time Office for ${p.firstName} ${p.lastName} (profile: ${p.profile})...`);
    const shift = shiftByKey[p.shiftKey];
    await seedAttendanceFor(emp.id, shift, p.profile);
    await rollUpSeptember(emp.id);
    await seedSalary(emp.id, p.base);
    await seedLeaveBalance(emp.id);
    await seedLeaveApplication(emp.id, p.leave.code, p.leave.status, p.leave.from, p.leave.to, p.leave.days);
    await seedCompOff(emp.id, p.compOff.balance, p.compOff.earned, p.compOff.used);
    await seedPermission(emp.id, p.permission);
  }

  console.log("\nDone. Summary:");
  for (const p of PLAN) {
    const emp = await prisma.employee.findFirst({ where: { companyId: company.id, oldEmployeeCode: p.code }, select: { id: true } });
    console.log(`  #${emp.id} ${p.firstName} ${p.lastName} — ${shiftByKey[p.shiftKey].name} — profile: ${p.profile} — leave: ${p.leave.code}/${p.leave.status} — permission: ${p.permission}`);
  }
  console.log("\nNOTE: these 5 are NOT in the already-Approved September PayrollRun #1 (the real engine refuses to recalculate an Approved run). Their salary structure is ready — run Calculate on the October 2026 run (still DRAFT) to see their payroll computed live by the real engine.");
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
