/**
 * TEST DATA (2026-10-08): one weekly-off work day for Roshini V (EMP070) in
 * July 2026, approved and settled as COMP_OFF with 1 comp-off day credited, so
 * the OT <-> comp-off conversion screens have something to convert. She is not
 * OT-eligible, so the available conversion is comp-off -> OT.
 * Row is tagged in `remarks` ("TEST DATA ...") and the credit in the comp-off
 * transaction reason, so it can be found and removed.
 *
 *   node scripts/seed-test-compoff-day-roshini-jul.mjs --dry-run
 *   node scripts/seed-test-compoff-day-roshini-jul.mjs
 */
import { readFileSync } from "node:fs";
for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const DRY = process.argv.includes("--dry-run");
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
try {
  const emp = await prisma.employee.findFirst({
    where: { employeeCode: "EMP070", firstName: "Roshini", deletedAt: null },
    select: { id: true, companyId: true, jobInfos: { where: { effectiveTo: null }, take: 1, select: { departmentId: true, overtimeAllowed: true } } },
  });
  if (!emp) throw new Error("EMP070 not found");
  if (emp.jobInfos[0]?.overtimeAllowed) throw new Error("EMP070 is OT-eligible — this script seeds the non-eligible (comp-off) case");

  const dep = emp.jobInfos[0]?.departmentId;
  const cfg = dep ? await prisma.departmentWeeklyOff.findMany({ where: { companyId: emp.companyId, departmentId: dep }, select: { weekOffDay: true } }) : [];
  const offDays = cfg.length ? cfg.map((c) => c.weekOffDay) : [0];

  let date = null;
  for (let d = 5; d <= 31; d++) { const dt = new Date(Date.UTC(2026, 6, d)); if (offDays.includes(dt.getUTCDay())) { date = dt; break; } }
  if (!date) throw new Error("no weekly-off date found in July");

  const existing = await prisma.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId: emp.id, date } } });
  if (existing) throw new Error(`a row already exists for ${date.toISOString().slice(0, 10)} — not overwriting`);
  const compOff = await prisma.leaveMaster.findUnique({ where: { code: "COMPOFF" } });
  if (!compOff) throw new Error("COMPOFF leave type is not configured");

  console.log(`Plan: ${date.toISOString().slice(0, 10)} (weekly-off weekdays ${offDays}) — worked 09:30–18:30, 8h OT approved as COMP_OFF, +1 comp-off day`);
  if (DRY) process.exit(0);

  const at = (h, m) => new Date(Date.UTC(2026, 6, date.getUTCDate(), h, m));
  const year = date.getUTCFullYear();
  await prisma.$transaction(async (tx) => {
    await tx.dailyAttendance.create({
      data: {
        employeeId: emp.id, date, status: "Present", inTime: at(9, 30), outTime: at(18, 30), workingMinutes: 540,
        otMinutesCalculated: 480, otMinutesApproved: null, otApprovalStatus: "approved", otSettlementType: "COMP_OFF",
        isWeeklyOffWorked: true, source: "manual", remarks: "TEST DATA: weekly-off work for OT/comp-off conversion",
      },
    });
    const bal = await tx.compOffBalance.upsert({
      where: { employeeId: emp.id },
      create: { employeeId: emp.id, balance: 1, earned: 1 },
      update: { balance: { increment: 1 }, earned: { increment: 1 } },
    });
    await tx.compOffTransaction.create({
      data: { employeeId: emp.id, date, type: "CREDIT", days: 1, balanceAfter: bal.balance, reason: "TEST DATA: OT approved as comp-off", sourceType: "OT_APPROVAL" },
    });
    const lb = await tx.leaveBalance.findUnique({ where: { employeeId_leaveMasterId_year: { employeeId: emp.id, leaveMasterId: compOff.id, year } } });
    const accrued = (lb ? Number(lb.accrued) : 0) + 1;
    const closing = (lb ? Number(lb.openingBalance) : 0) + accrued - (lb ? Number(lb.availed) : 0) + (lb ? Number(lb.adjusted) : 0);
    await tx.leaveBalance.upsert({
      where: { employeeId_leaveMasterId_year: { employeeId: emp.id, leaveMasterId: compOff.id, year } },
      update: { accrued, closingBalance: closing },
      create: { employeeId: emp.id, leaveMasterId: compOff.id, year, openingBalance: 0, accrued, availed: 0, adjusted: 0, closingBalance: closing },
    });
  });
  console.log("Created.");
} finally {
  await prisma.$disconnect();
}
