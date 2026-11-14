/**
 * Phase 13 — exercises the demo's real outbound mail path.
 *
 * Sends one representative message per demo mail flow through the app's own
 * sendEmail() -> MailSettings transport (MS365 XOAUTH2 or SMTP, whichever is
 * configured). Every mail goes to the single approved test inbox — never to
 * the fake @demo-hrms.test employee addresses.
 *
 *   npx tsx scripts/demo-email-flows.mts --to sukierp@sukisoft.com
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
const { sendEmail } = await import("../src/lib/email/sendEmail");

const [{ db }] = await prisma.$queryRawUnsafe<any[]>("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
  process.exit(1);
}

const to = process.argv[process.argv.indexOf("--to") + 1];
if (!to || !to.includes("@")) {
  console.error("Usage: npx tsx scripts/demo-email-flows.mts --to <test-inbox>");
  process.exit(1);
}

const FLOWS: { flow: string; subject: string; text: string }[] = [
  { flow: "welcome", subject: "[DEMO] Welcome to HRMS — your login is ready", text: "Welcome aboard (demo). Login: demo007@demo-hrms.test. This is a seeded demo mail exercising the welcome flow." },
  { flow: "leave-apply", subject: "[DEMO] Leave application submitted — DEMO007", text: "Lakshmi Rao (DEMO007) applied for 1 day of Casual Leave on 13-Nov-2026. Approve in HRMS > Approvals > Workforce > Leave." },
  { flow: "leave-approve", subject: "[DEMO] Your leave is approved — DEMO007", text: "Your Casual Leave for 13-Nov-2026 has been approved by your manager. (Demo mail.)" },
  { flow: "mispunch", subject: "[DEMO] Mis-punch correction submitted — DEMO011", text: "Ramesh Reddy (DEMO011) filed a mis-punch correction for 24-Oct-2026 (missing OUT punch). Pending HR review." },
  { flow: "ot-approval", subject: "[DEMO] Overtime approved — DEMO006", text: "Suresh Iyer (DEMO006): 5h OT on 15-Aug-2026 (holiday worked) approved by HR." },
  { flow: "payslip", subject: "[DEMO] Payslip released — Oct 2026 — DEMO005", text: "Your October 2026 payslip is available in ESS > Payslips. Net pay ₹37,887 (demo figures)." },
  { flow: "offer-letter", subject: "[DEMO] Offer letter — Arjun Menon — Junior Engineer", text: "Dear Arjun, we are pleased to offer you the position of Junior Engineer. Please log in to the candidate portal to accept. (Demo mail.)" },
  { flow: "visitor-pass", subject: "[DEMO] Visitor pass issued — Vendor Visit 04-Nov", text: "Visitor pass VP-2026-0142 issued for vendor visit on 04-Nov-2026, gate: Main Gate. Host: Prakash Pillai (DEMO016)." },
  { flow: "training-nomination", subject: "[DEMO] Training nomination — 5S & Kaizen basics", text: "Kavitha Menon (DEMO012) has been nominated for '5S & Kaizen basics' on 12-Nov-2026. Please acknowledge in ESS > Trainings." },
];

let ok = 0,
  failed = 0;
for (const f of FLOWS) {
  const res = await sendEmail({ to, subject: f.subject, text: f.text });
  if (res.ok) {
    ok++;
    console.log(`sent  ${f.flow}`);
  } else {
    failed++;
    console.log(`FAIL  ${f.flow} — ${res.error}`);
  }
}
console.log(`\n${ok} sent, ${failed} failed -> ${to}`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
