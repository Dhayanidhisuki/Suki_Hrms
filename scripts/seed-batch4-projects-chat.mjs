/**
 * Batch 4 of the "fill the empty modules" seed (DEMO company):
 *   ProjectAssignment  - employee-to-project contribution % (each employee sums to 100
 *                        at any point in time; one employee reassigned mid-way)
 *   ChatGroup / ChatGroupMember / ChatMessage - 3 group chats + 2 direct chats
 *                        between the seeded demo users, with a short message history.
 *
 *   node scripts/seed-batch4-projects-chat.mjs            # dry run
 *   node scripts/seed-batch4-projects-chat.mjs --write    # apply
 *
 * Idempotent per block. Refuses to run unless the database is "hrmsdemo".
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
const utcDate = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const ts = (d, hh, mm) => new Date(Date.UTC(2026, 9, d, hh, mm) - 330 * 60000); // IST wall clock -> UTC

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") { console.error(`REFUSING: connected to "${db}", not "hrmsdemo".`); process.exit(1); }
console.log(`Database ${db} — mode: ${WRITE ? "WRITE" : "DRY RUN"}`);

const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const cid = company.id;
const steps = [];
const add = (label, n, run) => steps.push({ label, n, run });

// ── Project assignments ──
const projects = Object.fromEntries((await prisma.project.findMany({ where: { companyId: cid, deletedAt: null, isActive: true } })).map((p) => [p.code, p.id]));
for (const c of ["PRJ-ALPHA", "PRJ-BETA", "PRJ-INTERNAL", "PRJ001"]) if (!projects[c]) { console.error(`Missing project ${c}`); process.exit(1); }
if ((await prisma.projectAssignment.count({ where: { companyId: cid } })) === 0) {
  const from = utcDate(2026, 9, 1);
  const A = projects["PRJ-ALPHA"], B = projects["PRJ-BETA"], I = projects["PRJ-INTERNAL"], P = projects["PRJ001"];
  // [employeeId, projectId, percent, effectiveFrom, effectiveTo, batch]
  const spec = [
    [1, A, 60, from, null, "Q3-2026"], [1, I, 40, from, null, "Q3-2026"],
    [2, A, 60, from, null, "Q3-2026"], [2, I, 40, from, null, "Q3-2026"],
    [3, A, 100, from, null, "Q3-2026"], [4, A, 100, from, null, "Q3-2026"], [5, A, 100, from, null, "Q3-2026"],
    [6, B, 100, from, null, "Q3-2026"], [7, B, 100, from, null, "Q3-2026"], [8, B, 100, from, null, "Q3-2026"],
    [9, B, 50, from, null, "Q3-2026"], [9, A, 50, from, null, "Q3-2026"],
    [10, B, 50, from, null, "Q3-2026"], [10, A, 50, from, null, "Q3-2026"],
    [11, P, 100, from, null, "Q3-2026"], [12, P, 100, from, null, "Q3-2026"],
    // Reassigned mid-way: Alpha through September, Beta from October.
    [13, A, 100, from, utcDate(2026, 9, 30), "Q3-2026"], [13, B, 100, utcDate(2026, 10, 1), null, "Q4-2026"],
  ];
  const active = new Set((await prisma.employee.findMany({ where: { companyId: cid, deletedAt: null, isActive: true }, select: { id: true } })).map((e) => e.id));
  const rows = spec.filter(([e]) => active.has(e)).map(([employeeId, projectId, contributionPercent, effectiveFrom, effectiveTo, batchName]) => ({
    companyId: cid, projectId, employeeId, contributionPercent, effectiveFrom, effectiveTo, batchName, remarks: "Seeded demo assignment",
  }));
  add("ProjectAssignment", rows.length, () => prisma.projectAssignment.createMany({ data: rows }));
}

// ── Chat ──
if ((await prisma.chatGroup.count({ where: { companyId: cid } })) === 0) {
  const users = Object.fromEntries((await prisma.user.findMany({ where: { companyId: cid, isActive: true, deletedAt: null } })).map((u) => [u.email, u.id]));
  const U = (e) => users[e];
  const admin = U("admin@demo.suki.hrms"), hr = U("hr.demo@suki.hrms"), mgr = U("manager.demo@suki.hrms"), emp = U("employee.demo@suki.hrms"),
    payroll = U("payroll@demo-hrms.test"), hrexec = U("hrexec@demo-hrms.test"), karthick = U("karthick@demo.com");
  if (![admin, hr, mgr, emp].every(Boolean)) { console.error("Demo chat users missing."); process.exit(1); }
  const groups = [
    { name: "HR Team", description: "Day-to-day HR coordination", creator: hr, members: [hr, admin, hrexec, karthick].filter(Boolean), msgs: [
      [hr, 28, 9, 5, "Good morning team — October attendance is finalised and the payroll run is posted."],
      [hrexec ?? admin, 28, 9, 12, "Thanks! I'll file the payslips and send the confirmation mail."],
      [admin, 28, 9, 40, "Please close out the two pending full & final settlements this week."],
      [hr, 29, 10, 2, "Harish's F&F is submitted. Senthil's is approved and waiting on finance."] ] },
    { name: "Payroll Desk", description: "Payroll queries and approvals", creator: admin, members: [admin, hr, payroll].filter(Boolean), msgs: [
      [admin, 27, 15, 0, "Reminder: cutoff for attendance changes is the 25th."],
      [hr, 27, 15, 20, "Noted. Late and OT approvals are cleared up to the 23rd."],
      [payroll ?? hr, 30, 11, 10, "October run totals reconcile with the register. Posting done."] ] },
    { name: "All Hands", description: "Company announcements", creator: admin, members: [admin, hr, mgr, emp].filter(Boolean), msgs: [
      [admin, 26, 10, 0, "Diwali holiday is on 20 Oct. Wishing everyone a safe and bright festival!"],
      [mgr, 26, 10, 30, "Thank you! Team lunch planned for the Friday before."],
      [emp, 26, 11, 5, "Looking forward to it."] ] },
  ];
  const directs = [
    { a: hr, b: mgr, msgs: [[hr, 29, 14, 0, "Can you confirm the pending OT items for your team?"], [mgr, 29, 14, 25, "Yes — will approve by end of day."]] },
    { a: emp, b: hr, msgs: [[emp, 30, 9, 45, "Hi, my October payslip should be available now?"], [hr, 30, 10, 5, "Yes, it's in your Documents section."]] },
  ];
  const nMsgs = groups.reduce((s, g) => s + g.msgs.length, 0) + directs.reduce((s, d) => s + d.msgs.length, 0);
  add("ChatGroup+Members+Messages", groups.length + directs.length, async () => {
    for (const g of groups) {
      const last = g.msgs[g.msgs.length - 1];
      const grp = await prisma.chatGroup.create({ data: { companyId: cid, kind: "GROUP", name: g.name, description: g.description, createdByUserId: g.creator, lastMessageAt: ts(last[1], last[2], last[3]),
        members: { create: g.members.map((userId) => ({ userId, role: userId === g.creator ? "ADMIN" : "MEMBER", addedByUserId: g.creator, lastReadAt: ts(last[1], last[2], last[3]) })) },
        messages: { create: g.msgs.map(([senderUserId, d, h, m, body]) => ({ senderUserId, body, createdAt: ts(d, h, m) })) } } });
      void grp;
    }
    for (const d of directs) {
      const [lo, hi] = [Math.min(d.a, d.b), Math.max(d.a, d.b)];
      const last = d.msgs[d.msgs.length - 1];
      await prisma.chatGroup.create({ data: { companyId: cid, kind: "DIRECT", directKey: `${cid}:${lo}:${hi}`, createdByUserId: d.a, lastMessageAt: ts(last[1], last[2], last[3]),
        members: { create: [d.a, d.b].map((userId) => ({ userId, role: "MEMBER", lastReadAt: ts(last[1], last[2], last[3]) })) },
        messages: { create: d.msgs.map(([senderUserId, dd, h, m, body]) => ({ senderUserId, body, createdAt: ts(dd, h, m) })) } } });
    }
  });
  console.log(`  (${nMsgs} chat messages planned)`);
}

for (const s of steps) console.log(`  ${s.label}: ${s.n}`);
console.log(`Blocks to apply: ${steps.length}`);
if (!WRITE) { console.log("Dry run only — re-run with --write."); await prisma.$disconnect(); process.exit(0); }
for (const s of steps) { await s.run(); console.log(`  done: ${s.label}`); }
console.log("Batch 4 applied.");
await prisma.$disconnect();
