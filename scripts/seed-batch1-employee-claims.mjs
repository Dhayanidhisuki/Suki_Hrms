/**
 * Batch 1 of the "fill the empty modules" seed (DEMO company, hrmsdemo only):
 *   - TdsInvestmentProof rows for the pending-HR declaration
 *   - A per-km petrol BenefitRate (PETROL-KM) + enrolments, PetrolClaim and
 *     PetrolAllowanceEntry rows in PENDING / APPROVED / PARTIAL states
 *   - BenefitRequest rows (PENDING / APPROVED / REJECTED)
 *
 *   node scripts/seed-batch1-employee-claims.mjs            # dry run
 *   node scripts/seed-batch1-employee-claims.mjs --write    # apply
 *
 * Idempotent: every block is skipped if its target rows already exist.
 * Refuses to run unless connected to a database named "hrmsdemo".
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
const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const money = (n) => Math.round(n * 100) / 100;

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") { console.error(`REFUSING: connected to "${db}", not "hrmsdemo".`); process.exit(1); }
console.log(`Database ${db} — mode: ${WRITE ? "WRITE" : "DRY RUN"}`);

const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const hrUser = await prisma.user.findFirst({ where: { companyId: company.id, email: "hr.demo@suki.hrms" } });
const permType = await prisma.employeeType.findFirst({ where: { id: 2 } });
const jobs = await prisma.jobInfo.findMany({
  where: { effectiveTo: null, employee: { companyId: company.id, deletedAt: null, isActive: true } },
  select: { employeeId: true, employeeTypeId: true },
  orderBy: { employeeId: "asc" },
});
const permEmployees = jobs.filter((j) => j.employeeTypeId === (permType?.id ?? 2)).map((j) => j.employeeId);
console.log(`Permanent-type active employees: ${permEmployees.length}`);

const plan = { proofs: [], rate: null, enrolments: [], claims: [], requests: [] };

// ── 1. TDS proofs (declaration with status pending_hr) ──
const decl = await prisma.tdsInvestmentDeclaration.findFirst({ where: { companyId: company.id, status: "pending_hr" }, include: { proofs: true } });
if (decl && decl.proofs.length === 0) {
  plan.proofs = [
    { declarationId: decl.id, section: "80C", amount: 60000, description: "LIC premium FY 2026-27", status: "pending" },
    { declarationId: decl.id, section: "80C", amount: 60000, description: "PPF contribution FY 2026-27", status: "verified", verifiedByUserId: hrUser?.id ?? null, verifiedAt: new Date() },
    { declarationId: decl.id, section: "80D", amount: 15000, description: "Mediclaim premium (self + family)", status: "pending" },
  ];
}

// ── 2. Petrol per-km rate, enrolments, claims ──
const existingRate = await prisma.benefitRateByEmployeeType.findFirst({ where: { companyId: company.id, code: "PETROL-KM" } });
const existingClaims = await prisma.petrolClaim.count({ where: { companyId: company.id } });
const BIKE = 4, CAR = 8;
if (!existingRate) {
  plan.rate = { companyId: company.id, code: "PETROL-KM", name: "Petrol Allowance — Per Km", employeeTypeId: permType?.id ?? 2, salaryComponentId: 42, calcMode: "PETROL_KM", bikeRatePerKm: BIKE, carRatePerKm: CAR, amount: 0, isActive: true };
}
const petrolEmps = permEmployees.slice(0, 3);
if (existingClaims === 0 && petrolEmps.length === 3) {
  const plans = [
    { emp: petrolEmps[0], vehicle: "BIKE", status: "APPROVED", days: [[2026, 10, 6, 18], [2026, 10, 8, 22], [2026, 10, 13, 15], [2026, 10, 15, 28]], approveAll: true },
    { emp: petrolEmps[1], vehicle: "CAR", status: "PENDING", days: [[2026, 10, 7, 30], [2026, 10, 14, 24], [2026, 10, 21, 36]], approveAll: false },
    { emp: petrolEmps[2], vehicle: "BIKE", status: "PARTIAL", days: [[2026, 10, 9, 20], [2026, 10, 12, 26], [2026, 10, 20, 19], [2026, 10, 22, 33]], approveAll: false },
  ];
  plan.claims = plans.map((p) => {
    const rate = p.vehicle === "CAR" ? CAR : BIKE;
    const entries = p.days.map(([y, m, d, km], i) => {
      let st = "PENDING", approvedKm = 0;
      if (p.status === "APPROVED") { st = "APPROVED"; approvedKm = km; }
      if (p.status === "PARTIAL") { st = i < 2 ? "APPROVED" : "REJECTED"; approvedKm = i < 2 ? km : 0; }
      return { employeeId: p.emp, month: m, year: y, travelDate: utc(y, m, d), vehicleType: p.vehicle, km, ratePerKm: rate, eligibleAmount: money(km * rate), approvedAmount: money(approvedKm * rate), status: st, rejectionReason: st === "REJECTED" ? "Distance not supported by visit log" : null };
    });
    const totalKm = entries.reduce((s, e) => s + e.km, 0);
    const eligible = entries.reduce((s, e) => s + e.eligibleAmount, 0);
    const approved = entries.reduce((s, e) => s + e.approvedAmount, 0);
    return {
      employeeId: p.emp, vehicle: p.vehicle, rate, entries,
      claim: { companyId: company.id, employeeId: p.emp, vehicleType: p.vehicle, ratePerKm: rate, dayCount: entries.length, totalKm, eligibleAmount: money(eligible), approvedAmount: money(approved), status: p.status, remarks: "Client site visits — October 2026", decidedByUserId: p.status === "PENDING" ? null : hrUser?.id ?? null, decidedAt: p.status === "PENDING" ? null : new Date() },
    };
  });
  plan.enrolments = petrolEmps;
}

// ── 3. Benefit requests (petrol allowance, PETROL-PERM, for non-enrolled permanent employees) ──
const permRate = await prisma.benefitRateByEmployeeType.findFirst({ where: { companyId: company.id, code: "PETROL-PERM" } });
const reqCount = await prisma.benefitRequest.count({ where: { companyId: company.id } });
if (permRate && reqCount === 0) {
  const enrolled = new Set((await prisma.employeeBenefit.findMany({ where: { benefitRateId: permRate.id }, select: { employeeId: true } })).map((e) => e.employeeId));
  const cands = permEmployees.filter((id) => !enrolled.has(id) && !petrolEmps.includes(id)).slice(0, 4);
  const texts = ["Daily client-site travel of ~25 km on own bike", "Moved to a field-support role; own vehicle required", "Weekly vendor visits across the city", "Requesting petrol allowance for branch audits"];
  const states = ["PENDING", "PENDING", "APPROVED", "REJECTED"];
  plan.requests = cands.map((employeeId, i) => ({
    companyId: company.id, employeeId, benefitRateId: permRate.id, reason: texts[i], status: states[i],
    decidedAt: states[i] === "PENDING" ? null : new Date(), decidedByUserId: states[i] === "PENDING" ? null : hrUser?.id ?? null,
    decisionRemarks: states[i] === "APPROVED" ? "Approved — field role confirmed" : states[i] === "REJECTED" ? "Role does not require travel" : null,
  }));
}

console.log(`Plan: proofs=${plan.proofs.length}, newRate=${plan.rate ? 1 : 0}, enrolments=${plan.enrolments.length}, claims=${plan.claims.length} (entries ${plan.claims.reduce((s, c) => s + c.entries.length, 0)}), requests=${plan.requests.length}`);
for (const c of plan.claims) console.log(`  claim emp ${c.employeeId} ${c.vehicle} ${c.claim.status}: ${c.claim.totalKm} km, eligible ${c.claim.eligibleAmount}, approved ${c.claim.approvedAmount}`);
if (!WRITE) { console.log("Dry run only — re-run with --write."); await prisma.$disconnect(); process.exit(0); }

if (plan.proofs.length) await prisma.tdsInvestmentProof.createMany({ data: plan.proofs });
let rateId = existingRate?.id;
if (plan.rate) rateId = (await prisma.benefitRateByEmployeeType.create({ data: plan.rate })).id;
if (plan.claims.length) {
  for (const e of plan.enrolments) {
    const has = await prisma.employeeBenefit.findFirst({ where: { employeeId: e, benefitRateId: rateId } });
    if (!has) await prisma.employeeBenefit.create({ data: { employeeId: e, benefitRateId: rateId, isActive: true } });
  }
  for (const c of plan.claims) {
    const claim = await prisma.petrolClaim.create({ data: { ...c.claim, benefitRateId: rateId } });
    await prisma.petrolAllowanceEntry.createMany({ data: c.entries.map((e) => ({ ...e, claimId: claim.id })) });
  }
}
if (plan.requests.length) {
  await prisma.benefitRequest.createMany({ data: plan.requests });
  for (const r of plan.requests.filter((x) => x.status === "APPROVED")) {
    const has = await prisma.employeeBenefit.findFirst({ where: { employeeId: r.employeeId, benefitRateId: r.benefitRateId } });
    if (!has) await prisma.employeeBenefit.create({ data: { employeeId: r.employeeId, benefitRateId: r.benefitRateId, isActive: true } });
  }
}
console.log("Batch 1 applied.");
await prisma.$disconnect();
