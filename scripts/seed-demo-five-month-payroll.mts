/**
 * Demo: five months (Jun–Oct 2026) of varied attendance + Time Office +
 * payroll on hrmsdemo, through the app's own routes and library functions.
 *
 *   npx tsx scripts/seed-demo-five-month-payroll.mts --prepare     # once: reset Jun–Oct, mute mails, add NIGHT_ALLOWANCE
 *   npx tsx scripts/seed-demo-five-month-payroll.mts --month 6     # one month end to end (6..10, in order)
 *   npx tsx scripts/seed-demo-five-month-payroll.mts --finish      # restore notification events
 *
 * Per month, in this order (each step is the code path the screen uses):
 *   1. Night-shift overrides       ShiftAssignmentOverride rows (Shift Override master)
 *   2. Leave                       POST /api/workforce/leave/applications  (autoApprove = HR entry; else pending)
 *   3. Punches                     BiometricAttendanceImport + convertImportToDailyAttendance (the sync's converter)
 *   4. Mispunch corrections        filed at the HR stage, POST /api/workforce/mispunch/[id]/approve|reject
 *   5. Permissions                 filed at the HR stage, POST /api/workforce/permission/[id]/approve|reject
 *   6. OT decisions                POST /api/workforce/attendance/ot/[id]/approve|reject
 *   7. LOM decisions               POST /api/workforce/attendance/lom/[id]/approve|reject
 *   8. Finalize / verify / freeze  POST /api/workforce/attendance/monthly/finalize|verify|freeze
 *   9. Payroll                     POST /api/payroll/runs/[id]/calculate, DELETE lines of people not employed
 *                                  that month, POST lines/bulk-status (Mark Processed), POST approve, lock (DB effects only — see LOCK below), POST post
 *
 * Simulated (no app path exists on hrmsdemo — no employee or manager has a login):
 *   - The Reporting-Manager stage of OT / LOM / mispunch / permission: the request is moved to
 *     the HR stage (as if the manager forwarded it), then HR decides through the real route.
 *   - Permission / mispunch requests are ESS-only (need the employee's own login), so they are
 *     created at the HR stage with the same fields the ESS route writes.
 *   - LOCK: the lock route's DB effects (run LOCKED, month summaries FROZEN, lapsed-leave pay
 *     marked paid) — without archiving payslip PDFs (they would exist only on this Mac's uploads/)
 *     and without payslip mails.
 *   - Salary revisions: the engine prices with the *current* revision, so for each month the
 *     revision in force that month is swapped in for the calculation and put back after
 *     (same technique as seed-demo-statutory-eligible.mjs).
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.join(ROOT, "..");
for (const envFile of [".env"]) {
  const p = path.join(REPO, envFile);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
// Never let this process start a scheduler, sync or mail dispatcher.
process.env.BIOMETRIC_SYNC_ENABLED = "false";
process.env.ESSL_SYNC_ENABLED = "false";
process.env.NOTIFICATION_DISPATCH_ENABLED = "false";

const { NextRequest } = await import("next/server");
const { prisma } = await import("../src/lib/prisma");
const { convertImportToDailyAttendance, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } = await import("../src/lib/biometricConversion");
const { buildHolidayLookup } = await import("../src/lib/weeklyOff");
const { markLapsedLeavePayPaid } = await import("../src/lib/lapsedLeavePay");

const YEAR = 2026;
const NOTIF_FILE = path.join(REPO, "backups", "five-month-seed-muted-notification-events.json");
const REPORT_DIR = path.join(REPO, "backups");

// ─────────────────────────────────────────────────────────────────────────────
// Scenario tables. Day numbers are days of that month. Every LATE/EARLY/OT/
// HALF/INONLY/LOP/LEAVE day must be a working day; WORK days must be a Sunday
// or holiday (the script refuses otherwise).
// ─────────────────────────────────────────────────────────────────────────────
type Decision = "approve" | "reject" | "pending" | "hold_hr" | { edit: number };
type Ev =
  | { k: "LOP"; e: string; d: number[] }
  | { k: "LEAVE"; e: string; type: "CL" | "SL" | "EL" | "LOP" | "COMPOFF"; from: number; to?: number; half?: boolean; status?: "approved" | "pending" }
  | { k: "HALF"; e: string; d: number[] }
  | { k: "INONLY"; e: string; d: number; mp: "approve" | "reject" | "pending" }
  | { k: "OUTONLY"; e: string; d: number; mp: "approve" | "reject" | "pending" }
  | { k: "LATE"; e: string; d: number[]; min: number | number[]; lom?: Decision | Decision[] }
  | { k: "EARLY"; e: string; d: number[]; min: number | number[]; lom?: Decision | Decision[] }
  | { k: "PERM"; e: string; d: number; from: string; to: string; st: "approve" | "reject" | "pending" }
  | { k: "OT"; e: string; d: number[]; min: number | number[]; ot?: Decision | Decision[] }
  | { k: "WORK"; e: string; d: number; extra?: number; ot?: Decision }
  | { k: "NIGHT"; e: string; from: number; to: number }
  | { k: "CONFLICT"; e: string; d: number };

const NIGHT_TEAM_OCT = ["DEMO041", "DEMO051", "DEMO052", "DEMO053", "DEMO054", "DEMO055", "DEMO056", "DEMO057", "DEMO058", "DEMO059"];

const SCENARIOS: Record<number, { theme: string; ev: Ev[] }> = {
  6: {
    theme: "Baseline month — a few LOP days, first leave, late arrivals, OT for the shift crews",
    ev: [
      { k: "LOP", e: "DEMO004", d: [15, 16] },
      { k: "LOP", e: "DEMO019", d: [22] },
      { k: "LEAVE", e: "DEMO002", type: "CL", from: 3 },
      { k: "LEAVE", e: "DEMO007", type: "SL", from: 9, to: 10 },
      { k: "LEAVE", e: "DEMO011", type: "EL", from: 17, to: 19 },
      { k: "LEAVE", e: "DEMO020", type: "CL", from: 12, half: true },
      { k: "LEAVE", e: "DEMO013", type: "CL", from: 25, status: "pending" },
      { k: "LEAVE", e: "DEMO023", type: "LOP", from: 26 },
      { k: "HALF", e: "DEMO015", d: [11] },
      { k: "INONLY", e: "DEMO006", d: 8, mp: "approve" },
      { k: "INONLY", e: "DEMO016", d: 23, mp: "pending" },
      { k: "LATE", e: "DEMO003", d: [2, 4, 18], min: [35, 50, 65] },
      { k: "PERM", e: "DEMO003", d: 18, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO008", d: [5], min: 28, lom: "reject" },
      { k: "LATE", e: "DEMO021", d: [24], min: 45, lom: "pending" },
      { k: "EARLY", e: "DEMO010", d: [19], min: 75 },
      { k: "EARLY", e: "DEMO017", d: [10], min: 60 },
      { k: "PERM", e: "DEMO017", d: 10, from: "17:00", to: "18:00", st: "approve" },
      { k: "OT", e: "DEMO025", d: [3, 4, 10], min: [120, 90, 150] },
      { k: "OT", e: "DEMO026", d: [11], min: 90 },
      { k: "OT", e: "DEMO026", d: [16], min: 120, ot: "reject" },
      { k: "OT", e: "DEMO028", d: [24], min: 120, ot: "pending" },
      { k: "WORK", e: "DEMO025", d: 14, extra: 120 },
      { k: "WORK", e: "DEMO009", d: 21 },
      { k: "LATE", e: "DEMO027", d: [9], min: 30 },
      { k: "OT", e: "DEMO027", d: [20], min: 120 },
    ],
  },
  7: {
    theme: "Leave-heavy month — 5-day EL, comp-off availed, habitual late arrivals, rejected permission",
    ev: [
      { k: "LOP", e: "DEMO012", d: [6, 7, 8] },
      { k: "LOP", e: "DEMO022", d: [20] },
      { k: "LOP", e: "DEMO027", d: [28] },
      { k: "LEAVE", e: "DEMO005", type: "EL", from: 13, to: 17 },
      { k: "LEAVE", e: "DEMO015", type: "SL", from: 2 },
      { k: "LEAVE", e: "DEMO018", type: "CL", from: 10 },
      { k: "LEAVE", e: "DEMO024", type: "CL", from: 22, half: true },
      { k: "LEAVE", e: "DEMO009", type: "COMPOFF", from: 24 },
      { k: "LEAVE", e: "DEMO006", type: "SL", from: 28, status: "pending" },
      { k: "LEAVE", e: "DEMO016", type: "EL", from: 30, to: 31, status: "pending" },
      { k: "LEAVE", e: "DEMO019", type: "LOP", from: 9 },
      { k: "HALF", e: "DEMO011", d: [15] },
      { k: "HALF", e: "DEMO020", d: [21] },
      { k: "OUTONLY", e: "DEMO002", d: 14, mp: "approve" },
      { k: "INONLY", e: "DEMO010", d: 23, mp: "reject" },
      { k: "INONLY", e: "DEMO015", d: 29, mp: "pending" },
      { k: "LATE", e: "DEMO004", d: [1, 3, 7, 9, 14], min: [25, 40, 55, 30, 50], lom: ["approve", "approve", "approve", "reject", "approve"] },
      { k: "PERM", e: "DEMO004", d: 14, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO013", d: [16], min: 90, lom: { edit: 60 } },
      { k: "PERM", e: "DEMO013", d: 22, from: "16:00", to: "17:00", st: "pending" },
      { k: "LATE", e: "DEMO021", d: [17], min: 70 },
      { k: "PERM", e: "DEMO021", d: 17, from: "09:00", to: "10:00", st: "reject" },
      { k: "LATE", e: "DEMO023", d: [27], min: 40, lom: "pending" },
      { k: "EARLY", e: "DEMO007", d: [23], min: 90 },
      { k: "EARLY", e: "DEMO017", d: [24], min: 45, lom: "reject" },
      { k: "EARLY", e: "DEMO008", d: [8], min: 120 },
      { k: "PERM", e: "DEMO008", d: 8, from: "16:00", to: "18:00", st: "approve" },
      { k: "OT", e: "DEMO025", d: [7, 8, 9, 21], min: [90, 120, 60, 180] },
      { k: "OT", e: "DEMO026", d: [14, 15], min: [120, 90], ot: ["approve", "reject"] },
      { k: "OT", e: "DEMO028", d: [16, 17], min: [90, 90] },
      { k: "OT", e: "DEMO027", d: [10], min: 150, ot: "hold_hr" },
      { k: "WORK", e: "DEMO026", d: 12, extra: 90 },
      { k: "WORK", e: "DEMO003", d: 19 },
      { k: "WORK", e: "DEMO018", d: 26, ot: "pending" },
      { k: "EARLY", e: "DEMO027", d: [15], min: 90 },
    ],
  },
  8: {
    theme: "Independence Day worked, night-shift cover by day staff, comp-off availed",
    ev: [
      { k: "WORK", e: "DEMO025", d: 15, extra: 120 },
      { k: "WORK", e: "DEMO011", d: 15 },
      { k: "LOP", e: "DEMO008", d: [24, 25] },
      { k: "LOP", e: "DEMO017", d: [31] },
      { k: "LEAVE", e: "DEMO003", type: "COMPOFF", from: 7 },
      { k: "LEAVE", e: "DEMO010", type: "EL", from: 10, to: 12 },
      { k: "LEAVE", e: "DEMO021", type: "SL", from: 18, to: 19 },
      { k: "LEAVE", e: "DEMO001", type: "CL", from: 28 },
      { k: "LEAVE", e: "DEMO012", type: "CL", from: 13, half: true },
      { k: "LEAVE", e: "DEMO022", type: "CL", from: 26, status: "pending" },
      { k: "LEAVE", e: "DEMO015", type: "LOP", from: 20, to: 21 },
      { k: "HALF", e: "DEMO006", d: [4] },
      { k: "HALF", e: "DEMO019", d: [27] },
      { k: "INONLY", e: "DEMO004", d: 5, mp: "approve" },
      { k: "INONLY", e: "DEMO013", d: 19, mp: "approve" },
      { k: "INONLY", e: "DEMO023", d: 21, mp: "pending" },
      { k: "LATE", e: "DEMO002", d: [3, 6], min: [30, 45] },
      { k: "PERM", e: "DEMO002", d: 6, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO016", d: [11], min: 75 },
      { k: "LATE", e: "DEMO020", d: [17, 18, 19], min: [35, 40, 95], lom: ["approve", "approve", "reject"] },
      { k: "PERM", e: "DEMO020", d: 19, from: "09:00", to: "10:30", st: "approve" },
      { k: "LATE", e: "DEMO024", d: [25], min: 50, lom: "pending" },
      { k: "EARLY", e: "DEMO009", d: [14], min: 120 },
      { k: "EARLY", e: "DEMO016", d: [27], min: 40, lom: "pending" },
      { k: "EARLY", e: "DEMO005", d: [12], min: 120 },
      { k: "PERM", e: "DEMO005", d: 12, from: "16:00", to: "18:00", st: "approve" },
      { k: "PERM", e: "DEMO016", d: 20, from: "16:30", to: "17:30", st: "pending" },
      { k: "OT", e: "DEMO025", d: [4, 5, 6], min: [90, 120, 90] },
      { k: "OT", e: "DEMO026", d: [18, 19], min: [60, 120] },
      { k: "OT", e: "DEMO027", d: [12], min: 90 },
      { k: "OT", e: "DEMO028", d: [20], min: 120, ot: "reject" },
      { k: "OT", e: "DEMO027", d: [25, 26], min: [120, 90] },
      { k: "WORK", e: "DEMO028", d: 9, extra: 60 },
      { k: "NIGHT", e: "DEMO025", from: 24, to: 28 },
      { k: "NIGHT", e: "DEMO018", from: 17, to: 19 },
    ],
  },
  9: {
    theme: "Heavy OT month, sick leave block, edited LOM, a rotational worker on nights",
    ev: [
      { k: "LOP", e: "DEMO011", d: [8] },
      { k: "LOP", e: "DEMO024", d: [21, 22, 23] },
      { k: "LEAVE", e: "DEMO006", type: "SL", from: 1, to: 4 },
      { k: "LEAVE", e: "DEMO013", type: "EL", from: 14, to: 18 },
      { k: "LEAVE", e: "DEMO019", type: "CL", from: 10 },
      { k: "LEAVE", e: "DEMO002", type: "CL", from: 24, half: true },
      { k: "LEAVE", e: "DEMO011", type: "COMPOFF", from: 25 },
      { k: "LEAVE", e: "DEMO004", type: "CL", from: 29, status: "pending" },
      { k: "LEAVE", e: "DEMO020", type: "SL", from: 30, status: "pending" },
      { k: "LEAVE", e: "DEMO007", type: "LOP", from: 28 },
      { k: "HALF", e: "DEMO016", d: [9] },
      { k: "HALF", e: "DEMO022", d: [15] },
      { k: "INONLY", e: "DEMO008", d: 3, mp: "approve" },
      { k: "OUTONLY", e: "DEMO017", d: 16, mp: "approve" },
      { k: "INONLY", e: "DEMO012", d: 24, mp: "reject" },
      { k: "LATE", e: "DEMO010", d: [2, 7, 9, 11], min: [30, 45, 35, 70] },
      { k: "PERM", e: "DEMO010", d: 11, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO015", d: [22], min: 130, lom: { edit: 90 } },
      { k: "LATE", e: "DEMO018", d: [17], min: 60, lom: "reject" },
      { k: "PERM", e: "DEMO018", d: 17, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO023", d: [29], min: 55, lom: "pending" },
      { k: "EARLY", e: "DEMO021", d: [10], min: 105 },
      { k: "PERM", e: "DEMO021", d: 10, from: "16:15", to: "17:15", st: "approve" },
      { k: "EARLY", e: "DEMO017", d: [25], min: 30 },
      { k: "PERM", e: "DEMO009", d: 23, from: "16:00", to: "18:00", st: "pending" },
      { k: "OT", e: "DEMO025", d: [7, 8, 9, 10, 11], min: [120, 120, 90, 60, 150] },
      { k: "OT", e: "DEMO026", d: [14, 15, 16], min: [90, 90, 120] },
      { k: "OT", e: "DEMO027", d: [21, 22], min: [120, 60] },
      { k: "OT", e: "DEMO028", d: [1, 2, 3], min: [90, 120, 60], ot: ["approve", "approve", "hold_hr"] },
      { k: "OT", e: "DEMO027", d: [17, 18, 24], min: [90, 120, 90], ot: ["approve", "approve", "reject"] },
      { k: "WORK", e: "DEMO026", d: 13, extra: 120 },
      { k: "WORK", e: "DEMO019", d: 27 },
      { k: "NIGHT", e: "DEMO028", from: 14, to: 18 },
    ],
  },
  10: {
    theme: "20 new joiners (10 on the night team), two holidays worked, a leave conflict",
    ev: [
      { k: "WORK", e: "DEMO040", d: 20, extra: 120 },
      { k: "WORK", e: "DEMO046", d: 2 },
      { k: "WORK", e: "DEMO052", d: 20, extra: 60 },
      { k: "LOP", e: "DEMO018", d: [5, 6] },
      { k: "LOP", e: "DEMO047", d: [13, 14] },
      { k: "LOP", e: "DEMO056", d: [27] },
      { k: "LEAVE", e: "DEMO003", type: "EL", from: 21, to: 23 },
      { k: "LEAVE", e: "DEMO009", type: "CL", from: 19 },
      { k: "LEAVE", e: "DEMO012", type: "SL", from: 7 },
      { k: "CONFLICT", e: "DEMO012", d: 7 },
      { k: "LEAVE", e: "DEMO022", type: "CL", from: 15, half: true },
      { k: "LEAVE", e: "DEMO019", type: "COMPOFF", from: 9 },
      { k: "LEAVE", e: "DEMO045", type: "SL", from: 26 },
      { k: "LEAVE", e: "DEMO024", type: "CL", from: 30, status: "pending" },
      { k: "LEAVE", e: "DEMO050", type: "CL", from: 29, status: "pending" },
      { k: "LEAVE", e: "DEMO017", type: "LOP", from: 12 },
      { k: "HALF", e: "DEMO005", d: [8] },
      { k: "HALF", e: "DEMO043", d: [16] },
      { k: "INONLY", e: "DEMO007", d: 6, mp: "approve" },
      { k: "INONLY", e: "DEMO044", d: 13, mp: "approve" },
      { k: "INONLY", e: "DEMO053", d: 14, mp: "pending" },
      { k: "LATE", e: "DEMO011", d: [5, 6, 7], min: [40, 35, 60] },
      { k: "PERM", e: "DEMO011", d: 7, from: "09:00", to: "10:00", st: "approve" },
      { k: "LATE", e: "DEMO042", d: [8, 9], min: [30, 45] },
      { k: "LATE", e: "DEMO048", d: [15], min: 50, lom: "reject" },
      { k: "LATE", e: "DEMO055", d: [16], min: 40 },
      { k: "LATE", e: "DEMO016", d: [28], min: 35, lom: "pending" },
      { k: "LATE", e: "DEMO020", d: [13], min: 120 },
      { k: "PERM", e: "DEMO020", d: 13, from: "09:00", to: "11:00", st: "reject" },
      { k: "EARLY", e: "DEMO013", d: [9], min: 90 },
      { k: "EARLY", e: "DEMO049", d: [27], min: 60 },
      { k: "PERM", e: "DEMO049", d: 27, from: "17:00", to: "18:00", st: "approve" },
      { k: "PERM", e: "DEMO057", d: 21, from: "22:00", to: "23:00", st: "pending" },
      { k: "OT", e: "DEMO025", d: [6, 7], min: [90, 120] },
      { k: "OT", e: "DEMO026", d: [13], min: 120 },
      { k: "OT", e: "DEMO027", d: [14], min: 90 },
      { k: "OT", e: "DEMO028", d: [15], min: 90, ot: "reject" },
      { k: "OT", e: "DEMO040", d: [8, 9, 12], min: [120, 90, 60] },
      { k: "OT", e: "DEMO042", d: [22], min: 90, ot: "hold_hr" },
      { k: "OT", e: "DEMO051", d: [7, 8], min: [90, 120] },
      { k: "OT", e: "DEMO054", d: [21], min: 120, ot: "reject" },
      { k: "WORK", e: "DEMO043", d: 11, extra: 60 },
      { k: "WORK", e: "DEMO048", d: 18 },
    ],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Heavy OT (client demo, 2026-11-16). The hand-written OT rows above stay; on
// top of them every month gets generated weekday OT for a wider OT crew plus
// Sunday/holiday OT shifts. Deterministic (same jitter hash), and it skips any
// day the employee already has a scenario on. --prepare makes the crew
// OT-eligible (JobInfo.overtimeAllowed). Comp-off earners (DEMO003, 009, 011,
// 018, 019, 046, 048) stay non-eligible so their comp-off stories still work.
// ─────────────────────────────────────────────────────────────────────────────
const OT_CREW_ALL = ["DEMO010", "DEMO012", "DEMO020", "DEMO021", "DEMO022", "DEMO023", "DEMO024", "DEMO025", "DEMO026", "DEMO027", "DEMO028"];
const OT_CREW_OCT = ["DEMO040", "DEMO041", "DEMO042", "DEMO043", "DEMO044", "DEMO045", "DEMO047", "DEMO049", "DEMO050",
  "DEMO051", "DEMO052", "DEMO053", "DEMO054", "DEMO055", "DEMO056", "DEMO057", "DEMO058", "DEMO059"];
const OT_CREW = [...OT_CREW_ALL, ...OT_CREW_OCT];
const NIGHT_CREW = ["DEMO027", ...NIGHT_TEAM_OCT];
// Weekday OT days per person per month (busier towards the Sep peak).
const OT_DAYS_PER_MONTH: Record<number, number> = { 6: 7, 7: 8, 8: 9, 9: 11, 10: 8 };
const OT_MINUTES = [60, 90, 90, 120, 120, 120, 150, 180, 210, 240];

function heavyOt(m: number, base: Ev[], employed: Set<string>, isOff: (d: number) => boolean, last: number): Ev[] {
  const busy = new Set<string>();
  for (const x of base) {
    const days = "d" in x ? (Array.isArray(x.d) ? x.d : [x.d])
      : x.k === "LEAVE" ? Array.from({ length: (x.to ?? x.from) - x.from + 1 }, (_, i) => x.from + i)
      : x.k === "NIGHT" ? Array.from({ length: x.to - x.from + 1 }, (_, i) => x.from + i) : [];
    days.forEach((d) => busy.add(`${x.e}:${d}`));
  }
  const crew = OT_CREW.filter((c) => employed.has(c) && (m === 10 || OT_CREW_ALL.includes(c)));
  const out: Ev[] = [];
  const weekdays = Array.from({ length: last - 1 }, (_, i) => i + 1).filter((d) => !isOff(d)); // never the last day (night shift spills over)
  const offDays = Array.from({ length: last - 1 }, (_, i) => i + 1).filter((d) => isOff(d));
  crew.forEach((code, ci) => {
    const want = OT_DAYS_PER_MONTH[m] + (jitter(code, m, 11, 0, 4) - 2);
    const picked: number[] = [];
    for (let k = 0; picked.length < want && k < weekdays.length * 3; k++) {
      const d = weekdays[jitter(code, m * 100 + k, 12, 0, weekdays.length - 1)];
      if (!picked.includes(d) && !busy.has(`${code}:${d}`)) picked.push(d);
    }
    picked.sort((a, b) => a - b);
    const mins = picked.map((d) => OT_MINUTES[jitter(code, d, 13, 0, OT_MINUTES.length - 1)]);
    // ~84% approved, the rest rejected / held at HR / left with the manager.
    const decs: Decision[] = picked.map((d) => {
      const r = jitter(code, d, 14, 0, 99);
      return r < 84 ? "approve" : r < 91 ? "reject" : r < 96 ? "hold_hr" : "pending";
    });
    if (picked.length) out.push({ k: "OT", e: code, d: picked, min: mins, ot: decs });
    picked.forEach((d) => busy.add(`${code}:${d}`));
    // Every third crew member also works one Sunday/holiday shift. Only the
    // stay-back past the shift end counts as OT on a weekly off, so extra > 0.
    // Night-shift staff are left out (an overnight Sunday punch pair is not
    // built correctly by this script).
    if (ci % 3 === m % 3 && offDays.length && !NIGHT_CREW.includes(code)) {
      const d = offDays[jitter(code, m, 15, 0, offDays.length - 1)];
      if (!busy.has(`${code}:${d}`)) {
        out.push({ k: "WORK", e: code, d, extra: [60, 120, 180][jitter(code, d, 16, 0, 2)] });
        busy.add(`${code}:${d}`);
      }
    }
  });
  return out;
}

// Employees in the demo story. Everyone else (test / future-dated / junk
// records) is left out of attendance; their payroll lines are deleted as
// "not employed this month".
const STORY = [
  ...Array.from({ length: 29 }, (_, i) => `DEMO${String(i + 1).padStart(3, "0")}`),
  ...Array.from({ length: 20 }, (_, i) => `DEMO${String(i + 40).padStart(3, "0")}`),
];

// ─────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (k: string) => args.includes(`--${k}`);
const argVal = (k: string) => { const i = args.indexOf(`--${k}`); return i > -1 ? args[i + 1] : undefined; };

const day = (m: number, d: number) => new Date(Date.UTC(YEAR, m - 1, d));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: unknown) => Number(v ?? 0);
const asArr = <T,>(v: T | T[] | undefined, len: number, dflt: T): T[] => (Array.isArray(v) ? v : Array.from({ length: len }, () => (v === undefined ? dflt : v)));

let companyId = 0;
let adminUserId = 0;
let adminRoleId = 0;

function req(url: string, method = "GET", body?: unknown) {
  const headers = new Headers({
    "content-type": "application/json",
    "x-role-id": String(adminRoleId),
    "x-user-id": String(adminUserId),
    "x-company-id": String(companyId),
  });
  return new NextRequest(new URL(url, "http://localhost"), { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
}
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const lineParams = (id: number, lineId: number) => ({ params: Promise.resolve({ id: String(id), lineId: String(lineId) }) });

async function call(label: string, p: Promise<Response>, okStatuses = [200, 201]) {
  const res = await p;
  let json: any = null;
  try { json = await res.json(); } catch { /* empty */ }
  if (!okStatuses.includes(res.status)) throw new Error(`${label} → ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe<any[]>("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

async function loadContext() {
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "DEMO" } });
  companyId = company.id;
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.suki.hrms" } });
  adminUserId = admin.id;
  adminRoleId = admin.roleId!;
}

// ─────────────────────────────────────────────────────────────────────────────
// --prepare
// ─────────────────────────────────────────────────────────────────────────────
async function prepare() {
  // 1. Mute DEMO notification events (restored by --finish). The local dev
  //    server and the hrmsdemo deployment both run a mail dispatcher.
  if (!existsSync(NOTIF_FILE)) {
    const active = await prisma.notificationEvent.findMany({ where: { companyId, isActive: true }, select: { id: true, code: true } });
    writeFileSync(NOTIF_FILE, JSON.stringify({ mutedAt: new Date().toISOString(), ids: active.map((a) => a.id), codes: active.map((a) => a.code) }, null, 1));
    await prisma.notificationEvent.updateMany({ where: { id: { in: active.map((a) => a.id) } }, data: { isActive: false } });
    console.log(`muted ${active.length} notification events (list in ${path.relative(REPO, NOTIF_FILE)})`);
  } else {
    console.log("notification events already muted");
  }

  // 2. Payroll itemises night allowance only under component code NIGHT_ALLOWANCE.
  const na = await prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: "NIGHT_ALLOWANCE" } } });
  if (!na) {
    const tpl = await prisma.salaryComponent.findUniqueOrThrow({ where: { companyId_code: { companyId, code: "NIGHT_SHIFT" } } });
    await prisma.salaryComponent.create({
      data: {
        companyId, code: "NIGHT_ALLOWANCE", name: "Night Allowance (per night)", type: "earning",
        includeInGratuity: tpl.includeInGratuity, includeInEsi: tpl.includeInEsi, includeInPf: tpl.includeInPf,
        includeInGross: tpl.includeInGross, grossTier: tpl.grossTier, fnfPayable: tpl.fnfPayable,
        fnfProration: tpl.fnfProration, fnfTaxable: tpl.fnfTaxable,
      },
    });
    console.log("added salary component NIGHT_ALLOWANCE");
  }

  // 2b. Heavy-OT crew must be OT-eligible (current JobInfo row).
  const crewIds = (await prisma.employee.findMany({ where: { companyId, employeeCode: { in: OT_CREW } }, select: { id: true } })).map((e) => e.id);
  const otOn = await prisma.jobInfo.updateMany({ where: { employeeId: { in: crewIds }, effectiveTo: null, overtimeAllowed: false }, data: { overtimeAllowed: true } });
  console.log(`OT crew: ${otOn.count} employees switched to OT-eligible (${OT_CREW.length} in the crew)`);

  // 3. Reset the Jun–Oct runs to DRAFT with no lines. There is no app path to
  //    un-post a run; this is the user-approved "re-run from scratch".
  const runs = await prisma.payrollRun.findMany({ where: { companyId, year: YEAR, month: { in: [6, 7, 8, 9, 10] } } });
  for (const r of runs) {
    const lineIds = (await prisma.payrollLine.findMany({ where: { payrollRunId: r.id }, select: { id: true } })).map((l) => l.id);
    await prisma.payrollLineComponent.deleteMany({ where: { payrollLineId: { in: lineIds } } });
    await prisma.payrollLine.deleteMany({ where: { payrollRunId: r.id } });
    await prisma.payrollRun.update({
      where: { id: r.id },
      data: { status: "DRAFT", calculatedAt: null, validatedAt: null, validatedByUserId: null, submittedAt: null, submittedByUserId: null, approvedAt: null, approvedByUserId: null, lockedAt: null, postedAt: null, postedByUserId: null },
    });
    console.log(`run #${r.id} ${YEAR}-${r.month}: ${r.status} → DRAFT, ${lineIds.length} lines removed`);
  }
  for (const m of [6, 7, 8, 9, 10]) {
    if (!runs.find((r) => r.month === m)) {
      const created = await call(`create run ${m}`, (await import("../src/app/api/payroll/runs/route")).POST(req("/api/payroll/runs", "POST", { year: YEAR, month: m })) as any);
      console.log(`created run #${created.id} for ${YEAR}-${m}`);
    }
  }

  // 4. Clear Jun–Oct request/override/import rows that point at the deleted days.
  const from = day(6, 1), to = day(11, 1);
  const where = { date: { gte: from, lt: to }, employee: { companyId } };
  const del = {
    permissionRequest: (await prisma.permissionRequest.deleteMany({ where })).count,
    mispunchCorrection: (await prisma.mispunchCorrection.deleteMany({ where })).count,
    otConversionRequest: (await prisma.otConversionRequest.deleteMany({ where: { workedDate: { gte: from, lt: to }, employee: { companyId } } })).count,
    shiftAssignmentOverride: (await prisma.shiftAssignmentOverride.deleteMany({ where })).count,
    biometricImport: (await prisma.biometricAttendanceImport.deleteMany({ where: { companyId, periodStartDate: { gte: from, lt: to } } })).count,
    leaveApplication: (await prisma.leaveApplication.deleteMany({ where: { companyId, fromDate: { gte: from, lt: to } } })).count,
    dailyAttendance: (await prisma.dailyAttendance.deleteMany({ where })).count,
    monthlySummary: (await prisma.monthlyAttendanceSummary.deleteMany({ where: { year: YEAR, month: { in: [6, 7, 8, 9, 10] }, employee: { companyId } } })).count,
  };
  console.log("cleared Jun–Oct rows:", del);
}

