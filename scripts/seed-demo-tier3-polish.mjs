/**
 * Tier 3 polish — org completeness masters that nothing strictly blocks on,
 * but make the demo look like a real company instead of a bare minimum:
 * Cost Centres, Sub-Departments, Projects, Document Types, Announcements,
 * and a couple of JD Master (Job Description) records.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — upserts by unique code, or skips if any row of
 * that type already exists for DEMO.
 *
 *   node scripts/seed-demo-tier3-polish.mjs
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

async function seedCostCentres(companyId, dept) {
  const defs = [
    { code: "CC-ADMIN", name: "Administration" },
    { code: "CC-SALES", name: "Sales & Marketing" },
    { code: "CC-OPS", name: "Operations" },
  ];
  for (const d of defs) {
    await prisma.costCentre.upsert({
      where: { companyId_code: { companyId, code: d.code } },
      update: { name: d.name },
      create: { companyId, code: d.code, name: d.name, departmentId: dept?.id ?? null },
    });
  }
  console.log(`Seeded ${defs.length} CostCentre rows.`);
}

async function seedSubDepartments(depts) {
  const existing = await prisma.subDepartment.count({ where: { departmentId: { in: depts.map((d) => d.id) } } });
  if (existing > 0) return console.log("SubDepartment rows already exist for these departments — skipping.");
  for (const dept of depts.slice(0, 2)) {
    for (const [i, name] of ["Domestic", "International"].entries()) {
      await prisma.subDepartment.create({ data: { departmentId: dept.id, code: `${dept.code}-00${i + 1}`, name: `${dept.name} - ${name}` } });
    }
  }
  console.log(`Seeded sub-departments for ${Math.min(2, depts.length)} departments.`);
}

async function seedProjects(companyId) {
  const defs = [
    { code: "PRJ-ALPHA", name: "Project Alpha", clientName: "Acme Manufacturing" },
    { code: "PRJ-BETA", name: "Project Beta", clientName: "Beta Industries" },
    { code: "PRJ-INTERNAL", name: "Internal Tools", clientName: null },
  ];
  for (const d of defs) {
    await prisma.project.upsert({
      where: { companyId_code: { companyId, code: d.code } },
      update: { name: d.name },
      create: { companyId, ...d },
    });
  }
  console.log(`Seeded ${defs.length} Project rows.`);
}

async function seedDocumentTypes() {
  const existing = await prisma.documentType.count({ where: { documentCode: { in: ["AADHAAR", "PAN", "RESUME", "OFFER_LETTER"] } } });
  if (existing > 0) return console.log("DocumentType rows already exist — skipping.");
  const defs = [
    { documentCode: "AADHAAR", documentName: "Aadhaar Card", category: "Identity", mandatory: true },
    { documentCode: "PAN", documentName: "PAN Card", category: "Identity", mandatory: true },
    { documentCode: "RESUME", documentName: "Resume / CV", category: "Employment", mandatory: true },
    { documentCode: "OFFER_LETTER", documentName: "Offer Letter", category: "Employment", mandatory: false },
  ];
  for (const d of defs) await prisma.documentType.create({ data: d });
  console.log(`Seeded ${defs.length} DocumentType rows.`);
}

async function seedAnnouncements(companyId) {
  const existing = await prisma.announcement.count({ where: { companyId } });
  if (existing > 0) return console.log("Announcement rows already exist — skipping.");
  const defs = [
    { title: "Welcome to Suki HRMS Demo", body: "This is a demo environment for testing — feel free to explore every module.", category: "GENERAL", priority: "NORMAL" },
    { title: "Office Holiday Calendar Published", body: "The 2026-27 holiday calendar is now available under Workforce > Holidays.", category: "CIRCULAR", priority: "IMPORTANT" },
  ];
  for (const d of defs) {
    await prisma.announcement.create({ data: { companyId, ...d, status: "PUBLISHED", publishedAt: new Date() } });
  }
  console.log(`Seeded ${defs.length} Announcement rows (published).`);
}

async function seedJobDescriptions(dept, designation, adminUserId) {
  const existing = await prisma.jobDescription.count({ where: { jdCode: { startsWith: "JD-DEMO" } } });
  if (existing > 0) return console.log("JobDescription rows already exist — skipping.");
  const defs = [
    { jdCode: "JD-DEMO-001", title: "Sales Executive", description: "Drive sales growth and manage client relationships.", status: "Active" },
    { jdCode: "JD-DEMO-002", title: "Quality Engineer", description: "Ensure product quality through inspection and process audits.", status: "Active" },
  ];
  for (const d of defs) {
    await prisma.jobDescription.create({ data: { ...d, departmentId: dept.id, designationId: designation.id, createdByUserId: adminUserId } });
  }
  console.log(`Seeded ${defs.length} JobDescription (JD Master) rows.`);
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  const depts = await prisma.department.findMany({ where: { code: { in: ["20", "30", "40", "50", "60", "300"] } } });
  const designation = await prisma.designation.findFirst({ where: { code: "106" } });

  await seedCostCentres(company.id, depts[0]);
  await seedSubDepartments(depts);
  await seedProjects(company.id);
  await seedDocumentTypes();
  await seedAnnouncements(company.id);
  await seedJobDescriptions(depts[0], designation, admin?.id ?? null);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
