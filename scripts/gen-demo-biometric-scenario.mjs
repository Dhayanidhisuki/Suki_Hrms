/**
 * Phase 3 — generates the demo biometric punch scenario.
 *
 * 1. Assigns device enrolment IDs (Employee.oldEmployeeCode "101".."120") to
 *    the 20 featured employees DEMO001..DEMO020 — the field
 *    buildEmployeeLookup() matches device userids on.
 * 2. Plans every punch from 2026-08-01 through today: 2 closed months
 *    (Aug + Sep) plus October month-to-date, covering every scenario the
 *    Time Office needs — on-time, grace-late, LOM-late, early-out, single
 *    mispunch, overtime, holiday/weekly-off worked, absences (leave-covered
 *    days are listed in meta.absentDays so Phase 5 files the applications),
 *    and two unenrolled device IDs for the unmatched-user report.
 * 3. Writes scripts/demo-scenario/biometric-punches.json, which
 *    mock-biometric-server.mjs serves in the device API's exact shape.
 *
 * Deterministic: same DB state -> same JSON. Re-running never duplicates
 * codes or events. Idempotent.
 *   node scripts/gen-demo-biometric-scenario.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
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
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

const FEATURED = Array.from({ length: 20 }, (_, i) => `DEMO${String(i + 1).padStart(3, "0")}`);
const RANGE_START = new Date(Date.UTC(2026, 7, 1)); // 2026-08-01
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const fmtDT = (d, hh, mm) => `${fmt(d)} ${pad(hh)}:${pad(mm)}:00`;

// deterministic 0..1 pseudo-random per employee+date
const rnd = (empId, dateISO, salt = 0) => {
  let h = 2166136261;
  for (const c of `${empId}|${dateISO}|${salt}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
};

const SCENARIOS = [
  { w: 0.7, kind: "normal" }, // in ~start, out ~end
  { w: 0.06, kind: "late_lom" }, // beyond grace -> LOM
  { w: 0.04, kind: "late_grace" }, // within grace
  { w: 0.04, kind: "early_out" },
  { w: 0.04, kind: "mispunch_in" }, // only an in-punch
  { w: 0.02, kind: "mispunch_out" }, // only an out-punch
  { w: 0.06, kind: "overtime" }, // +1.5..3h out
  { w: 0.04, kind: "absent" }, // no punches (leave/LOP territory)
];

function pick(empId, dateISO) {
  const r = rnd(empId, dateISO, 7);
  let acc = 0;
  for (const s of SCENARIOS) {
    acc += s.w;
    if (r < acc) return s.kind;
  }
  return "normal";
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  const companyId = company.id;

  // 1. device IDs on the featured 20
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, employeeCode: { in: FEATURED } },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      oldEmployeeCode: true,
      status: true,
      jobInfos: { orderBy: { effectiveFrom: "desc" }, take: 1, select: { joinDate: true, shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } } } },
    },
    orderBy: { employeeCode: "asc" },
  });
  for (const [i, e] of employees.entries()) {
    if (e.oldEmployeeCode?.trim()) continue;
    const code = String(101 + i);
    await prisma.employee.update({ where: { id: e.id }, data: { oldEmployeeCode: code } });
    e.oldEmployeeCode = code;
    console.log(`device id ${code} -> ${e.employeeCode}`);
  }

  const holidays = new Set(
    (await prisma.holidayMaster.findMany({ select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)),
  );
  const today = new Date();
  const rangeEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  const events = [];
  const meta = { absentDays: [], leaveConflictDays: [], holidayWorked: [], sundayWorked: [], otDays: [], mispunchDays: [], lomDays: [] };
  const users = [];

  // holiday-worked + leave-conflict pins: employeeCode -> [dates]
  const HOLIDAY_WORKED = { DEMO006: ["2026-08-15"], DEMO008: ["2026-08-15", "2026-10-02"], DEMO011: ["2026-10-02"] };
  const LEAVE_PUNCH_CONFLICT = { DEMO004: ["2026-09-07"], DEMO015: ["2026-09-14"] }; // Phase 5 files leave on these days
  const SUNDAY_WORKED = { DEMO011: ["2026-09-13"], DEMO016: ["2026-08-23"] };

  for (const [i, e] of employees.entries()) {
    const userid = e.oldEmployeeCode;
    const username = `${e.firstName} ${e.lastName}`.toUpperCase();
    users.push({ userid, username, employeeCode: e.employeeCode, inRollup: i % 4 !== 3 }); // ~75% in daily rollup, rest events-only
    const shiftStart = e.jobInfos[0]?.shiftMaster?.startTime ?? "09:00";
    const shiftEnd = e.jobInfos[0]?.shiftMaster?.endTime ?? "18:00";
    const [sh, sm] = shiftStart.split(":").map(Number);
    const [eh, em] = shiftEnd.split(":").map(Number);
    const joinDate = e.jobInfos[0]?.joinDate ? new Date(e.jobInfos[0].joinDate) : null;
    // separated employee (DEMO014) stops punching after 2026-10-31? keep punching until range end minus a few days
    const lastPunch = e.employeeCode === "DEMO014" ? new Date(Date.UTC(2026, 9, 24)) : rangeEnd;

    for (let d = new Date(RANGE_START); d <= rangeEnd; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      const day = new Date(d);
      if (joinDate && day < joinDate) continue;
      if (day > lastPunch) continue;
      const isSunday = day.getUTCDay() === 0;
      const isHoliday = holidays.has(iso);

      // pinned scenarios first
      const holidayWork = (HOLIDAY_WORKED[e.employeeCode] ?? []).includes(iso);
      const leavePunch = (LEAVE_PUNCH_CONFLICT[e.employeeCode] ?? []).includes(iso);
      const sundayWork = (SUNDAY_WORKED[e.employeeCode] ?? []).includes(iso);
      if (holidayWork || sundayWork) {
        events.push({ userid, username, eventdatetime: fmtDT(day, 9, 45 + Math.floor(rnd(e.id, iso, 1) * 30)) });
        events.push({ userid, username, eventdatetime: fmtDT(day, 14, Math.floor(rnd(e.id, iso, 2) * 30)) });
        (holidayWork ? meta.holidayWorked : meta.sundayWorked).push({ emp: e.employeeCode, date: iso });
        continue;
      }
      if (isSunday || isHoliday) continue; // weekly off / holiday — no punches normally

      const kind = leavePunch ? "conflict" : pick(e.id, iso);
      const j = (salt, span) => Math.floor(rnd(e.id, iso, salt) * span);
      const push = (h, m) => events.push({ userid, username, eventdatetime: fmtDT(day, h, m) });
      switch (kind) {
        case "normal":
          push(sh, sm - 10 + j(1, 15));
          push(eh, em + j(2, 40));
          break;
        case "late_grace":
          push(sh, sm + 3 + j(1, 6));
          push(eh, em + j(2, 30));
          break;
        case "late_lom":
          push(sh + 1, sm - 30 + j(1, 50));
          push(eh, em + j(2, 30));
          meta.lomDays.push({ emp: e.employeeCode, date: iso });
          break;
        case "early_out":
          push(sh, sm - 10 + j(1, 15));
          push(eh - 2, em - 30 + j(3, 40));
          break;
        case "mispunch_in":
          push(sh, sm - 10 + j(1, 15));
          meta.mispunchDays.push({ emp: e.employeeCode, date: iso, missing: "out" });
          break;
        case "mispunch_out":
          push(eh, em + j(2, 20));
          meta.mispunchDays.push({ emp: e.employeeCode, date: iso, missing: "in" });
          break;
        case "overtime":
          push(sh, sm - 10 + j(1, 15));
          push(eh + 2, em - 30 + j(3, 60));
          meta.otDays.push({ emp: e.employeeCode, date: iso });
          break;
        case "conflict": // punched anyway although on approved leave -> HR queue
          push(sh, sm - 5 + j(1, 20));
          push(eh, em + j(2, 20));
          meta.leaveConflictDays.push({ emp: e.employeeCode, date: iso });
          break;
        case "absent":
          meta.absentDays.push({ emp: e.employeeCode, date: iso });
          break;
      }
    }
  }

  // two unenrolled device users punching every weekday -> unmatched report
  for (const uid of ["E901", "E902"]) {
    users.push({ userid: uid, username: `DEVICE USER ${uid}`, employeeCode: null, inRollup: true });
    for (let d = new Date(RANGE_START); d <= rangeEnd; d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.getUTCDay() === 0) continue;
      events.push({ userid: uid, username: `DEVICE USER ${uid}`, eventdatetime: fmtDT(d, 8, 55) });
      events.push({ userid: uid, username: `DEVICE USER ${uid}`, eventdatetime: fmtDT(d, 18, 5) });
    }
  }

  const dir = path.join(ROOT, "scripts", "demo-scenario");
  mkdirSync(dir, { recursive: true });
  const out = { generatedAt: new Date().toISOString(), rangeStart: "01/08/2026", rangeEnd: fmt(rangeEnd), users, events, meta };
  writeFileSync(path.join(dir, "biometric-punches.json"), JSON.stringify(out, null, 1));
  console.log(`scenario: ${users.length} device users, ${events.length} punch events`);
  console.log(`meta: absent ${meta.absentDays.length}, lom ${meta.lomDays.length}, ot ${meta.otDays.length}, mispunch ${meta.mispunchDays.length}, conflicts ${meta.leaveConflictDays.length}, holidayWorked ${meta.holidayWorked.length}, sundayWorked ${meta.sundayWorked.length}`);
  console.log(`wrote ${path.join(dir, "biometric-punches.json")}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
