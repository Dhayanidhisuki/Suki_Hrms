/**
 * scripts/seed-demo-complete.mjs — the demo-seed orchestrator.
 *
 * Runs the full phase pipeline against the hrmsdemo database (and refuses
 * anything else). Every step is idempotent — re-running the whole file is
 * safe and produces no duplicates.
 *
 *   node scripts/seed-demo-complete.mjs            # all phases
 *   node scripts/seed-demo-complete.mjs --phase=5  # one phase
 *   node scripts/seed-demo-complete.mjs --list     # show the phase map
 *
 * Phase 3 needs the mock biometric device running alongside:
 *   node scripts/mock-biometric-server.mjs &       # port 4010 (.env.local)
 * Phase 13's real-mail step is opt-in:
 *   node scripts/seed-demo-complete.mjs --phase=13 --mail=sukierp@sukisoft.com
 */

import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const NODE = process.execPath;
const TSX = path.join(ROOT, "node_modules", ".bin", "tsx");
const n = (f, args = []) => ({ file: f, cmd: NODE, args: [f, ...args] });
const t = (f, args = []) => ({ file: f, cmd: TSX, args: [f, ...args] });

const PHASES = {
  1: {
    name: "Platform & Admin",
    steps: [
      n("seed-company-and-org.mjs"),
      n("seed-demo-phase1-platform.mjs"),
      n("seed-platform-permissions.mjs"),
      n("seed-employee-permissions.mjs"),
      n("seed-visitor-permissions.mjs"),
      n("seed-gnr-permissions.mjs"),
      n("seed-gratuity-permissions.mjs"),
      n("seed-security-desk-role.mjs"),
      n("seed-security-lead-role.mjs"),
      n("seed-user-scopes.mjs"),
      n("seed-platform-notification-events.mjs"),
      n("seed-ess-notification-events.mjs"),
      n("seed-learning-notification-events.mjs"),
      n("seed-visitor-notification-events.mjs"),
      n("seed-platform-document-types.mjs"),
    ],
  },
  2: {
    name: "Masters (77 pages, hierarchy order)",
    steps: [
      n("seed-org-hierarchy.mjs"),
      n("seed-dropdown-masters.mjs"),
      n("seed-salary-components.mjs"),
      n("seed-arrear-components.mjs"),
      n("seed-bonus-component.mjs"),
      n("seed-benefit-salary-components.mjs"),
      n("seed-incentive-salary-components.mjs"),
      n("seed-loan-salary-components.mjs"),
      n("seed-compoff-encash-salary-component.mjs"),
      n("seed-compoff-leave-type.mjs"),
      n("seed-leave-lapse-salary-component.mjs"),
      n("seed-bank-templates.mjs"),
      n("seed-learning-dropdowns.mjs"),
      n("seed-visitor-dropdowns.mjs"),
      n("seed-type-purposes.mjs", ["--apply"]),
      n("seed-demo-statutory-recruitment.mjs"),
      n("seed-demo-phase2-masters.mjs"),
    ],
  },
  3: {
    name: "Biometric (mock device + real sync)",
    steps: [n("gen-demo-biometric-scenario.mjs"), t("demo-biometric-sync.mts", ["--mode", "normal", "--start", "2026-08-01", "--end", "2026-10-30"])],
    note: "requires scripts/mock-biometric-server.mjs running on :4010 (.env.local BIOMETRIC_API_URL)",
  },
  4: {
    name: "20 featured employees (tree, profiles, logins)",
    steps: [n("seed-demo-full.mjs"), n("seed-manager-hierarchy.mjs"), n("seed-demo-phase4-employees.mjs"), n("backfill-reporting-history.mjs"), n("backfill-employee-lifecycle.mjs")],
  },
  5: {
    name: "Time Office (2 closed months + MTD)",
    steps: [n("seed-demo-attendance.mjs"), n("seed-demo-leave-balance-holidays.mjs"), n("seed-demo-workforce-requests.mjs"), t("seed-demo-phase5-timeoffice.mts"), n("backfill-ot-approval-queue.mjs"), n("backfill-comp-off-candidates.mjs")],
  },
  6: {
    name: "Payroll & statutory (real engine)",
    steps: [
      n("seed-demo-tier6-attendance-leave-policy.mjs"),
      n("seed-demo-tier6-payroll-attendance-config.mjs"),
      n("seed-demo-payroll-run.mjs"),
      t("seed-demo-payroll-august.mts"),
      n("seed-demo-incentives.mjs"),
      n("seed-demo-payroll-performance.mjs"),
      n("seed-finance-project-cost.mjs"),
    ],
  },
  7: {
    name: "Compliance forms",
    steps: [n("seed-demo-statutory-recruitment.mjs")],
    note: "Forms 15/21/22/25/25B/25C/ASI render from Phase 4-6 data",
  },
  8: {
    name: "Lifecycle & letters (workflow engine)",
    steps: [n("seed-demo-lifecycle-requests.mjs"), n("seed-lifecycle-workflow.mjs"), n("seed-platform-workflow-demo.mjs"), n("seed-demo-tier4-remaining-gaps.mjs")],
  },
  9: {
    name: "Recruitment pipeline",
    steps: [n("seed-demo-recruitment-learning-visitor.mjs"), { file: "seed-recruitment-email-templates.ts", cmd: TSX, args: ["seed-recruitment-email-templates.ts"] }, n("seed-demo-phase13-residuals.mjs")],
  },
  10: {
    name: "Performance cycle",
    steps: [n("seed-performance-goals-demo.mjs"), n("seed-demo-payroll-performance.mjs")],
  },
  11: {
    name: "Learning (35 pages)",
    steps: [n("seed-demo-learning-depth.mjs"), n("seed-demo-tier6-learning-depth.mjs")],
  },
  12: {
    name: "Visitor & gate",
    steps: [n("seed-demo-tier6-visitor-notification-workflow.mjs"), n("seed-demo-tier6-org-and-profile.mjs"), n("seed-demo-tier6-stragglers.mjs"), n("seed-demo-tier5-final-gaps.mjs"), n("seed-demo-tier7-five-shift-employees.mjs"), n("seed-demo-tier8-lop-leave-type.mjs"), n("seed-demo-tier9-lom-test-matrix.mjs")],
  },
  13: {
    name: "ESS, approvals, notifications, email",
    steps: [n("seed-demo-tier3-polish.mjs"), n("seed-dashboard-data.mjs"), n("seed-test-announcement.mjs")],
    note: "real mails need --mail=<test-inbox>",
  },
  14: {
    name: "Verify (coverage + payroll checks)",
    steps: [n("check-demo-coverage.mjs"), n("check-demo-payroll.mjs")],
  },
};

