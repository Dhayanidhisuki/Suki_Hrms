/**
 * Tier 6: populates the remaining empty attendance/leave-policy and
 * history/audit models for company 1 (DEMO):
 *
 *   AttendancePolicy, CompOffPolicy, MispunchPolicy, PermissionPolicy  — one
 *     company-wide singleton row each (companyId is @unique on all four).
 *   LeaveYearConfig, LeaveEncashmentConfig                            — same,
 *     company-wide singletons.
 *   LeaveTypeMaster                                                   — a
 *     small set of company-scoped leave-type rows (companyId+code unique),
 *     distinct from the older LeaveMaster (CL/SL/EL) already seeded.
 *   DepartmentWeeklyOff                                               — one
 *     row per department actually used by a DEMO employee's current
 *     JobInfo (Sunday weekly-off), unique on (companyId, departmentId, day).
 *   YearlyLeaveCalendar                                               — a
 *     handful of calendar-year leave-blackout/observance dates tied to the
 *     new LeaveTypeMaster rows, unique on (companyId, date).
 *   CompOffBalance, CompOffTransaction                                — one
 *     balance row per real employee plus a short CREDIT/DEBIT history.
 *   LeaveTransaction                                                  — a
 *     ledger (OPENING/ACCRUAL/AVAIL rows) per employee x existing LeaveMaster
 *     (CL/SL/EL), for leaveYear "FY2026-27".
 *   LeaveAccrualRun                                                   — a
 *     few completed monthly runs + one dry run, company-wide.
 *   ShiftAssignmentOverride, ShiftChangeRequest, ShiftChangeNotification —
 *     a handful of real employees, using the single existing ShiftMaster
 *     (DEMO-GEN) as both "current" and "requested"/"new" shift (it's the
 *     only shift seeded for DEMO, so override rows name the same shift —
 *     still exercises the FK/approval-stage/notification UI).
 *   DailyAttendanceHistory, AttendanceSourceDay                       — a
 *     few real employees x real recent dates, mirroring rows that already
 *     exist in DailyAttendance (seeded by seed-demo-attendance.mjs) as the
 *     "superseded" snapshot / raw per-source rollup.
 *   BiometricAttendanceImport                                        — a
 *     couple of raw legacy-format import rows, one matched to a real
 *     employee id directly (DEMO employees have no oldEmployeeCode, so the
 *     normal ingestion match can't run here) and one left unmatched, which
 *     is itself a real, seedable state per the model's own comment.
 *
 * SAFETY: same guard as every other seed-demo-*.mjs — refuses to run
 * against anything but a database literally named "hrmsdemo". Idempotent:
 * each section checks for existing rows (by unique key or a plain count
 * scoped to company 1) and skips if already seeded.
 *
 *   node scripts/seed-demo-tier6-attendance-leave-policy.mjs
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

function dateOnly(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d));
}

// ── Company-wide policy singletons ─────────────────────────────────────────
async function seedPolicySingletons(companyId) {
  await prisma.attendancePolicy.upsert({
    where: { companyId },
    update: {},
    create: {
      companyId,
      breakMinutesPerDay: 30,
      breakDeductible: false,
      lateGraceMinutes: 10,
      earlyOutGraceMinutes: 10,
      halfDayMinHours: 4,
      halfDayMaxHours: 8,
      minFullDayHours: 8,
      autoAbsentIfNoPunch: false,
    },
  });
  console.log("Seeded/confirmed AttendancePolicy singleton for company 1.");

  await prisma.compOffPolicy.upsert({
    where: { companyId },
    update: {},
    create: {
      companyId,
      minQualifyingHours: 4,
      qualifyingDayTypes: "WEEKLY_OFF,HOLIDAY",
      requiresApproval: true,
      expiryMonths: 3,
      allowEncashment: true,
      encashmentRatePerDay: 1500,
      autoCreditOnApproval: true,
      isActive: true,
    },
  });
  console.log("Seeded/confirmed CompOffPolicy singleton for company 1.");

  await prisma.mispunchPolicy.upsert({
    where: { companyId },
    update: {},
    create: { companyId, maxBackdateDays: 60, maxRequestsPerMonth: 3, isActive: true },
  });
  console.log("Seeded/confirmed MispunchPolicy singleton for company 1.");

  await prisma.permissionPolicy.upsert({
    where: { companyId },
    update: {},
    create: { companyId, freeHoursPerMonth: 2 },
  });
  console.log("Seeded/confirmed PermissionPolicy singleton for company 1.");

  await prisma.leaveYearConfig.upsert({
    where: { companyId },
    update: {},
    create: {
      companyId,
      basis: "FINANCIAL",
      iseWindowStartMonth: 1,
      iseWindowStartDay: 1,
      iseWindowEndMonth: 1,
      iseWindowEndDay: 31,
      lapseWarningDays: "60,15",
      accrualRunHour: 1,
      accrualRunMinute: 30,
    },
  });
  console.log("Seeded/confirmed LeaveYearConfig singleton for company 1.");

  await prisma.leaveEncashmentConfig.upsert({
    where: { companyId },
    update: {},
    create: {
      companyId,
      calculationBasis: "GROSS",
      denominator: 26,
      minServiceMonths: 12,
      maxEncashableDays: 45,
      includeEarnedOnly: true,
      prorateByLop: false,
      isActive: true,
    },
  });
  console.log("Seeded/confirmed LeaveEncashmentConfig singleton for company 1.");
}

// ── LeaveTypeMaster + YearlyLeaveCalendar ───────────────────────────────────
async function seedLeaveTypeMaster(companyId) {
  const DEFS = [
    { code: "CL2", name: "Casual Leave (New)", color: "#3B82F6", description: "Casual leave, new leave-engine type master." },
    { code: "SL2", name: "Sick Leave (New)", color: "#EF4444", description: "Sick leave, new leave-engine type master." },
    { code: "EL2", name: "Earned Leave (New)", color: "#22C55E", description: "Earned leave, new leave-engine type master." },
    { code: "ML", name: "Maternity Leave", color: "#F472B6", description: "Statutory maternity leave." },
  ];
  const created = [];
  for (const d of DEFS) {
    const row = await prisma.leaveTypeMaster.upsert({
      where: { companyId_code: { companyId, code: d.code } },
      update: { name: d.name, color: d.color, description: d.description },
      create: { companyId, ...d },
    });
    created.push(row);
  }
  console.log(`Seeded/confirmed ${created.length} LeaveTypeMaster rows for company 1.`);

  const existingCal = await prisma.yearlyLeaveCalendar.count({ where: { companyId } });
  if (existingCal > 0) {
    console.log("YearlyLeaveCalendar rows already exist — skipping.");
    return created;
  }
  const CAL_DEFS = [
    [dateOnly(2026, 1, 15), "Leave blackout — month-end close", created[2]],
    [dateOnly(2026, 3, 31), "Leave blackout — FY close", created[2]],
    [dateOnly(2026, 10, 20), "Observance — pre-Diwali leave freeze", created[0]],
  ];
  for (const [date, name, leaveType] of CAL_DEFS) {
    await prisma.yearlyLeaveCalendar.upsert({
      where: { companyId_date: { companyId, date } },
      update: { name, leaveTypeMasterId: leaveType.id },
      create: { companyId, date, name, leaveTypeMasterId: leaveType.id },
    });
  }
  console.log(`Seeded ${CAL_DEFS.length} YearlyLeaveCalendar rows for company 1.`);
  return created;
}

// ── DepartmentWeeklyOff ─────────────────────────────────────────────────────
async function seedDepartmentWeeklyOff(companyId, employees, adminUserId) {
  const existing = await prisma.departmentWeeklyOff.count({ where: { companyId } });
  if (existing > 0) return console.log("DepartmentWeeklyOff rows already exist — skipping.");

  const deptIds = [...new Set(employees.map((e) => e.jobInfos[0]?.departmentId).filter(Boolean))];
  let n = 0;
  for (const departmentId of deptIds) {
    await prisma.departmentWeeklyOff.upsert({
      where: { companyId_departmentId_weekOffDay: { companyId, departmentId, weekOffDay: 0 } },
      update: {},
      create: { companyId, departmentId, weekOffDay: 0, isFrozen: false, createdByUserId: adminUserId },
    });
    n++;
  }
  console.log(`Seeded ${n} DepartmentWeeklyOff rows (Sunday off), one per department actually used by a DEMO employee.`);
}

// ── CompOffBalance + CompOffTransaction ─────────────────────────────────────
async function seedCompOff(employees, adminUserId) {
  const existing = await prisma.compOffBalance.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("CompOffBalance rows already exist — skipping CompOffBalance/CompOffTransaction seed.");

  let balRows = 0;
  let txnRows = 0;
  for (const [i, emp] of employees.entries()) {
    // Spread across a few realistic states: some with an untouched balance,
    // some with used/expired history, matching how real comp-off would
    // accumulate over a quarter.
    const earned = [2, 1, 3, 0][i % 4];
    const used = [1, 0, 1, 0][i % 4];
    const expired = i % 7 === 0 ? 1 : 0;
    const balance = earned - used - expired;

    await prisma.compOffBalance.create({
      data: { employeeId: emp.id, balance, earned, used, expired, encashed: 0 },
    });
    balRows++;

    let running = 0;
    const txns = [];
    for (let k = 0; k < earned; k++) {
      running += 1;
      txns.push({
        employeeId: emp.id,
        date: dateOnly(2026, 7 + k, 12),
        type: "CREDIT",
        days: 1,
        balanceAfter: running,
        reason: "Worked a weekly-off day — OT approved as COMP_OFF.",
        sourceType: "OT_APPROVAL",
      });
    }
    for (let k = 0; k < used; k++) {
      running -= 1;
      txns.push({
        employeeId: emp.id,
        date: dateOnly(2026, 9, 10 + k),
        type: "DEBIT",
        days: -1,
        balanceAfter: running,
        reason: "Availed against a leave application.",
        sourceType: "LEAVE",
      });
    }
    for (let k = 0; k < expired; k++) {
      running -= 1;
      txns.push({
        employeeId: emp.id,
        date: dateOnly(2026, 10, 1),
        type: "EXPIRE",
        days: -1,
        balanceAfter: running,
        reason: "Comp-off expired after 3 months unused.",
        sourceType: "EXPIRY",
      });
    }
    if (txns.length > 0) {
      await prisma.compOffTransaction.createMany({ data: txns });
      txnRows += txns.length;
    }
  }
  console.log(`Seeded ${balRows} CompOffBalance rows + ${txnRows} CompOffTransaction rows across ${employees.length} employees.`);
}

// ── LeaveTransaction ─────────────────────────────────────────────────────────
async function seedLeaveTransaction(companyId, employees, leaveMasters, adminUserId) {
  const existing = await prisma.leaveTransaction.count({ where: { companyId } });
  if (existing > 0) return console.log("LeaveTransaction rows already exist — skipping.");

  const leaveYear = "FY2026-27";
  let n = 0;
  for (const emp of employees) {
    for (const lt of leaveMasters) {
      const accrued = Number(lt.defaultAnnualDays) || 12;
      const availed = (emp.id + lt.id) % 4; // 0..3, varies per employee/type
      await prisma.leaveTransaction.create({
        data: {
          companyId,
          employeeId: emp.id,
          leaveMasterId: lt.id,
          leaveYear,
          txnType: "OPENING",
          txnDate: dateOnly(2026, 4, 1),
          days: 0,
          sourceRefType: "ACCRUAL_RUN",
          remark: "Opening balance for FY2026-27.",
        },
      });
      await prisma.leaveTransaction.create({
        data: {
          companyId,
          employeeId: emp.id,
          leaveMasterId: lt.id,
          leaveYear,
          txnType: "ACCRUAL",
          txnDate: dateOnly(2026, 4, 1),
          days: accrued,
          sourceRefType: "ACCRUAL_RUN",
          remark: `Annual accrual credited (${lt.code}).`,
        },
      });
      n += 2;
      if (availed > 0) {
        await prisma.leaveTransaction.create({
          data: {
            companyId,
            employeeId: emp.id,
            leaveMasterId: lt.id,
            leaveYear,
            txnType: "AVAIL",
            txnDate: dateOnly(2026, 8, 15),
            days: -availed,
            sourceRefType: "LEAVE_APPLICATION",
            remark: `Leave availed (${lt.code}).`,
            createdByUserId: adminUserId,
          },
        });
        n++;
      }
    }
  }
  console.log(`Seeded ${n} LeaveTransaction rows (${employees.length} employees x ${leaveMasters.length} leave types, ${leaveYear}).`);
}

// ── LeaveAccrualRun ───────────────────────────────────────────────────────
async function seedLeaveAccrualRun(companyId, adminUserId) {
  const existing = await prisma.leaveAccrualRun.count({ where: { companyId } });
  if (existing > 0) return console.log("LeaveAccrualRun rows already exist — skipping.");

  const RUNS = [
    { period: "2026-08", runType: "MONTHLY", status: "COMPLETED", employeesProcessed: 24, txnsPosted: 48 },
    { period: "2026-09", runType: "MONTHLY", status: "COMPLETED", employeesProcessed: 24, txnsPosted: 48 },
    { period: "2026-10", runType: "DRY_RUN", status: "COMPLETED", employeesProcessed: 24, txnsPosted: 0, reason: "Preview before committing October accrual." },
  ];
  for (const r of RUNS) {
    await prisma.leaveAccrualRun.create({
      data: {
        companyId,
        leaveYear: "FY2026-27",
        period: r.period,
        runType: r.runType,
        status: r.status,
        employeesProcessed: r.employeesProcessed,
        txnsPosted: r.txnsPosted,
        finishedAt: new Date(),
        triggeredByUserId: adminUserId,
        reason: r.reason ?? null,
      },
    });
  }
  console.log(`Seeded ${RUNS.length} LeaveAccrualRun rows (2 monthly COMPLETED + 1 DRY_RUN).`);
}

// ── Shift override/change/notification ─────────────────────────────────────
async function seedShiftChanges(employees, shiftId, adminUserId) {
  const existing = await prisma.shiftAssignmentOverride.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing === 0) {
    let n = 0;
    for (const [i, emp] of employees.slice(0, 5).entries()) {
      await prisma.shiftAssignmentOverride.upsert({
        where: { employeeId_date: { employeeId: emp.id, date: dateOnly(2026, 10, 10 + i) } },
        update: {},
        create: {
          employeeId: emp.id,
          date: dateOnly(2026, 10, 10 + i),
          shiftMasterId: shiftId,
          reason: "One-off shift override for a client deadline.",
          createdByUserId: adminUserId,
        },
      });
      n++;
    }
    console.log(`Seeded ${n} ShiftAssignmentOverride rows.`);
  } else {
    console.log("ShiftAssignmentOverride rows already exist — skipping.");
  }

  const existingReq = await prisma.shiftChangeRequest.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existingReq === 0) {
    const statuses = ["pending", "approved", "rejected"];
    let n = 0;
    for (const [i, emp] of employees.slice(5, 11).entries()) {
      const status = statuses[i % statuses.length];
      await prisma.shiftChangeRequest.create({
        data: {
          employeeId: emp.id,
          requestedDate: dateOnly(2026, 10, 15 + i),
          currentShiftMasterId: shiftId,
          requestedShiftMasterId: shiftId,
          reason: "Requesting a shift adjustment for a personal commitment.",
          status,
          currentStageOrder: status === "pending" ? 1 : 2,
          ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: new Date() } : {}),
          ...(status === "rejected" ? { rejectedByUserId: adminUserId, rejectedAt: new Date(), rejectionReason: "Shift coverage not available that week." } : {}),
        },
      });
      n++;
    }
    console.log(`Seeded ${n} ShiftChangeRequest rows (pending/approved/rejected).`);
  } else {
    console.log("ShiftChangeRequest rows already exist — skipping.");
  }

  const existingNotif = await prisma.shiftChangeNotification.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existingNotif === 0) {
    let n = 0;
    for (const [i, emp] of employees.slice(11, 15).entries()) {
      await prisma.shiftChangeNotification.create({
        data: {
          employeeId: emp.id,
          date: dateOnly(2026, 10, 1 + i),
          oldShiftMasterId: shiftId,
          newShiftMasterId: shiftId,
          reason: "Shift realigned to the department's standard roster.",
          isRead: i % 2 === 0,
          createdByUserId: adminUserId,
        },
      });
      n++;
    }
    console.log(`Seeded ${n} ShiftChangeNotification rows.`);
  } else {
    console.log("ShiftChangeNotification rows already exist — skipping.");
  }
}

// ── DailyAttendanceHistory + AttendanceSourceDay ────────────────────────────
async function seedAttendanceHistoryAndSource(employees) {
  const existingHist = await prisma.dailyAttendanceHistory.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existingHist === 0) {
    let n = 0;
    for (const [i, emp] of employees.slice(0, 6).entries()) {
      const date = dateOnly(2026, 10, 2 + i);
      await prisma.dailyAttendanceHistory.create({
        data: {
          employeeId: emp.id,
          date,
          status: "MissingPunch",
          inTime: new Date(date.getTime() + 9 * 3600 * 1000),
          outTime: null,
          workingMinutes: 0,
          lateMinutes: 0,
          earlyOutMinutes: 0,
          otMinutesCalculated: 0,
          source: "biometric",
          remarks: "Superseded after a manual mispunch correction was approved.",
          inSource: "biometric",
          changedBySource: "manual",
        },
      });
      n++;
    }
    console.log(`Seeded ${n} DailyAttendanceHistory rows (pre-correction snapshots).`);
  } else {
    console.log("DailyAttendanceHistory rows already exist — skipping.");
  }

  const existingSrc = await prisma.attendanceSourceDay.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existingSrc === 0) {
    let n = 0;
    for (const [i, emp] of employees.slice(0, 8).entries()) {
      const date = dateOnly(2026, 10, 1 + i);
      await prisma.attendanceSourceDay.upsert({
        where: { employeeId_date_source: { employeeId: emp.id, date, source: "biometric" } },
        update: {},
        create: {
          employeeId: emp.id,
          date,
          source: "biometric",
          inTime: new Date(date.getTime() + 9 * 3600 * 1000),
          outTime: new Date(date.getTime() + 18 * 3600 * 1000),
          sourceRowId: `BIO-${emp.id}-${i}`,
        },
      });
      n++;
      if (i % 2 === 0) {
        await prisma.attendanceSourceDay.upsert({
          where: { employeeId_date_source: { employeeId: emp.id, date, source: "app" } },
          update: {},
          create: {
            employeeId: emp.id,
            date,
            source: "app",
            inTime: new Date(date.getTime() + 9 * 3600 * 1000 + 5 * 60000),
            outTime: new Date(date.getTime() + 18 * 3600 * 1000 - 3 * 60000),
            inLatitude: 13.0827,
            inLongitude: 80.2707,
            sourceRowId: `APP-${emp.id}-${i}`,
          },
        });
        n++;
      }
    }
    console.log(`Seeded ${n} AttendanceSourceDay rows (biometric + app rollups).`);
  } else {
    console.log("AttendanceSourceDay rows already exist — skipping.");
  }
}

// ── BiometricAttendanceImport ────────────────────────────────────────────────
async function seedBiometricImport(companyId, employees) {
  const existing = await prisma.biometricAttendanceImport.count({ where: { companyId } });
  if (existing > 0) return console.log("BiometricAttendanceImport rows already exist — skipping.");

  // DEMO employees have no oldEmployeeCode (the real ingestion-time match
  // key), so we set matchedEmployeeId directly here rather than faking a
  // code. One row is deliberately left unmatched — a real, expected state
  // per the model's own comment, not a gap.
  const matchedEmp = employees[0];
  const DEFS = [
    {
      empIdRaw: String(matchedEmp.employeeCode),
      matchedEmployeeId: matchedEmp.id,
      year: 2026,
      attForMonth: "Sep-Oct",
      periodStartDate: dateOnly(2026, 9, 21),
      fromWhere: "BIOMETRIC",
      total: 22, totalLom: 1.5, totalOtHrs: 6,
      day1: 8, day2: 8, day3: 8, day4: 8, day5: 8,
    },
    {
      empIdRaw: "EMP-LEGACY-9999",
      matchedEmployeeId: null,
      year: 2026,
      attForMonth: "Sep-Oct",
      periodStartDate: dateOnly(2026, 9, 21),
      fromWhere: "BIOMETRIC",
      total: 20, totalLom: 0, totalOtHrs: 0,
      day1: 8, day2: 8,
    },
  ];
  for (const d of DEFS) {
    await prisma.biometricAttendanceImport.upsert({
      where: { companyId_empIdRaw_year_attForMonth: { companyId, empIdRaw: d.empIdRaw, year: d.year, attForMonth: d.attForMonth } },
      update: {},
      create: { companyId, ...d },
    });
  }
  console.log(`Seeded ${DEFS.length} BiometricAttendanceImport rows (1 matched to a real employee, 1 left unmatched).`);
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  if (!admin) { console.error("DEMO admin login not found."); process.exit(1); }

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id, deletedAt: null },
    include: { jobInfos: { where: { effectiveTo: null } } },
    orderBy: { id: "asc" },
  });
  if (employees.length === 0) { console.error("No employees found — run seed-demo-full.mjs first."); process.exit(1); }

  const shift = await prisma.shiftMaster.findFirst({ where: { code: "DEMO-GEN" } });
  if (!shift) { console.error('No "DEMO-GEN" shift found.'); process.exit(1); }

  const leaveMasters = await prisma.leaveMaster.findMany({ where: { code: { in: ["CL", "SL", "EL"] } } });

  await seedPolicySingletons(company.id);
  await seedLeaveTypeMaster(company.id);
  await seedDepartmentWeeklyOff(company.id, employees, admin.id);
  await seedCompOff(employees, admin.id);
  await seedLeaveTransaction(company.id, employees, leaveMasters, admin.id);
  await seedLeaveAccrualRun(company.id, admin.id);
  await seedShiftChanges(employees, shift.id, admin.id);
  await seedAttendanceHistoryAndSource(employees);
  await seedBiometricImport(company.id, employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
