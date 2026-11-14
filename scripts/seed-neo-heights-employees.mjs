/**
 * Step 2 of the Neo Heights data onboarding — core Employee + JobInfo rows.
 *
 * Source: Neo Heights.zip Phase 1 workbook, "Employee details" sheet,
 * extracted read-only from ERPDB_NEO_HEIGHTS (2026-11-05), pre-exported to
 * JSON at DATA_FILE below (one-off migration — not committed, run once).
 *
 * Skips any employee missing Department, Designation, or Join date (can't
 * create a valid JobInfo without them) — these are logged, not fabricated.
 * Reporting manager links are resolved in a second pass after all employees
 * exist. Idempotent on employeeCode — safe to re-run.
 *
 *   node scripts/seed-neo-heights-employees.mjs
 */

import { readFileSync } from "node:fs";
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

function parseDMY(s) {
  if (!s) return null;
  const [d, m, y] = s.split("-").map(Number);
  if (!d || !m || !y) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

async function main() {
  await assertDatabase("neohrms");

  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });
  const unit = await prisma.unit.findUniqueOrThrow({ where: { companyId_code: { companyId: company.id, code: "NHB" } } });

  const departments = await prisma.department.findMany();
  const designations = await prisma.designation.findMany();
  const employeeTypes = await prisma.employeeType.findMany();
  const categories = await prisma.category.findMany();
  const deptByName = new Map(departments.map((d) => [d.name, d.id]));
  const desigByName = new Map(designations.map((d) => [d.name, d.id]));
  const typeByName = new Map(employeeTypes.map((t) => [t.name, t.id]));
  const catByName = new Map(categories.map((c) => [c.name, c.id]));
  const defaultTypeId = typeByName.get("Permanent");
  const defaultCategoryId = catByName.get("Employee");

  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  console.log(`Loaded ${rows.length} employee rows from export.`);

  const skipped = [];
  let created = 0;
  let jobInfoCreated = 0;
  let jobInfoSkipped = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const name = (r["Employee name"] || "").trim();
    if (!empCode || !name) {
      skipped.push({ empCode, reason: "missing code or name" });
      continue;
    }

    const employee = await prisma.employee.upsert({
      where: { companyId_employeeCode: { companyId: company.id, employeeCode: empCode } },
      update: {},
      create: {
        companyId: company.id,
        employeeCode: empCode,
        firstName: name,
        lastName: "",
        title: r["Title"] ? String(r["Title"]).slice(0, 10) : null,
        fatherName: r["Father's name"] || null,
        officeEmail: r["Official email"] || null,
        status: "active",
      },
    });
    created++;

    const deptId = deptByName.get(r["Department"]);
    const desigId = desigByName.get(r["Designation"]);
    const joinDate = parseDMY(r["Join date"]);
    if (!deptId || !desigId || !joinDate) {
      jobInfoSkipped++;
      skipped.push({
        empCode,
        reason: `JobInfo skipped — missing ${!deptId ? "department " : ""}${!desigId ? "designation " : ""}${!joinDate ? "join date" : ""}`.trim(),
      });
      continue;
    }

    const employeeTypeId = typeByName.get(r["Type"]) ?? defaultTypeId;
    const wageTypeRaw = (r["Wage type"] || "Monthly").toLowerCase();
    const payModeRaw = r["Pay mode"] ? r["Pay mode"].toLowerCase() : null;

    const existingJobInfo = await prisma.jobInfo.findFirst({ where: { employeeId: employee.id } });
    if (!existingJobInfo) {
      await prisma.jobInfo.create({
        data: {
          employeeId: employee.id,
          departmentId: deptId,
          designationId: desigId,
          employeeTypeId,
          categoryId: defaultCategoryId,
          unitId: unit.id,
          joinDate,
          effectiveFrom: joinDate,
          wageType: wageTypeRaw,
          paymentMode: payModeRaw,
          officialEmail: r["Official email"] || null,
        },
      });
      jobInfoCreated++;
    }
  }

  // ── second pass: reporting manager links ──────────────────────────────────
  const empByCode = new Map(
    (await prisma.employee.findMany({ where: { companyId: company.id }, select: { id: true, employeeCode: true } })).map(
      (e) => [e.employeeCode, e.id]
    )
  );
  let mgrLinked = 0;
  let mgrSkipped = 0;
  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const mgrCode = r["Reporting mgr code"] ? String(r["Reporting mgr code"]).trim() : null;
    if (!mgrCode) continue;
    const empId = empByCode.get(empCode);
    const mgrId = empByCode.get(mgrCode);
    if (!empId || !mgrId || empId === mgrId) {
      if (mgrCode) mgrSkipped++;
      continue;
    }
    await prisma.employee.update({ where: { id: empId }, data: { reportingManagerId: mgrId } });
    mgrLinked++;
  }

  console.log(`\nEmployees upserted: ${created}`);
  console.log(`JobInfo created: ${jobInfoCreated}, skipped (missing dept/designation/join date): ${jobInfoSkipped}`);
  console.log(`Reporting manager links: ${mgrLinked} linked, ${mgrSkipped} skipped (code not resolvable)`);
  if (skipped.length) {
    console.log(`\n${skipped.length} issues logged:`);
    for (const s of skipped) console.log(`  ${s.empCode}: ${s.reason}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
