/**
 * Phase 1 — Platform & Admin seed for the hrmsdemo DEMO company.
 *
 * Fills: company profile (letterhead/statutory fields), UtilitySettings,
 * MailSettings (from SMTP_* env — password stored AES-256-GCM exactly like
 * src/lib/crypto.ts encryptField), WhatsAppConfig (disabled placeholders),
 * DocumentTemplateFile rows (real PDF under uploads/), a few extra roles
 * (hr-executive, payroll-officer, trainer) with grants cloned from existing
 * roles, and login users for those roles.
 *
 * Demo login password for every seeded user: Demo@12345
 *
 * SAFETY: refuses any DB not named "hrmsdemo". Idempotent — upserts only.
 *   node scripts/seed-demo-phase1-platform.mjs
 */

import { readFileSync, existsSync, copyFileSync, mkdirSync, statSync } from "node:fs";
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
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
}
const getDemoCompany = () => prisma.company.findUnique({ where: { code: "DEMO" } });

// same format as src/lib/crypto.ts: base64(iv[12] || authTag[16] || ciphertext)
function encryptField(value) {
  if (!value) return null;
  const key = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("ENCRYPTION_KEY missing/not 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

async function seedCompanyProfile(companyId) {
  await prisma.company.update({
    where: { id: companyId },
    data: {
      name: "Suki HRMS Demo Pvt. Ltd.",
      description: "Demo tenant for showing the HRMS. No real people.",
      addressLine1: "Plot 42, Demo Tech Park, 100 Feet Road",
      addressLine2: "Taramani",
      city: "Chennai",
      state: "Tamil Nadu",
      pincode: "600113",
      phone: "+91-44-4000-2026",
      email: "hr@demo-hrms.test",
      address: "Suki HRMS Demo Pvt. Ltd.\nPlot 42, Demo Tech Park, 100 Feet Road\nTaramani, Chennai — 600113\nTamil Nadu, India",
      factoryRegNo: "DEMO-F-2026-001",
    },
  });
  console.log("company profile: letterhead + statutory fields set");
}

async function seedSettings(companyId) {
  await prisma.utilitySettings.upsert({
    where: { companyId },
    update: {},
    create: { companyId, financialYearStartMonth: 4, dateFormat: "DD-MM-YYYY", currencyCode: "INR", defaultCountryCode: "+91", decimalPlaces: 2, weekOffDay: 0 },
  });
  await prisma.whatsAppConfig.upsert({
    where: { companyId },
    update: {},
    create: { companyId, provider: "NONE", displayName: "Suki HRMS Demo", businessPhoneNumber: "+910000000000", isActive: false },
  });

  const fromRaw = process.env.SMTP_FROM ?? "";
  const m = fromRaw.match(/^(.*?)\s*<([^>]+)>/);
  const fromName = m ? m[1].trim() : "Suki HRMS Demo";
  const fromAddress = m ? m[2].trim() : process.env.SMTP_USER || fromRaw;
  await prisma.mailSettings.upsert({
    where: { companyId },
    update: {
      provider: "SMTP",
      fromName,
      fromAddress,
      smtpHost: process.env.SMTP_HOST,
      smtpPort: parseInt(process.env.SMTP_PORT ?? "587"),
      smtpSecure: process.env.SMTP_SECURE === "true",
      smtpUser: process.env.SMTP_USER,
      smtpPasswordEnc: encryptField(process.env.SMTP_PASSWORD),
      isActive: true,
    },
    create: {
      companyId,
      provider: "SMTP",
      fromName,
      fromAddress,
      smtpHost: process.env.SMTP_HOST,
      smtpPort: parseInt(process.env.SMTP_PORT ?? "587"),
      smtpSecure: process.env.SMTP_SECURE === "true",
      smtpUser: process.env.SMTP_USER,
      smtpPasswordEnc: encryptField(process.env.SMTP_PASSWORD),
      isActive: true,
    },
  });
  console.log("utilitySettings / whatsAppConfig / mailSettings: upserted (SMTP from env, password encrypted)");
}

/** Minimal letterhead skeleton PDF — header band + footer line, one page. */
async function skeletonPdf(title, footer) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  page.drawRectangle({ x: 0, y: 782, width: 595, height: 60, color: rgb(0.09, 0.25, 0.45) });
  page.drawText("Suki HRMS Demo Pvt. Ltd.", { x: 40, y: 815, size: 16, font: bold, color: rgb(1, 1, 1) });
  page.drawText(title, { x: 40, y: 795, size: 10, font: reg, color: rgb(0.85, 0.9, 0.95) });
  page.drawText("Demo Tech Park, 100 Feet Road, Taramani, Chennai — 600113", { x: 40, y: 770, size: 8, font: reg, color: rgb(0.4, 0.4, 0.4) });
  page.drawLine({ start: { x: 40, y: 90 }, end: { x: 555, y: 90 }, thickness: 0.5, color: rgb(0.7, 0.7, 0.7) });
  page.drawText(footer, { x: 40, y: 70, size: 9, font: reg, color: rgb(0.35, 0.35, 0.35) });
  page.drawText("Authorised Signatory", { x: 430, y: 50, size: 9, font: bold, color: rgb(0.2, 0.2, 0.2) });
  return Buffer.from(await doc.save());
}

async function seedDocTemplates(companyId) {
  const dir = path.join(ROOT, "uploads", "document-templates");
  mkdirSync(dir, { recursive: true });
  const defs = [
    {
      docType: "PAYSLIP",
      file: "demo-payslip-template.pdf",
      make: async () => {
        const src = path.join(ROOT, "SUKI-Payslip-Fillable.pdf");
        return existsSync(src) ? readFileSync(src) : skeletonPdf("Monthly Payslip", "This is a system generated payslip.");
      },
      hasFormFields: existsSync(path.join(ROOT, "SUKI-Payslip-Fillable.pdf")),
      desc: "Demo payslip template (fillable AcroForm when the bundled Suki sample is used)",
    },
    { docType: "FNF_STATEMENT", file: "demo-fnf-statement.pdf", make: () => skeletonPdf("Full & Final Settlement Statement", "Generated by HRMS — Full & Final Settlement"), hasFormFields: false, desc: "Demo F&F letterhead skeleton" },
    { docType: "NO_DUE_FORM", file: "demo-no-due-form.pdf", make: () => skeletonPdf("No Due / Clearance Form", "All departments must sign before release"), hasFormFields: false, desc: "Demo no-due letterhead skeleton" },
    { docType: "VISITOR_PASS", file: "demo-visitor-pass.pdf", make: () => skeletonPdf("Visitor Pass", "Surrender this pass at the gate on exit"), hasFormFields: false, desc: "Demo visitor badge skeleton" },
    { docType: "GATE_PASS", file: "demo-gate-pass.pdf", make: () => skeletonPdf("Material Gate Pass", "Returnable / Non-returnable — security copy"), hasFormFields: false, desc: "Demo gate pass skeleton" },
  ];
  for (const d of defs) {
    const exists = await prisma.documentTemplateFile.findFirst({ where: { companyId, docType: d.docType, isActive: true } });
    if (exists) continue;
    const buf = await d.make();
    const relPath = `document-templates/${d.file}`;
    copyFileSync.length; // no-op guard
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path.join(dir, d.file), buf);
    await prisma.documentTemplateFile.create({
      data: {
        companyId,
        docType: d.docType,
        versionNo: 1,
        fileName: d.file,
        filePath: relPath,
        fileSizeBytes: statSync(path.join(dir, d.file)).size,
        hasFormFields: d.hasFormFields,
        isActive: true,
        description: d.desc,
      },
    });
    console.log(`document template: ${d.docType} -> uploads/${relPath}`);
  }
}