async function finish() {
  if (!existsSync(NOTIF_FILE)) { console.log("nothing to restore"); return; }
  const { ids } = JSON.parse(readFileSync(NOTIF_FILE, "utf8"));
  const r = await prisma.notificationEvent.updateMany({ where: { id: { in: ids } }, data: { isActive: true } });
  console.log(`restored ${r.count} notification events`);
  const fs = await import("node:fs");
  fs.renameSync(NOTIF_FILE, NOTIF_FILE.replace(".json", `.restored-${Date.now()}.json`));
}

// ─────────────────────────────────────────────────────────────────────────────
// --month M
// ─────────────────────────────────────────────────────────────────────────────
type Emp = { id: number; code: string; joinDate: Date | null; exitDate: Date | null; otAllowed: boolean };

async function employedIn(m: number): Promise<Emp[]> {
  const start = day(m, 1);
  const end = day(m + 1, 0);
  const rows = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, employeeCode: { in: STORY } },
    select: {
      id: true, employeeCode: true, isActive: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true, overtimeAllowed: true } },
      exitInterview: { select: { exitDate: true } },
    },
    orderBy: { employeeCode: "asc" },
  });
  return rows
    .map((r) => ({ id: r.id, code: r.employeeCode, joinDate: r.jobInfos[0]?.joinDate ?? null, exitDate: r.exitInterview?.exitDate ?? null, otAllowed: r.jobInfos[0]?.overtimeAllowed ?? false, isActive: r.isActive }))
    .filter((e) => e.isActive && (!e.joinDate || e.joinDate <= end) && (!e.exitDate || e.exitDate >= start));
}

