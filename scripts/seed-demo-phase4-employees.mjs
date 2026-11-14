/**
 * Phase 4 — completes the 20 featured employees (DEMO001..DEMO020).
 *
 * - Reporting tree: DEMO001 (MD) <- dept heads {002,005,009,013,017} <- staff.
 *   EmployeeReportingHistory is handled by scripts/backfill-reporting-history.mjs.
 * - Profile depth for the 14 employees tier4 skipped: KYC (PAN/Aadhaar
 *   AES-256-GCM like src/lib/crypto.ts), bank, education, experience,
 *   dependent, passport, a couple more asset allocations.
 * - A login user per featured employee: <code>@demo-hrms.test / Demo@12345,
 *   dept heads get the Rep-Emp role, staff get Emp.
 *
 * SAFETY: refuses any DB not named "hrmsdemo". Idempotent — every write is
 * guarded by an existence check.   node scripts/seed-demo-phase4-employees.mjs
 */

import { readFileSync } from "node:fs";
import { randomBytes, createCipheriv } from "node:crypto";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const bcrypt = (await import("bcryptjs")).default;
const prisma = new PrismaClient();

const DEMO_LOGIN_PASSWORD = "Demo@12345";

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}
function encryptField(value) {
  const key = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY missing/not 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  const companyId = company.id;
  const FEATURED = Array.from({ length: 20 }, (_, i) => `DEMO${String(i + 1).padStart(3, "0")}`);
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, employeeCode: { in: FEATURED } },
    orderBy: { employeeCode: "asc" },
  });
  const byCode = new Map(employees.map((e) => [e.employeeCode, e]));

  // ── reporting tree: MD=1 <- heads {2,5,9,13,17} <- their dept staff ────────
  const HEADS = { DEMO002: "DEMO001", DEMO005: "DEMO001", DEMO009: "DEMO001", DEMO013: "DEMO001", DEMO017: "DEMO001" };
  const STAFF_UNDER = { DEMO003: "DEMO002", DEMO004: "DEMO002" }; // dept-1 staff under their head
  for (const [code, mgrCode] of Object.entries({ ...HEADS, ...STAFF_UNDER })) {
    const e = byCode.get(code);
    const mgr = byCode.get(mgrCode);
    if (!e || !mgr || e.reportingManagerId === mgr.id) continue;
    await prisma.employee.update({ where: { id: e.id }, data: { reportingManagerId: mgr.id } });
    console.log(`tree: ${code} -> ${mgrCode}`);
  }
  // ensure MD has no manager
  const md = byCode.get("DEMO001");
  if (md.reportingManagerId !== null) {
    await prisma.employee.update({ where: { id: md.id }, data: { reportingManagerId: null } });
    console.log("tree: DEMO001 is root");
  }

  // ── profile depth for featured employees that lack it ─────────────────────
  const FIRST = ["Deepa", "Ramesh", "Anitha", "Senthil", "Kavitha", "Prakash", "Meena", "Vijay", "Revathi", "Ganesh", "Nithya", "Bala", "Pooja", "Mohan"];
  const BANKS = ["HDFC Bank", "ICICI Bank", "State Bank of India", "Axis Bank", "Kotak Mahindra"];
  let n = 0;
  for (const e of employees) {
    const i = n++;
    const hasKyc = await prisma.employeeKyc.findFirst({ where: { employeeId: e.id } });
    if (hasKyc) continue;
    const seq = 100 + e.id;
    await prisma.employeeKyc.create({
      data: {
        employeeId: e.id,
        pfNumber: `PF${2000 + seq}`,
        uanNumber: `UAN${200000000 + seq}`,
        panNumberEnc: encryptField(`DEMO${String(1000 + seq).slice(0, 4)}F`),
        aadhaarNumberEnc: encryptField(`${800000000000 + seq}`),
        verificationStatus: i % 2 ? "pending" : "verified",
      },
    });
    await prisma.employeeBankDetail.upsert({
      where: { employeeId: e.id },
      update: {},
      create: {
        employeeId: e.id,
        bankName: BANKS[i % BANKS.length],
        branchName: i % 2 ? "Chennai Velachery" : "Chennai Taramani",
        accountNumber: `${40000000000 + seq}`,
        ifscCode: i % 2 ? "ICIC0000444" : "HDFC0001234",
        accountType: "savings",
      },
    });
    await prisma.employeeEducation.create({
      data: { employeeId: e.id, qualification: i % 3 ? "B.Sc." : "B.E.", institution: i % 3 ? "Madras University" : "Anna University", yearOfPassing: 2015 + (i % 8), percentage: 65 + (i % 20) },
    });
    await prisma.employeeExperience.create({
      data: { employeeId: e.id, companyName: FIRST[i % FIRST.length] + " Industries Pvt Ltd", designation: i % 2 ? "Executive" : "Associate", fromDate: new Date("2017-06-01"), toDate: new Date("2021-12-31") },
    });
    await prisma.employeeDependent.create({ data: { employeeId: e.id, name: `Dependent of ${e.employeeCode}`, relationship: i % 2 ? "spouse" : "parent" } });
    await prisma.employeePassport.create({ data: { employeeId: e.id, passportNumber: `T${2000000 + seq}`, countryOfIssue: "India", verificationStatus: "verified" } });
    console.log(`profile depth: ${e.employeeCode}`);
  }

  // a few more asset allocations for depth
  const assets = await prisma.assetMaster.findMany({ where: { code: { in: ["LAPTOP", "MOBILE", "ID_CARD"] } } });
  for (const [i, e] of employees.slice(6, 12).entries()) {
    const has = await prisma.employeeAssetAllocation.findFirst({ where: { employeeId: e.id } });
    if (has || !assets.length) continue;
    await prisma.employeeAssetAllocation.create({
      data: { employeeId: e.id, assetMasterId: assets[i % assets.length].id, serialNumber: `SN-${2000 + e.id}`, assetValue: 38000 },
    });
    console.log(`asset: ${e.employeeCode} <- ${assets[i % assets.length].code}`);
  }

  // ── a login per featured employee ──────────────────────────────────────────
  const empRole = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "Emp" } } });
  const repRole = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "Rep-Emp" } } });
  const HEAD_CODES = new Set(Object.keys(HEADS));
  const passwordHash = await bcrypt.hash(DEMO_LOGIN_PASSWORD, 10);
  for (const e of employees) {
    if (e.userId) continue;
    const email = `${e.employeeCode.toLowerCase()}@demo-hrms.test`;
    const role = HEAD_CODES.has(e.employeeCode) ? (repRole ?? empRole) : empRole;
    const user = await prisma.user.upsert({
      where: { email },
      update: { companyId, roleId: role?.id ?? null, loginId: e.employeeCode },
      create: { email, passwordHash, companyId, roleId: role?.id ?? null, loginId: e.employeeCode },
    });
    await prisma.employee.update({ where: { id: e.id }, data: { userId: user.id } });
    console.log(`login: ${email} (${HEAD_CODES.has(e.employeeCode) ? "Rep-Emp" : "Emp"})`);
  }

  console.log("Phase 4 done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
