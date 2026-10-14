/**
 * One-off: gives every visitor type the existing purposes so the pass form's
 * Purpose dropdown isn't empty when purposes become per-type.
 *
 * Copies the active global `visitor_purpose` entries (minus anything matching
 * --skip, default "SPAM,TESTING" — test entries) onto every active visitor type
 * of every company. Existing rows are left alone, so it is safe to re-run.
 * The admin then trims/edits per type at Visitor → Directory.
 *
 *   node scripts/seed-type-purposes.mjs            → dry run
 *   node scripts/seed-type-purposes.mjs --apply
 *   node scripts/seed-type-purposes.mjs --apply --skip "SPAM,TESTING,OTHER"
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const si = args.indexOf("--skip");
const skip = new Set((si >= 0 ? args[si + 1] : "SPAM,TESTING").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean));

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const purposes = (await prisma.dropdownMaster.findMany({
    where: { category: "visitor_purpose", isActive: true, deletedAt: null },
    orderBy: { sortOrder: "asc" },
    select: { label: true, value: true },
  })).filter((p) => !skip.has(p.value.toUpperCase()) && !skip.has(p.label.toUpperCase()));
  const types = await prisma.dropdownMaster.findMany({
    where: { category: "visitor_type", isActive: true, deletedAt: null },
    select: { value: true },
  });
  const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, code: true } });

  console.log(`Purposes to copy (${purposes.length}): ${purposes.map((p) => p.label).join(", ")}`);
  console.log(`Skipping: ${[...skip].join(", ")}`);
  console.log(`Visitor types: ${types.map((t) => t.value).join(", ")}`);

  let created = 0;
  for (const c of companies) {
    for (const t of types) {
      for (const p of purposes) {
        const where = { companyId_visitorType_value: { companyId: c.id, visitorType: t.value, value: p.value } };
        if (await prisma.visitorTypePurpose.findUnique({ where })) continue;
        created++;
        if (apply) await prisma.visitorTypePurpose.create({ data: { companyId: c.id, visitorType: t.value, label: p.label, value: p.value } });
      }
    }
  }
  console.log(apply ? `Created ${created} rows.` : `Dry run — would create ${created} rows. Pass --apply.`);
} finally {
  await prisma.$disconnect();
}