// Deterministic jitter so a re-run produces the same punches.
function jitter(code: string, d: number, salt: number, lo: number, hi: number) {
  let h = 2166136261 ^ salt;
  for (const ch of `${code}:${d}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return lo + (Math.abs(h) % (hi - lo + 1));
}
const enc = (min: number) => { const x = ((min % 1440) + 1440) % 1440; const v = Math.floor(x / 60) + (x % 60) / 100; return v === 0 ? 0.01 : Math.round(v * 100) / 100; };
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const toMin = (s: string) => { const [h, mm] = s.split(":").map(Number); return h * 60 + mm; };

async function runMonth(m: number) {
  const sc = SCENARIOS[m];
  if (!sc) throw new Error(`no scenario for month ${m}`);
  const start = day(m, 1);
  const last = day(m + 1, 0).getUTCDate();
  const run = await prisma.payrollRun.findUniqueOrThrow({ where: { companyId_year_month: { companyId, year: YEAR, month: m } } });
  if (run.status !== "DRAFT") throw new Error(`run #${run.id} is ${run.status} — run --prepare first`);

  const emps = await employedIn(m);
  const byCode = new Map(emps.map((e) => [e.code, e]));
  const ev = [...sc.ev];
  for (const x of ev) if (!byCode.has(x.e)) throw new Error(`${x.e} is not employed in ${YEAR}-${m}`);
  const holidays = await buildHolidayLookup(companyId, start, day(m + 1, 0));
  const isOff = (d: number) => day(m, d).getUTCDay() === 0 || holidays.has(ymd(day(m, d)));
  const extraOt = heavyOt(m, ev, new Set(byCode.keys()), isOff, last);
  for (const x of extraOt) if (x.k === "OT" || x.k === "WORK") {
    if (!byCode.get(x.e)!.otAllowed) throw new Error(`${x.e} is in the OT crew but not OT-eligible — run --prepare`);
  }
  ev.push(...extraOt);
  console.log(`   heavy OT: ${extraOt.filter((x) => x.k === "OT").reduce((s, x: any) => s + x.d.length, 0)} weekday OT days, ${extraOt.filter((x) => x.k === "WORK").length} Sunday/holiday shifts`);
  const report: any = { year: YEAR, month: m, theme: sc.theme, employees: emps.length, steps: {} };
  console.log(`\n══ ${YEAR}-${String(m).padStart(2, "0")} — ${sc.theme}\n   ${emps.length} employees in the story this month`);

  // Validate the table against the calendar.
  for (const x of ev) {
    const days = "d" in x ? (Array.isArray(x.d) ? x.d : [x.d]) : x.k === "LEAVE" ? Array.from({ length: (x.to ?? x.from) - x.from + 1 }, (_, i) => x.from + i) : [];
    for (const d of days) {
      if (x.k === "WORK" ? !isOff(d) : isOff(d)) throw new Error(`${x.k} ${x.e} on ${m}/${d}: ${x.k === "WORK" ? "not a Sunday/holiday" : "a Sunday/holiday"}`);
    }
  }

  // ── 1. Night-shift overrides ────────────────────────────────────────────
  const night = await prisma.shiftMaster.findUniqueOrThrow({ where: { code: "DEMO-NIGHT" } });
  for (const x of ev.filter((x): x is Extract<Ev, { k: "NIGHT" }> => x.k === "NIGHT")) {
    for (let d = x.from; d <= x.to; d++) {
      if (isOff(d)) continue;
      await prisma.shiftAssignmentOverride.upsert({
        where: { employeeId_date: { employeeId: byCode.get(x.e)!.id, date: day(m, d) } },
        update: { shiftMasterId: night.id },
        create: { employeeId: byCode.get(x.e)!.id, date: day(m, d), shiftMasterId: night.id, reason: "Night shift cover (demo)", createdByUserId: adminUserId },
      });
    }
  }

  // ── 2. Leave (before punches, so half-day leave days convert as half-day leave) ─
  const { POST: leavePost } = await import("../src/app/api/workforce/leave/applications/route");
  const leaveMasters = new Map((await prisma.leaveMaster.findMany({ where: { deletedAt: null } })).map((l) => [l.code, l]));
  let leaveApproved = 0, leavePending = 0;
  for (const x of ev.filter((x): x is Extract<Ev, { k: "LEAVE" }> => x.k === "LEAVE")) {
    const lm = leaveMasters.get(x.type)!;
    const body = { employeeId: byCode.get(x.e)!.id, leaveMasterId: lm.id, fromDate: ymd(day(m, x.from)), toDate: ymd(day(m, x.to ?? x.from)), isHalfDay: !!x.half, reason: `${x.type} (demo)`, autoApprove: x.status !== "pending" };
    await call(`leave ${x.e} ${x.type} ${m}/${x.from}`, leavePost(req("/api/workforce/leave/applications", "POST", body)) as any);
    if (x.status === "pending") leavePending++; else leaveApproved++;
  }
  report.steps.leave = { approved: leaveApproved, pending: leavePending };

  // ── 3. Punches through the biometric converter ──────────────────────────
  const noPunch = new Set<string>(); // `${code}:${d}`
  for (const x of ev) {
    if (x.k === "LOP") x.d.forEach((d) => noPunch.add(`${x.e}:${d}`));
    if (x.k === "LEAVE" && !x.half) for (let d = x.from; d <= (x.to ?? x.from); d++) noPunch.add(`${x.e}:${d}`);
  }
  for (const x of ev) if (x.k === "CONFLICT") noPunch.delete(`${x.e}:${x.d}`);
  const mod = new Map<string, { lateIn?: number; earlyOut?: number; ot?: number; half?: boolean; inOnly?: boolean; outOnly?: boolean; work?: boolean; extra?: number }>();
  const touch = (code: string, d: number) => { const k = `${code}:${d}`; if (!mod.has(k)) mod.set(k, {}); return mod.get(k)!; };
  for (const x of ev) {
    if (x.k === "LATE") x.d.forEach((d, i) => (touch(x.e, d).lateIn = asArr(x.min, x.d.length, 0)[i]));
    if (x.k === "EARLY") x.d.forEach((d, i) => (touch(x.e, d).earlyOut = asArr(x.min, x.d.length, 0)[i]));
    if (x.k === "OT") x.d.forEach((d, i) => (touch(x.e, d).ot = asArr(x.min, x.d.length, 0)[i]));
    if (x.k === "HALF") x.d.forEach((d) => (touch(x.e, d).half = true));
    if (x.k === "LEAVE" && x.half) touch(x.e, x.from).half = true;
    if (x.k === "INONLY") touch(x.e, x.d).inOnly = true;
    if (x.k === "OUTONLY") touch(x.e, x.d).outOnly = true;
    if (x.k === "WORK") Object.assign(touch(x.e, x.d), { work: true, extra: x.extra ?? 0 });
  }

  const conv = { converted: 0, skippedProtected: 0, conflicts: 0 };
  const monthName = start.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  for (const e of emps) {
    const cfg = await resolveEmployeeShiftConfig(e.id);
    const data: Record<string, number | null> = {};
    let any = false;
    for (let d = 1; d <= last; d++) {
      const date = day(m, d);
      if (e.joinDate && date < e.joinDate) continue;
      if (e.exitDate && date > e.exitDate) continue;
      const k = `${e.code}:${d}`;
      const x = mod.get(k) ?? {};
      if (noPunch.has(k)) continue;
      if (isOff(d) && !x.work) continue;
      const sh = await resolveDailyShiftWithOverride(e.id, date, cfg);
      const s = sh.startMinutes ?? 540;
      const len = sh.standardMinutes;
      let inM = s - jitter(e.code, d, 1, 2, 14);
      let outM = s + len + jitter(e.code, d, 2, 1, 18);
      if (x.lateIn) inM = s + x.lateIn;
      if (x.earlyOut) outM = s + len - x.earlyOut;
      if (x.ot) outM = s + len + x.ot;
      if (x.half) outM = s + 4 * 60 + 20;
      if (x.work) { inM = s - 5; outM = s + len + (x.extra ?? 0) + jitter(e.code, d, 3, 0, 5); }
      const worked = (outM - Math.max(inM, s - 120)) / 60;
      data[`day${d}`] = x.inOnly || x.outOnly ? null : Math.round(worked * 100) / 100;
      data[`day${d}InTime`] = x.outOnly ? null : enc(inM);
      data[`day${d}OutTime`] = x.inOnly ? null : enc(outM);
      any = true;
    }
    if (!any) continue;
    const imp = await prisma.biometricAttendanceImport.upsert({
      where: { companyId_empIdRaw_year_attForMonth: { companyId, empIdRaw: e.code, year: YEAR, attForMonth: monthName } },
      update: { ...data, processedAt: null, matchedEmployeeId: e.id },
      create: { companyId, empIdRaw: e.code, year: YEAR, attForMonth: monthName, periodStartDate: start, fromWhere: "BIOMETRIC", matchedEmployeeId: e.id, creatUserIdCd: "demo-seed", creatDt: new Date(), ...data },
    });
    const r = await convertImportToDailyAttendance(imp.id, adminUserId);
    conv.converted += r.converted; conv.skippedProtected += r.skippedProtected; conv.conflicts += r.conflicts.length;
  }
  report.steps.punches = conv;
  console.log("   punches:", conv);

  const att = async (code: string, d: number) =>
    prisma.dailyAttendance.findUniqueOrThrow({ where: { employeeId_date: { employeeId: byCode.get(code)!.id, date: day(m, d) } } });

  // ── 4. Mispunch corrections (HR stage, real approve/reject routes) ───────
  const { POST: mpApprove } = await import("../src/app/api/workforce/mispunch/[id]/approve/route");
  const { POST: mpReject } = await import("../src/app/api/workforce/mispunch/[id]/reject/route");
  const mpCount = { approve: 0, reject: 0, pending: 0 };
  for (const x of ev.filter((x): x is Extract<Ev, { k: "INONLY" | "OUTONLY" }> => x.k === "INONLY" || x.k === "OUTONLY")) {
    const e = byCode.get(x.e)!;
    const cfg = await resolveEmployeeShiftConfig(e.id);
    const sh = await resolveDailyShiftWithOverride(e.id, day(m, x.d), cfg);
    const s = sh.startMinutes ?? 540;
    const at = (min: number) => { const t = day(m, x.d); return new Date(t.getTime() + min * 60000); };
    const mp = await prisma.mispunchCorrection.create({
      data: {
        employeeId: e.id, date: day(m, x.d),
        requestedInTime: x.k === "OUTONLY" ? at(s - 6) : null,
        requestedOutTime: x.k === "INONLY" ? at(s + sh.standardMinutes + 4) : null,
        reason: x.k === "INONLY" ? "Forgot to punch out" : "Forgot to punch in",
        status: "pending_hr", managerActionAt: new Date(),
      },
    });
    if (x.mp === "approve") await call(`mispunch approve ${x.e}`, mpApprove(req(`/api/workforce/mispunch/${mp.id}/approve`, "POST", {}), params(mp.id)) as any);
    if (x.mp === "reject") await call(`mispunch reject ${x.e}`, mpReject(req(`/api/workforce/mispunch/${mp.id}/reject`, "POST", { rejectionReason: "No gate record supports the claimed time" }), params(mp.id)) as any);
    mpCount[x.mp]++;
  }
  report.steps.mispunch = mpCount;

  // ── 5. Permissions (HR stage, real approve/reject routes) ────────────────
  const { POST: pApprove } = await import("../src/app/api/workforce/permission/[id]/approve/route");
  const { POST: pReject } = await import("../src/app/api/workforce/permission/[id]/reject/route");
  const pCount = { approve: 0, reject: 0, pending: 0 };
  for (const x of ev.filter((x): x is Extract<Ev, { k: "PERM" }> => x.k === "PERM")) {
    const e = byCode.get(x.e)!;
    const t = day(m, x.d);
    const fromTime = new Date(t.getTime() + toMin(x.from) * 60000);
    const toTime = new Date(t.getTime() + toMin(x.to) * 60000);
    const hours = Math.round(((toTime.getTime() - fromTime.getTime()) / 3600000) * 100) / 100;
    const pr = await prisma.permissionRequest.create({
      data: { employeeId: e.id, date: t, fromTime, toTime, hours, reason: x.from < "12:00" ? "Personal work — late arrival" : "Personal work — early leaving", status: "pending_hr", managerActionAt: new Date() },
    });
    if (x.st === "approve") await call(`permission approve ${x.e}`, pApprove(req(`/api/workforce/permission/${pr.id}/approve`, "POST", {}), params(pr.id)) as any);
    if (x.st === "reject") await call(`permission reject ${x.e}`, pReject(req(`/api/workforce/permission/${pr.id}/reject`, "POST", { rejectionReason: "Not pre-informed to the manager" }), params(pr.id)) as any);
    pCount[x.st]++;
  }
  report.steps.permission = pCount;

  // ── 6. OT decisions ─────────────────────────────────────────────────────
  const { POST: otApprove } = await import("../src/app/api/workforce/attendance/ot/[id]/approve/route");
  const { POST: otReject } = await import("../src/app/api/workforce/attendance/ot/[id]/reject/route");
  const otCount: Record<string, number> = { approve: 0, compoff: 0, reject: 0, hold_hr: 0, pending: 0 };
  const otPlan: { code: string; d: number; dec: Decision }[] = [];
  for (const x of ev) {
    if (x.k === "OT") x.d.forEach((d, i) => otPlan.push({ code: x.e, d, dec: asArr(x.ot, x.d.length, "approve" as Decision)[i] }));
    if (x.k === "WORK") otPlan.push({ code: x.e, d: x.d, dec: x.ot ?? "approve" });
  }
  for (const p of otPlan) {
    const row = await att(p.code, p.d);
    if (!row.otApprovalStatus?.startsWith("pending")) { console.warn(`   ! OT ${p.code} ${m}/${p.d} not queued (status ${row.otApprovalStatus}, ot ${row.otMinutesCalculated})`); continue; }
    if (p.dec === "pending") { otCount.pending++; continue; }
    // Simulated Reporting-Manager forward → HR stage.
    await prisma.dailyAttendance.update({ where: { id: row.id }, data: { otApprovalStatus: "pending_hr", otApprovalStage: null, otManagerActionAt: new Date() } });
    if (p.dec === "hold_hr") { otCount.hold_hr++; continue; }
    if (p.dec === "reject") { await call(`OT reject ${p.code}`, otReject(req(`/api/workforce/attendance/ot/${row.id}/reject`, "POST", { rejectionReason: "OT not pre-approved by the department head" }), params(row.id)) as any); otCount.reject++; continue; }
    const res = await call(`OT approve ${p.code} ${m}/${p.d}`, otApprove(req(`/api/workforce/attendance/ot/${row.id}/approve`, "POST", {}), params(row.id)) as any);
    if (res?.otSettlementType === "COMP_OFF") otCount.compoff++; else otCount.approve++;
  }
  report.steps.ot = otCount;

  // ── 7. LOM decisions ────────────────────────────────────────────────────
  const { POST: lomApprove } = await import("../src/app/api/workforce/attendance/lom/[id]/approve/route");
  const { POST: lomReject } = await import("../src/app/api/workforce/attendance/lom/[id]/reject/route");
  const lomCount: Record<string, number> = { approve: 0, edited: 0, reject: 0, pending: 0, halfDayRejected: 0 };
  const lomPlan = new Map<string, Decision>();
  for (const x of ev) {
    if (x.k === "LATE" || x.k === "EARLY") x.d.forEach((d, i) => lomPlan.set(`${x.e}:${d}`, asArr(x.lom, x.d.length, "approve" as Decision)[i]));
  }
  const pendingLom = await prisma.dailyAttendance.findMany({
    where: { employee: { companyId }, date: { gte: start, lt: day(m + 1, 1) }, lomApprovalStatus: "pending" },
    include: { employee: { select: { employeeCode: true } } },
  });
  for (const row of pendingLom) {
    const key = `${row.employee.employeeCode}:${row.date.getUTCDate()}`;
    let dec = lomPlan.get(key);
    let reason = "Late arrival covered by approved permission";
    if (!dec && row.status === "HalfDay") { dec = "reject"; reason = "Half day already cut from pay — no LOM on top"; }
    if (!dec) { console.warn(`   ! unplanned pending LOM ${key} (late ${row.lateMinutes}, early ${row.earlyOutMinutes}) — left pending`); lomCount.pending++; continue; }
    if (dec === "pending") { lomCount.pending++; continue; }
    await prisma.dailyAttendance.update({ where: { id: row.id }, data: { lomApprovalStage: null } }); // simulated manager forward
    if (dec === "reject") {
      await call(`LOM reject ${key}`, lomReject(req(`/api/workforce/attendance/lom/${row.id}/reject`, "POST", { rejectionReason: reason }), params(row.id)) as any);
      if (row.status === "HalfDay" && !lomPlan.has(key)) lomCount.halfDayRejected++; else lomCount.reject++;
      continue;
    }
    const body = typeof dec === "object" ? { approvedMinutes: dec.edit } : {};
    await call(`LOM approve ${key}`, lomApprove(req(`/api/workforce/attendance/lom/${row.id}/approve`, "POST", body), params(row.id)) as any);
    if (typeof dec === "object") lomCount.edited++; else lomCount.approve++;
  }
  report.steps.lom = lomCount;

  // ── 8. Finalize (per employee in the story) → verify → freeze ───────────
  const { POST: finalize } = await import("../src/app/api/workforce/attendance/monthly/finalize/route");
  const { POST: verify } = await import("../src/app/api/workforce/attendance/monthly/verify/route");
  const { POST: freeze } = await import("../src/app/api/workforce/attendance/monthly/freeze/route");
  for (const e of emps) await call(`finalize ${e.code}`, finalize(req("/api/workforce/attendance/monthly/finalize", "POST", { year: YEAR, month: m, employeeId: e.id })) as any);
  const v = await call("verify", verify(req("/api/workforce/attendance/monthly/verify", "POST", { year: YEAR, month: m })) as any);
  const f = await call("freeze", freeze(req("/api/workforce/attendance/monthly/freeze", "POST", { year: YEAR, month: m })) as any);
  report.steps.attendance = { finalized: emps.length, verified: v.count, frozen: f.message };
  console.log(`   attendance: finalized ${emps.length}, ${v.message}, ${f.message}`);

  // ── 9. Payroll ──────────────────────────────────────────────────────────
  const { POST: calc } = await import("../src/app/api/payroll/runs/[id]/calculate/route");
  const { DELETE: delLine } = await import("../src/app/api/payroll/runs/[id]/lines/[lineId]/route");
  const { POST: approve } = await import("../src/app/api/payroll/runs/[id]/approve/route");
  const { POST: post } = await import("../src/app/api/payroll/runs/[id]/post/route");
  const restore = await useMonthRevisions(m);
  let calcRes: any;
  try {
    calcRes = await call("calculate", calc(req(`/api/payroll/runs/${run.id}/calculate`, "POST"), params(run.id)) as any);
  } finally {
    await restore();
  }
  console.log(`   payroll: ${calcRes.message}`);
  const employedIds = new Set(emps.map((e) => e.id));
  const holds = await prisma.payrollLine.findMany({ where: { payrollRunId: run.id, status: "HOLD" }, include: { employee: { select: { employeeCode: true } } } });
  const removed: string[] = [];
  for (const l of holds) {
    if (employedIds.has(l.employeeId)) throw new Error(`HOLD line for employed ${l.employee.employeeCode}: ${l.holdReason}`);
    await call(`delete line ${l.employee.employeeCode}`, delLine(req(`/api/payroll/runs/${run.id}/lines/${l.id}`, "DELETE"), lineParams(run.id, l.id)) as any);
    removed.push(l.employee.employeeCode);
  }
  if (removed.length) console.log(`   removed ${removed.length} HOLD line(s) of people not employed this month: ${removed.join(", ")}`);
  // "Mark Processed" on every line (Payroll → Processing → select all), so the
  // lines read Processed instead of Pending and their payslip PDFs open.
  const { POST: bulkStatus } = await import("../src/app/api/payroll/runs/[id]/lines/bulk-status/route");
  const okIds = (await prisma.payrollLine.findMany({ where: { payrollRunId: run.id, status: "OK" }, select: { id: true } })).map((l) => l.id);
  if (okIds.length) await call("mark processed", bulkStatus(req(`/api/payroll/runs/${run.id}/lines/bulk-status`, "POST", { lineIds: okIds, status: "PROCESSED" }), params(run.id)) as any);
  await call("approve", approve(req(`/api/payroll/runs/${run.id}/approve`, "POST"), params(run.id)) as any);
  // LOCK — the lock route's DB effects, without payslip archiving / mails.
  const now = new Date();
  await prisma.$transaction([
    prisma.payrollRun.update({ where: { id: run.id }, data: { status: "LOCKED", lockedAt: now } }),
    prisma.monthlyAttendanceSummary.updateMany({ where: { year: YEAR, month: m, status: { not: "FROZEN" }, employee: { companyId, deletedAt: null } }, data: { status: "FROZEN", frozenAt: now } }),
  ]);
  await markLapsedLeavePayPaid(run.id);
  await call("post", post(req(`/api/payroll/runs/${run.id}/post`, "POST"), params(run.id)) as any);

  const lines = await prisma.payrollLine.findMany({ where: { payrollRunId: run.id } });
  const sum = (k: string) => lines.reduce((s, l: any) => s + n(l[k]), 0);
  report.run = {
    id: run.id, status: "POSTED", lines: lines.length, removedLines: removed,
    payableDays: sum("payableDays"), lopDays: sum("lopDays"), gross: sum("grossEarnings"), ot: sum("otAmount"),
    lom: sum("lomAmount"), pf: sum("pfEmployee"), esi: sum("esiEmployee"), pt: sum("professionalTax"), tds: sum("tds"),
    otherDeductions: sum("otherDeductionsTotal"), net: sum("netSalary"),
  };
  const naComp = await prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: "NIGHT_ALLOWANCE" } } });
  const naRows = naComp ? await prisma.payrollLineComponent.findMany({ where: { salaryComponentId: naComp.id, payrollLine: { payrollRunId: run.id } }, include: { payrollLine: { select: { employee: { select: { employeeCode: true } } } } } }) : [];
  report.nightAllowance = naRows.map((r) => ({ emp: r.payrollLine.employee.employeeCode, amount: n(r.amount) }));
  report.scenarios = ev;
  writeFileSync(path.join(REPORT_DIR, `five-month-seed-${YEAR}-${String(m).padStart(2, "0")}.json`), JSON.stringify(report, null, 1));
  console.log("   run:", report.run);
  console.log("   night allowance:", report.nightAllowance.map((r: any) => `${r.emp} ₹${r.amount}`).join(", ") || "none");
}

