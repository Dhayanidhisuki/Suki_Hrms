/**
 * Fills the October 2026 daily-attendance gap for the DEMO company
 * (Sep 2026 is already complete; most employees' October rows stop at the 4th).
 * Then rebuilds the OPEN October MonthlyAttendanceSummary rows.
 *
 *   node scripts/seed-fill-attendance-oct-2026.mjs            # dry run (default)
 *   node scripts/seed-fill-attendance-oct-2026.mjs --write    # apply
 *
 * SAFETY: refuses to run unless connected to a database named "hrmsdemo".
 * Idempotent: never overwrites an existing (employee, date) row, and never
 * rewrites a summary that is not OPEN (FINALIZED / FROZEN / READY_FOR_PAYROLL).
 *
 * Conventions copied from scripts/seed-demo-attendance.mjs: punch times are
 * stored as UTC clock times (setUTCHours), workingMinutes = 480 - late - early,
 * weekly-off comes from DepartmentWeeklyOff (fallback Sunday).
 * Summary maths mirrors refreshMonthlySummary() in src/lib/biometricConversion.ts.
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

const WRITE = process.argv.includes("--write");
// Optional --month=N (default 10). Existing (employee, date) rows are never touched,
// so any month with partial data is safe to run; August also needs the 1st onward.
const YEAR = 2026;
const MONTH = Number((process.argv.find((a) => a.startsWith("--month=")) ?? "--month=10").split("=")[1]);
const FROM = new Date(Date.UTC(YEAR, MONTH - 1, MONTH === 10 ? 5 : 1));
// Through month end: finalising a month fills any row-less day as LOP,
// so the run needs the full month to avoid docking every employee.
const TO = new Date(Date.UTC(YEAR, MONTH, 0));
const PENDING_FROM_DAY = MONTH === 10 ? 24 : 99; // OT/LOM on/after this day stay pending; older ones are settled
const iso = (d) => d.toISOString().slice(0, 10);

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function at(date, hh, mm) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCMinutes(hh * 60 + mm);
  return d;
}

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") { console.error(`REFUSING: connected to "${db}", not "hrmsdemo".`); process.exit(1); }
console.log(`Database ${db} — mode: ${WRITE ? "WRITE" : "DRY RUN"}`);

const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const employees = await prisma.employee.findMany({
  where: { companyId: company.id, deletedAt: null, isActive: true },
  include: { jobInfos: { where: { effectiveTo: null }, include: { shiftMaster: true } } },
  orderBy: { id: "asc" },
});
const eligible = employees.filter((e) => e.jobInfos[0]?.shiftMaster && e.jobInfos[0].joinDate <= FROM);
console.log(`Employees in scope: ${eligible.length} (skipped ${employees.length - eligible.length} without shift / future join)`);

const woRows = await prisma.departmentWeeklyOff.findMany({ where: { companyId: company.id } });
const woByDept = new Map(woRows.map((r) => [r.departmentId, r.weekOffDay]));
const holidays = await prisma.holidayMaster.findMany({
  where: { companyId: company.id, date: { gte: FROM, lte: TO } },
});
const holidaySet = new Set(holidays.map((h) => iso(h.date)));
// Pending leave requests: the employee is not at work, but no leave row exists
// until approval — leave those dates unwritten rather than invent punches.
const pendingLeave = await prisma.leaveApplication.findMany({
  where: { status: { startsWith: "pending" }, fromDate: { lte: TO }, toDate: { gte: FROM } },
});
const skipDates = new Set();
for (const a of pendingLeave) for (let d = new Date(a.fromDate); d <= a.toDate; d = new Date(d.getTime() + 864e5)) skipDates.add(`${a.employeeId}|${iso(d)}`);

const existing = await prisma.dailyAttendance.findMany({
  where: { employeeId: { in: eligible.map((e) => e.id) }, date: { gte: FROM, lte: TO } },
  select: { employeeId: true, date: true },
});
const have = new Set(existing.map((r) => `${r.employeeId}|${iso(r.date)}`));

const settleStages = ["approved", "approved", "rejected"];
const pendStages = ["pending_manager", "pending_hr"];
const lomSettled = ["approved", "rejected"];
const rows = [];
for (const emp of eligible) {
  const job = emp.jobInfos[0], shift = job.shiftMaster;
  const [sh, sm] = shift.startTime.split(":").map(Number);
  const [eh, em] = shift.endTime.split(":").map(Number);
  const overnight = eh * 60 + em <= sh * 60 + sm;
  const woDay = woByDept.get(job.departmentId) ?? 0;
  const otOk = !!job.overtimeAllowed;
  for (let d = new Date(FROM); d <= TO; d = new Date(d.getTime() + 864e5)) {
    const key = `${emp.id}|${iso(d)}`;
    if (have.has(key) || skipDates.has(key)) continue;
    const day = d.getUTCDate();
    const rnd = mulberry32(emp.id * 7919 + day * 104729);
    const r = rnd();
    const base = { employeeId: emp.id, date: new Date(d), shiftMasterId: shift.id, source: "manual" };
    if (d.getUTCDay() === woDay) { rows.push({ ...base, status: "WeeklyOff" }); continue; }
    if (holidaySet.has(iso(d))) { rows.push({ ...base, status: "Holiday" }); continue; }
    const outDayOffset = overnight ? 1 : 0;
    const out = (mins) => new Date(at(d, eh, em).getTime() + outDayOffset * 864e5 + mins * 60000);
    const pending = day >= PENDING_FROM_DAY;
    if (r < 0.02) rows.push({ ...base, status: "Absent" });
    else if (r < 0.04) rows.push({ ...base, status: "HalfDay", inTime: at(d, sh, sm), outTime: new Date(at(d, sh, sm).getTime() + 270 * 60000), workingMinutes: 270 });
    else if (r < 0.12) {
      const late = 15 + Math.floor(rnd() * 30);
      const lom = pending ? "pending" : lomSettled[Math.floor(rnd() * 2)];
      rows.push({ ...base, status: "Present", inTime: at(d, sh, sm + late), outTime: out(0), workingMinutes: 480 - late, lateMinutes: late, lomApprovalStatus: lom, lomApprovedMinutes: lom === "approved" ? late : null });
    } else if (r < 0.16) {
      const early = 15 + Math.floor(rnd() * 30);
      const lom = pending ? "pending" : lomSettled[Math.floor(rnd() * 2)];
      rows.push({ ...base, status: "Present", inTime: at(d, sh, sm), outTime: out(-early), workingMinutes: 480 - early, earlyOutMinutes: early, lomApprovalStatus: lom, lomApprovedMinutes: lom === "approved" ? early : null });
    } else if (r < 0.20 && otOk) {
      const ot = 60 + Math.floor(rnd() * 90);
      const stage = pending ? pendStages[Math.floor(rnd() * 2)] : settleStages[Math.floor(rnd() * 3)];
      rows.push({ ...base, status: "Present", inTime: at(d, sh, sm), outTime: out(ot), workingMinutes: 480, otMinutesCalculated: ot, otApprovalStatus: stage, otMinutesApproved: stage === "approved" ? ot : null, otSettlementType: stage === "approved" ? "OT" : null });
    } else {
      // On time: arrive 0-8 min early/late-within-grace, leave on shift end.
      const jitter = Math.floor(rnd() * 9);
      rows.push({ ...base, status: "Present", inTime: at(d, sh, sm + jitter), outTime: out(0), workingMinutes: 480 });
    }
  }
}

const tally = {};
for (const r of rows) tally[r.status] = (tally[r.status] || 0) + 1;
console.log(`Rows to create: ${rows.length}`, JSON.stringify(tally));
console.log(`  with OT: ${rows.filter((r) => r.otMinutesCalculated).length}, with LOM: ${rows.filter((r) => r.lomApprovalStatus).length}`);

if (!WRITE) {
  console.log("Dry run only — re-run with --write to apply.");
  await prisma.$disconnect();
  process.exit(0);
}

const CHUNK = 200;
for (let i = 0; i < rows.length; i += CHUNK) await prisma.dailyAttendance.createMany({ data: rows.slice(i, i + CHUNK) });
console.log(`Created ${rows.length} DailyAttendance rows.`);

// ── Rebuild OPEN October summaries (mirrors refreshMonthlySummary) ──
const monthStart = new Date(Date.UTC(YEAR, MONTH - 1, 1));
const monthEnd = new Date(Date.UTC(YEAR, MONTH, 1));
const calDays = new Date(Date.UTC(YEAR, MONTH, 0)).getUTCDate();
const policy = await prisma.permissionPolicy.findFirst({ where: { companyId: company.id } });
const freeHours = Number(policy?.freeHoursPerMonth ?? 0);
let written = 0, skipped = 0;
for (const emp of eligible) {
  const existingSum = await prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_year_month: { employeeId: emp.id, year: YEAR, month: MONTH } } });
  if (existingSum && existingSum.status !== "OPEN") { skipped++; continue; }
  const days = await prisma.dailyAttendance.findMany({ where: { employeeId: emp.id, date: { gte: monthStart, lt: monthEnd } } });
  const perm = await prisma.permissionRequest.findMany({ where: { employeeId: emp.id, date: { gte: monthStart, lt: monthEnd }, status: "approved", exceedsAllowance: true } });
  const permHours = perm.reduce((s, p) => s + Number(p.hours), 0);
  const excess = Math.max(0, permHours - freeHours);
  let present = 0, absent = 0, leave = 0, lop = 0, half = 0, ot = 0, late = 0, early = 0, holWorked = 0;
  for (const d of days) {
    if (d.status === "Present" || d.status === "OnDuty") present += 1;
    else if (d.status === "HalfDay") { present += 0.5; half += 1; }
    else if (d.status === "Absent" || d.status === "MissingPunch") absent += 1;
    else if (d.status === "Leave") leave += 1;
    else if (d.status === "LOP") lop += 1;
    if (d.isHolidayWorked) holWorked += 1;
    if (["Present", "HalfDay", "OnDuty"].includes(d.status) && d.otApprovalStatus === "approved" && d.otSettlementType === "OT") ot += d.otMinutesApproved ?? 0;
    late += d.lateMinutes; early += d.earlyOutMinutes;
  }
  const totalAbsent = absent + half * 0.5, totalLop = lop + excess / 8;
  const counts = {
    totalWorkingDays: calDays, payableDays: Math.max(0, calDays - totalAbsent - totalLop), presentDays: present,
    absentDays: totalAbsent, leaveDays: leave, lopDays: totalLop, otMinutesTotal: ot, lateMinutesTotal: late,
    earlyOutMinutesTotal: early, holidayWorkedDays: holWorked, permissionHours: permHours, permissionExcessHours: excess,
  };
  await prisma.monthlyAttendanceSummary.upsert({
    where: { employeeId_year_month: { employeeId: emp.id, year: YEAR, month: MONTH } },
    update: counts, create: { employeeId: emp.id, year: YEAR, month: MONTH, ...counts },
  });
  written++;
}
console.log(`Monthly summaries upserted: ${written}, skipped (not OPEN): ${skipped}.`);
await prisma.$disconnect();
