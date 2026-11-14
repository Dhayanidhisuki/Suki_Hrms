/**
 * Step 3 of the Neo Heights data onboarding — PersonalDetails,
 * EmployeeContactDetails, EmployeeBankDetail, EmployeeKyc.
 *
 * Source: same export as step 2 (neo_employees.json). PAN/Aadhaar are
 * AES-256-GCM encrypted before storage (ENCRYPTION_KEY), same as
 * scripts/seed-demo-phase4-employees.mjs. Fields the old ERP didn't have
 * are left null — nothing here is fabricated. Idempotent (upsert by
 * employeeId) — safe to re-run.
 *
 *   node scripts/seed-neo-heights-personal-bank-kyc.mjs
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
const prisma = new PrismaClient();

const DATA_FILE =
  "/private/tmp/claude-501/-Users-sukimacbook01--claude-spares-spare-a65LnA/d5b35d72-7bc8-4417-8075-14081a51d6bd/scratchpad/neo_employees.json";

async function assertDatabase(expected) {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== expected) {
    console.error(`REFUSING TO RUN: connected to "${db}", not "${expected}".`);
    process.exit(1);
  }
}

function encryptField(value) {
  if (!value) return null;
  const key = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY missing/not 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

function parseDMY(s) {
  if (!s) return null;
  const [d, m, y] = s.split("-").map(Number);
  if (!d || !m || !y) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

function normAccountType(payMode, bankName) {
  // Never seen in the extract (0/369) — don't fabricate. Only a weak
  // default when we at least know salary goes via bank.
  return null;
}

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });
  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  console.log(`Loaded ${rows.length} employee rows from export.`);

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    select: { id: true, employeeCode: true },
  });
  const empByCode = new Map(employees.map((e) => [e.employeeCode, e.id]));

  let personal = 0,
    contact = 0,
    bank = 0,
    kyc = 0,
    missingEmp = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const employeeId = empByCode.get(empCode);
    if (!employeeId) {
      missingEmp++;
      continue;
    }

    const dob = parseDMY(r["DOB (DD-MM-YYYY)"]);
    const gender = r["Gender"] || null;
    const bloodGroup = r["Blood group"] || null;
    const maritalStatus = r["Marital status"] || null;
    const personalEmail = r["Personal email"] || null;

    if (dob || gender || bloodGroup || maritalStatus || personalEmail) {
      await prisma.personalDetails.upsert({
        where: { employeeId },
        update: { dateOfBirth: dob, gender, bloodGroup, maritalStatus, personalEmail },
        create: { employeeId, dateOfBirth: dob, gender, bloodGroup, maritalStatus, personalEmail },
      });
      personal++;
    }

    const permanentAddress = r["Permanent address"] || null;
    const mobile = r["Mobile"] || null;
    if (permanentAddress || mobile) {
      await prisma.employeeContactDetails.upsert({
        where: { employeeId },
        update: {
          permanentAddressLine1: permanentAddress ? permanentAddress.slice(0, 200) : null,
          permanentMobile: mobile,
        },
        create: {
          employeeId,
          permanentAddressLine1: permanentAddress ? permanentAddress.slice(0, 200) : null,
          permanentMobile: mobile,
        },
      });
      contact++;
    }

    const bankName = r["Bank name"] || null;
    const branchName = r["Branch"] || null;
    const accountNumber = r["Account no"] ? String(r["Account no"]) : null;
    const ifscCode = r["IFSC"] || null;
    if (bankName || accountNumber || ifscCode) {
      await prisma.employeeBankDetail.upsert({
        where: { employeeId },
        update: { bankName, branchName, accountNumber, ifscCode, accountType: normAccountType() },
        create: { employeeId, bankName, branchName, accountNumber, ifscCode, accountType: normAccountType() },
      });
      bank++;
    }

    const pan = r["PAN"] || null;
    const aadhaar = r["Aadhaar"] || null;
    const uan = r["UAN"] ? String(r["UAN"]) : null;
    const esiNumber = r["ESI no"] ? String(r["ESI no"]) : null;
    const pfNumber = r["PF no"] ? String(r["PF no"]) : null;
    if (pan || aadhaar || uan || esiNumber || pfNumber) {
      await prisma.employeeKyc.upsert({
        where: { employeeId },
        update: {
          pfNumber,
          uanNumber: uan,
          esiNumber,
          panNumberEnc: encryptField(pan),
          aadhaarNumberEnc: encryptField(aadhaar),
        },
        create: {
          employeeId,
          pfNumber,
          uanNumber: uan,
          esiNumber,
          panNumberEnc: encryptField(pan),
          aadhaarNumberEnc: encryptField(aadhaar),
        },
      });
      kyc++;
    }
  }

  console.log(`\nPersonalDetails: ${personal}`);
  console.log(`ContactDetails: ${contact}`);
  console.log(`BankDetail: ${bank}`);
  console.log(`Kyc: ${kyc}`);
  if (missingEmp) console.log(`Employee not found for ${missingEmp} rows (unexpected)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