// The engine prices every month with the employee's current revision; swap in
// the revision in force during month m for the calculation, then put it back.
async function useMonthRevisions(m: number) {
  const monthStart = day(m, 1);
  const monthEnd = day(m + 1, 0);
  const later = await prisma.employeeSalaryRevision.findMany({
    where: { effectiveTo: null, effectiveFrom: { gt: monthEnd }, employee: { companyId } },
    include: { employee: { select: { employeeCode: true } } },
  });
  const swaps: { cur: any; inMonth: any }[] = [];
  for (const cur of later) {
    const inMonth = await prisma.employeeSalaryRevision.findFirst({
      where: { employeeId: cur.employeeId, effectiveFrom: { lte: monthEnd }, effectiveTo: { gte: monthStart } },
      orderBy: { effectiveFrom: "desc" },
    });
    if (inMonth) swaps.push({ cur, inMonth });
  }
  const PARK = new Date(Date.UTC(1900, 0, 1));
  for (const { cur, inMonth } of swaps) {
    await prisma.$transaction([
      prisma.employeeSalaryRevision.update({ where: { id: cur.id }, data: { effectiveFrom: PARK, effectiveTo: PARK } }),
      prisma.employeeSalaryRevision.update({ where: { id: inMonth.id }, data: { effectiveTo: null } }),
    ]);
  }
  if (swaps.length) console.log(`   priced on the month's own revision: ${swaps.map((s) => `${s.cur.employee.employeeCode} ₹${n(s.inMonth.grossSalary)}`).join(", ")}`);
  return async () => {
    for (const { cur, inMonth } of swaps) {
      await prisma.$transaction([
        prisma.employeeSalaryRevision.update({ where: { id: inMonth.id }, data: { effectiveTo: inMonth.effectiveTo } }),
        prisma.employeeSalaryRevision.update({ where: { id: cur.id }, data: { effectiveFrom: cur.effectiveFrom, effectiveTo: null } }),
      ]);
    }
  };
}

async function main() {
  await assertDemoDatabase();
  await loadContext();
  if (flag("prepare")) await prepare();
  const month = argVal("month");
  if (month) await runMonth(Number(month));
  if (flag("finish")) await finish();
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
