/**
 * Seed the two KUN bank file formats as BankFileTemplate rows (idempotent
 * upsert by company+code):
 *
 *   node scripts/seed-bank-templates.mjs [companyId]
 *
 * Layouts from the client samples (hr brd/21.04.2026/FINANCE_REPORTS_RELATED_TO_HRMS/):
 *   01_SALARY-FORMAT-KOTAK.xls       — Client_Code KUNAEROS, Product SALPAY, IFT
 *   02_SALARY-FORMAT-OTHERBANK.xls   — same, Payment_Type NEFT
 *
 * Client_Code / Product_Code / Payment_Type / Bank_Code_Indicator are
 * constants; Dr_Ac_No (the company debit account) and Payment Ref No must be
 * edited per company on Masters > Bank File Templates before first upload —
 * they default to the sample's reference values as placeholders.
 *
 * Leaves ALL companies untouched unless an id is passed; defaults to every
 * active company (same convention as seed-lifecycle-workflow.mjs).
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

const argId = Number(process.argv[2]);
const companies = argId
  ? await prisma.company.findMany({ where: { id: argId }, select: { id: true, code: true } })
  : await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, code: true } });

// The sample's column order. `value` = constant columns; `field` = values the
// bank-file generator emits per employee row.
const columns = [
  { field: "clientCode", label: "Client_Code", value: "KUNAEROS" },
  { field: "productCode", label: "Product_Code", value: "SALPAY" },
  { field: "paymentType", label: "Payment_Type", value: "__PAYMENT_TYPE__" },
  { field: "paymentRefNo", label: "Payment Ref No", value: "" },
  { field: "paymentDate", label: "Payment_Date", value: "" },
  { field: "drAcNo", label: "Dr_Ac_No", value: "425044010070" },
  { field: "netSalary", label: "Amount" },
  { field: "bankCodeIndicator", label: "Bank_Code_Indicator", value: "M" },
  { field: "employeeName", label: "Beneficiary_Name" },
  { field: "ifscCode", label: "Beneficiary_IFSC" },
  { field: "accountNumber", label: "Beneficiary_Ac_No" },
];

const TEMPLATES = [
  { code: "KOTAK-IFT", name: "Kotak Salary Upload (IFT)", bankName: "Kotak Mahindra Bank", paymentType: "IFT" },
  { code: "OTHERBANK-NEFT", name: "Other Bank Salary Upload (NEFT)", bankName: "Other Banks (NEFT)", paymentType: "NEFT" },
];

try {
  for (const company of companies) {
    for (const t of TEMPLATES) {
      const columnMapping = JSON.stringify(
        columns.map((c) => (c.value === "__PAYMENT_TYPE__" ? { ...c, value: t.paymentType } : c))
      );
      const template = await prisma.bankFileTemplate.upsert({
        where: { companyId_code: { companyId: company.id, code: t.code } },
        update: { name: t.name, bankName: t.bankName, fileFormat: "CSV", delimiter: ",", headerRow: true, columnMapping, isActive: true },
        create: {
          companyId: company.id, code: t.code, name: t.name, bankName: t.bankName,
          fileFormat: "CSV", delimiter: ",", headerRow: true, columnMapping, isActive: true,
        },
      });
      console.log(`${company.code}: ${t.code} → id ${template.id}`);
    }
  }
  console.log("Done.");
} finally {
  await prisma.$disconnect();
}
