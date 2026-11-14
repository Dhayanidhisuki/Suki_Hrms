/**
 * Phase 5 — Time Office / Workforce demo data on the real code paths.
 *
 * - Reopens October's MonthlyAttendanceSummary (current month = OPEN) so
 *   request flows work this month.
 * - Files APPROVED leave through createApprovedLeave() (the same function
 *   HR Leave Entry calls — balance ledger + attendance + audit + notify)
 *   on a spread of the scenario's October absence days.
 * - Flags the worked holiday/weekly-off days with OT settlement state so the
 *   OT->comp-off conversion queue has convertible days, then files real
 *   OtConversionRequests (pending / approved via approveConversion /
 *   rejected via rejectConversion).
 * - Marks the two punch-on-leave conflict days on DailyAttendance
 *   (leaveConflict* flags — what the sync derivation sets) plus a pending
 *   leave application, so the HR conflicts queue has rows.
 * - Leaves the rest of the absence days uncovered -> they stay Absent/LOP,
 *   which is what payroll needs to show.
 *
 *   npx tsx scripts/seed-demo-phase5-timeoffice.mts
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.join(ROOT, "..");
for (const envFile of [".env", ".env.local"]) {
  const p = path.join(REPO, envFile);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const { createApprovedLeave } = await import("../src/lib/leave/hrLeave");
const { validateNewRequest, approveConversion, rejectConversion } = await import("../src/lib/otConversion");

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe<any[]>("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  const companyId = company!.id;
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  const userId = admin?.id ?? null;
  const scenario = JSON.parse(readFileSync(path.join(ROOT, "demo-scenario", "biometric-punches.json"), "utf8"));

  // ── October is the live month — reopen its summaries ───────────────────────
  const reopened = await prisma.monthlyAttendanceSummary.updateMany({
    where: { employee: { companyId }, year: 2026, month: 10, status: "FROZEN" },
    data: { status: "OPEN" },
  });
  console.log(`reopened October summaries: ${reopened.count}`);

  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null },
    select: { id: true, employeeCode: true },
  });
  const empId = new Map(employees.map((e) => [e.employeeCode, e.id]));
  const leaves = await prisma.leaveMaster.findMany({ where: { code: { in: ["CL", "SL", "EL", "LOP"] } } });
  const leaveByCode = new Map(leaves.map((l) => [l.code, l]));

  // ── approved leave through the real path on August absence days ────────────
  // (Sep + Oct 2026 already have POSTED payroll runs — those months are
  // locked. August is open: the live month for the demo's payroll pass.)
  const octAbsent = (scenario.meta.absentDays as { emp: string; date: string }[]).filter((d) => d.date.startsWith("2026-08"));
  const wantLeave = octAbsent.slice(0, 10);
  let leaveOk = 0,
    leaveSkip = 0;
  for (const [i, d] of wantLeave.entries()) {
    const employeeId = empId.get(d.emp);
    const master = leaveByCode.get(["CL", "SL", "EL"][i % 3]);
    if (!employeeId || !master) continue;
    const dup = await prisma.leaveApplication.findFirst({ where: { employeeId, fromDate: day(d.date), status: { notIn: ["cancelled", "rejected"] } } });
    if (dup) {
      leaveSkip++;
      continue;
    }
    const res = await createApprovedLeave({
      companyId,
      userId,
      employeeId,
      leaveMasterId: master.id,
      fromDate: day(d.date),
      toDate: day(d.date),
      isHalfDay: false,
      reason: "Demo leave — seeded",
      plan: { count: 1, calendarDays: 1, nonWorkingCounted: 0 },
      leaveMaster: { code: master.code, isPaid: master.isPaid, countSandwichedNonWorking: (master as any).countSandwichedNonWorking ?? false },
    });
    if (res.ok) {
      leaveOk++;
      console.log(`leave approved: ${d.emp} ${d.date} ${master.code}`);
    } else {
      console.log(`leave blocked: ${d.emp} ${d.date} -> ${res.error}`);
    }
  }
  console.log(`leave: ${leaveOk} approved via real path, ${leaveSkip} already present`);

  // ── worked holiday / weekly-off days -> OT-settled, approved ──────────────
  const workedOffDays = [...(scenario.meta.holidayWorked ?? []), ...(scenario.meta.sundayWorked ?? [])] as { emp: string; date: string }[];
  for (const d of workedOffDays) {
    const employeeId = empId.get(d.emp);
    if (!employeeId) continue;
    const isHoliday = (scenario.meta.holidayWorked ?? []).some((x: any) => x.emp === d.emp && x.date === d.date);
    await prisma.dailyAttendance.updateMany({
      where: { employeeId, date: day(d.date) },
      data: {
        status: "Present",
        isHolidayWorked: isHoliday,
        isWeeklyOffWorked: !isHoliday,
        otApprovalStatus: "approved",
        otSettlementType: "OT",
        otMinutesCalculated: 300,
        otMinutesApproved: 300,
      },
    });
  }
  console.log(`OT-settled off-day work: ${workedOffDays.length} rows flagged`);

  // ── OT <-> comp-off conversion requests via the real flow ─────────────────
  let convCreated = 0;
  for (const d of workedOffDays.slice(0, 3)) {
    const employeeId = empId.get(d.emp);
    if (!employeeId) continue;
    const existing = await prisma.otConversionRequest.findFirst({ where: { employeeId, workedDate: day(d.date) } });
    if (existing) continue;
    let v = await validateNewRequest(employeeId, day(d.date));
    if ("error" in v) {
      // flip settlement and retry — direction depends on OT eligibility
      await prisma.dailyAttendance.updateMany({ where: { employeeId, date: day(d.date) }, data: { otSettlementType: "COMP_OFF" } });
      v = await validateNewRequest(employeeId, day(d.date));
    }
    if ("error" in v) {
      console.log(`conversion not convertible: ${d.emp} ${d.date} -> ${v.error}`);
      continue;
    }
    const req = await prisma.otConversionRequest.create({
      data: { employeeId, workedDate: day(d.date), direction: v.direction, reason: "Convert worked-off day (demo)", createdByUserId: userId },
    });
    convCreated++;
    // decide: first approved, second rejected, third stays pending
    if (convCreated === 1) await approveConversion(req.id, userId ?? 0);
    if (convCreated === 2) await rejectConversion(req.id, userId ?? 0, "Comp-off balance exhausted — pay as OT");
    console.log(`ot conversion ${req.id}: ${d.emp} ${d.date} ${v.direction}`);
  }
  // one extra pending conversion on the remaining August off-day work
  const extra = (scenario.meta.sundayWorked ?? []).find((d: any) => d.date === "2026-08-23");
  if (extra) {
    const employeeId = empId.get(extra.emp);
    const existing = employeeId ? await prisma.otConversionRequest.findFirst({ where: { employeeId, workedDate: day(extra.date) } }) : null;
    if (employeeId && !existing) {
      const v = await validateNewRequest(employeeId, day(extra.date));
      if (!("error" in v)) {
        await prisma.otConversionRequest.create({
          data: { employeeId, workedDate: day(extra.date), direction: v.direction, reason: "Convert worked-off day (demo, pending)", createdByUserId: userId },
        });
        console.log(`ot conversion pending: ${extra.emp} ${extra.date} ${v.direction}`);
      }
    }
  }

  // ── punch-on-leave conflicts: flags + a pending application ───────────────
  for (const d of scenario.meta.leaveConflictDays as { emp: string; date: string }[]) {
    const employeeId = empId.get(d.emp);
    if (!employeeId) continue;
    await prisma.dailyAttendance.updateMany({
      where: { employeeId, date: day(d.date) },
      data: {
        leaveConflictInTime: new Date(`${d.date}T09:15:00.000Z`),
        leaveConflictOutTime: new Date(`${d.date}T18:10:00.000Z`),
        leaveConflictSource: "manual",
      },
    });
    const master = leaveByCode.get("CL")!;
    const dup = await prisma.leaveApplication.findFirst({ where: { employeeId, fromDate: day(d.date), status: { notIn: ["cancelled", "rejected"] } } });
    if (!dup) {
      await prisma.leaveApplication.create({
        data: {
          employeeId,
          leaveMasterId: master.id,
          companyId,
          fromDate: day(d.date),
          toDate: day(d.date),
          numberOfDays: 1,
          calendarDays: 1,
          nonWorkingDaysCounted: 0,
          isHalfDay: false,
          reason: "Leave filed — punched anyway (conflict demo)",
          status: "pending_hr",
          entryMode: "HR_ENTRY",
          createdByUserId: userId,
        },
      });
      console.log(`conflict day: ${d.emp} ${d.date} — pending_hr leave + conflict flags`);
    }
  }

  console.log("Phase 5 done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
