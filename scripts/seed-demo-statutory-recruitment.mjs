/**
 * Seeds the two remaining Tier-1 blockers identified by code analysis:
 *
 * 1. Statutory masters the REAL payroll calculation engine needs before a
 *    Calculate can produce anything but a hold: PfRate, EsiRate,
 *    ProfessionalTaxSlab, TDSSlab, OTPlan. Standard India defaults —
 *    PF 12/12% at a 15,000 ceiling, ESI 0.75/3.25% at a 21,000 ceiling, a
 *    generic 2-band PT slab, new-regime TDS slabs, 1.5x standard OT.
 *    These are global masters (no companyId in the schema — statutory rates
 *    aren't company-specific), so this seed benefits every company on this
 *    database, not just DEMO.
 *
 * 2. RecruitmentStatus rows for every statusCode literal actually referenced
 *    in src/app/api/recruitment (grepped, not guessed) — without these rows
 *    recruitment status transitions throw, since the routes do
 *    prisma.recruitmentStatus.findUnique({ where: { statusCode: '...' } }).
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — upserts by unique code/statusCode.
 *
 *   node scripts/seed-demo-statutory-recruitment.mjs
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

const EFFECTIVE_FROM = new Date("2026-04-01");

async function seedPf() {
  const existing = await prisma.pfRate.findFirst({ where: { code: "PF-STD", isActive: true } });
  if (existing) return console.log("PfRate already seeded — skipping.");
  await prisma.pfRate.create({
    data: {
      code: "PF-STD", employeeContributionRate: 12, employerContributionRate: 12,
      pensionContributionRate: 8.33, wageCeilingMonthly: 15000, effectiveFrom: EFFECTIVE_FROM, isActive: true,
    },
  });
  console.log("Seeded PfRate (12/12%, ceiling ₹15,000).");
}

async function seedEsi() {
  const existing = await prisma.esiRate.findFirst({ where: { code: "ESI-STD", isActive: true } });
  if (existing) return console.log("EsiRate already seeded — skipping.");
  await prisma.esiRate.create({
    data: { code: "ESI-STD", employeeContributionRate: 0.75, employerContributionRate: 3.25, wageCeilingMonthly: 21000, effectiveFrom: EFFECTIVE_FROM, isActive: true },
  });
  console.log("Seeded EsiRate (0.75/3.25%, ceiling ₹21,000).");
}

async function seedPt() {
  const existing = await prisma.professionalTaxSlab.count({ where: { code: { startsWith: "PT-STD" }, isActive: true } });
  if (existing > 0) return console.log("ProfessionalTaxSlab already seeded — skipping.");
  const slabs = [
    { code: "PT-STD-1", minSalary: 0, maxSalary: 21000, monthlyAmount: 0 },
    { code: "PT-STD-2", minSalary: 21001, maxSalary: null, monthlyAmount: 208 },
  ];
  for (const s of slabs) {
    await prisma.professionalTaxSlab.create({ data: { ...s, effectiveFrom: EFFECTIVE_FROM, isActive: true } });
  }
  console.log(`Seeded ${slabs.length} ProfessionalTaxSlab rows.`);
}

async function seedTds() {
  const existing = await prisma.tDSSlab.count({ where: { code: { startsWith: "TDS-NEW" }, isActive: true } });
  if (existing > 0) return console.log("TDSSlab already seeded — skipping.");
  // New regime, annual gross bands.
  const slabs = [
    { code: "TDS-NEW-1", minSalary: 0, maxSalary: 300000, ratePercent: 0 },
    { code: "TDS-NEW-2", minSalary: 300001, maxSalary: 600000, ratePercent: 5 },
    { code: "TDS-NEW-3", minSalary: 600001, maxSalary: 900000, ratePercent: 10 },
    { code: "TDS-NEW-4", minSalary: 900001, maxSalary: 1200000, ratePercent: 15 },
    { code: "TDS-NEW-5", minSalary: 1200001, maxSalary: 1500000, ratePercent: 20 },
    { code: "TDS-NEW-6", minSalary: 1500001, maxSalary: null, ratePercent: 30 },
  ];
  for (const s of slabs) {
    await prisma.tDSSlab.create({ data: { ...s, effectiveFrom: EFFECTIVE_FROM, isActive: true } });
  }
  console.log(`Seeded ${slabs.length} TDSSlab rows (new regime).`);
}

async function seedOtPlan() {
  const existing = await prisma.oTPlan.findUnique({ where: { code: "OT-STD" } });
  if (existing) return console.log("OTPlan already seeded — skipping.");
  await prisma.oTPlan.create({
    data: {
      code: "OT-STD", name: "Standard Overtime", otRateMultiplier: 1.5, applicableAfterMinutes: 0,
      weekdayFactor: 1, weeklyOffFactor: 1.5, holidayFactor: 2, weeklyOffSettlement: "CHOICE",
    },
  });
  console.log("Seeded OTPlan (1.5x standard, weekly-off settlement CHOICE).");
}

async function seedRecruitmentStatus() {
  const STATUSES = [
    { statusCode: "NEW", statusName: "New", stageCategory: "Screening", sequence: 1 },
    { statusCode: "INTERVIEW_SCHEDULED", statusName: "Interview Scheduled", stageCategory: "Interview", sequence: 2 },
    { statusCode: "CALL_INTERVIEW", statusName: "Call Interview", stageCategory: "Interview", sequence: 3 },
    { statusCode: "FINAL_APPROVAL", statusName: "Final Approval", stageCategory: "Selection", sequence: 4 },
    { statusCode: "OFFER_SENT", statusName: "Offer Sent", stageCategory: "Offer", sequence: 5 },
    { statusCode: "APPOINTMENT_DRAFT", statusName: "Appointment Draft", stageCategory: "Offer", sequence: 6 },
    { statusCode: "JOINING_PENDING", statusName: "Joining Pending", stageCategory: "Joining", sequence: 7 },
    { statusCode: "JOINING_APPROVED", statusName: "Joining Approved", stageCategory: "Joining", sequence: 8 },
    { statusCode: "JOINED", statusName: "Joined", stageCategory: "Joining", sequence: 9, isTerminal: true },
    { statusCode: "REJECTED", statusName: "Rejected", stageCategory: "Screening", sequence: 99, isTerminal: true },
  ];
  let n = 0;
  for (const s of STATUSES) {
    await prisma.recruitmentStatus.upsert({
      where: { statusCode: s.statusCode },
      update: { statusName: s.statusName, stageCategory: s.stageCategory, sequence: s.sequence, isTerminal: s.isTerminal ?? false },
      create: { ...s, isTerminal: s.isTerminal ?? false },
    });
    n++;
  }
  console.log(`Seeded ${n} RecruitmentStatus rows.`);
}

async function main() {
  await assertDemoDatabase();
  await seedPf();
  await seedEsi();
  await seedPt();
  await seedTds();
  await seedOtPlan();
  await seedRecruitmentStatus();
  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