const mailTo = (() => {
  const i = process.argv.indexOf("--mail");
  return i > -1 ? process.argv[i + 1] : null;
})();

if (process.argv.includes("--list")) {
  for (const [k, p] of Object.entries(PHASES)) console.log(`${k}. ${p.name} (${p.steps.length} scripts)`);
  process.exit(0);
}

const only = (() => {
  const i = process.argv.findIndex((a) => a.startsWith("--phase"));
  if (i === -1) return null;
  const a = process.argv[i];
  return Number(a.includes("=") ? a.split("=")[1] : process.argv[i + 1]);
})();

// safety: confirm the DB target before a single child runs
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: DATABASE_URL points at "${db}", not "hrmsdemo".`);
  process.exit(1);
}
console.log(`Target DB: ${db} — running ${only ? `phase ${only}` : "all phases"}.`);
await prisma.$disconnect();

function runStep(step, cwd) {
  return new Promise((resolve) => {
    const child = spawn(step.cmd, step.args.map((a) => (a === step.file ? path.join(ROOT, "scripts", a) : a)), { cwd, stdio: "inherit", env: process.env });
    child.on("exit", (code) => resolve({ file: step.file, code }));
  });
}

const results = {};
const phaseKeys = Object.keys(PHASES).map(Number).sort((a, b) => a - b);
for (const key of phaseKeys) {
  if (only && key !== only) continue;
  const phase = PHASES[key];
  console.log(`\n════════ PHASE ${key} — ${phase.name} ════════`);
  if (phase.note) console.log(`note: ${phase.note}`);
  results[key] = [];
  for (const step of phase.steps) {
    const { code } = await runStep(step, ROOT);
    results[key].push(`${code === 0 ? "ok" : `FAIL(${code})`} ${step.file}`);
    if (code !== 0) console.error(`  ✗ ${step.file} exited ${code}`);
  }
  if (key === 13 && mailTo) {
    const { code } = await runStep({ file: "demo-email-flows.mts", cmd: TSX, args: [path.join(ROOT, "scripts", "demo-email-flows.mts"), "--to", mailTo] }, ROOT);
    results[13].push(`${code === 0 ? "ok" : `FAIL(${code})`} demo-email-flows.mts`);
  }
}

console.log("\n════ SUMMARY ════");
for (const key of Object.keys(results)) {
  console.log(`Phase ${key} — ${PHASES[key].name}`);
  for (const r of results[key]) console.log(`   ${r}`);
}