async function seedRolesAndUsers(companyId) {
  const hrAdmin = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "hr-admin" } } });
  const hrAdminGrants = hrAdmin
    ? await prisma.rolePermission.findMany({ where: { roleId: hrAdmin.id }, select: { permissionId: true } })
    : [];
  const permByCode = async (code) => prisma.permission.findUnique({ where: { code } });

  // hr-executive: everything hr-admin holds (demo breadth).
  const hrExec = await prisma.role.upsert({
    where: { companyId_code: { companyId, code: "hr-executive" } },
    update: { name: "HR Executive" },
    create: { companyId, code: "hr-executive", name: "HR Executive", description: "Day-to-day HR operations — mirrors HR Admin grants" },
  });
  for (const g of hrAdminGrants) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: hrExec.id, permissionId: g.permissionId } },
      update: {},
      create: { roleId: hrExec.id, permissionId: g.permissionId },
    });
  }

  // payroll-officer: payroll.* plus the masters/workforce/employee views it needs.
  const payrollRole = await prisma.role.upsert({
    where: { companyId_code: { companyId, code: "payroll-officer" } },
    update: { name: "Payroll Officer" },
    create: { companyId, code: "payroll-officer", name: "Payroll Officer", description: "Payroll processing, statutory, loans and arrears" },
  });
  const wanted = await prisma.permission.findMany({
    where: {
      OR: [
        { code: { startsWith: "payroll." } },
        { code: { startsWith: "masters." } },
        { code: { in: ["employee.view", "employee.list", "workforce.attendance.view", "workforce.attendance.edit"] } },
      ],
    },
  });
  for (const perm of wanted) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: payrollRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: payrollRole.id, permissionId: perm.id },
    });
  }

  // trainer: plain employee-level access (ESS + learning views live there).
  const trainerRole = await prisma.role.upsert({
    where: { companyId_code: { companyId, code: "trainer" } },
    update: { name: "Trainer" },
    create: { companyId, code: "trainer", name: "Trainer", description: "Learning programs, nominations and assessments" },
  });
  const empRole = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "Emp" } } });
  if (empRole) {
    for (const g of await prisma.rolePermission.findMany({ where: { roleId: empRole.id }, select: { permissionId: true } })) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: trainerRole.id, permissionId: g.permissionId } },
        update: {},
        create: { roleId: trainerRole.id, permissionId: g.permissionId },
      });
    }
  }
  console.log("roles: hr-executive / payroll-officer / trainer upserted with grants");

  const passwordHash = await bcrypt.hash(DEMO_LOGIN_PASSWORD, 10);
  const logins = [
    { email: "payroll@demo-hrms.test", role: payrollRole },
    { email: "hrexec@demo-hrms.test", role: hrExec },
    { email: "trainer@demo-hrms.test", role: trainerRole },
  ];
  const securityRole = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "security" } } });
  if (securityRole) logins.push({ email: "security@demo-hrms.test", role: securityRole });
  for (const l of logins) {
    await prisma.user.upsert({
      where: { email: l.email },
      update: { roleId: l.role.id, companyId },
      create: { email: l.email, passwordHash, companyId, roleId: l.role.id },
    });
    console.log(`login: ${l.email}`);
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await getDemoCompany();
  if (!company) throw new Error('no company code "DEMO"');
  console.log(`Phase 1 seed -> company ${company.code} (id ${company.id})`);
  await seedCompanyProfile(company.id);
  await seedSettings(company.id);
  await seedDocTemplates(company.id);
  await seedRolesAndUsers(company.id);
  console.log("Phase 1 done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
