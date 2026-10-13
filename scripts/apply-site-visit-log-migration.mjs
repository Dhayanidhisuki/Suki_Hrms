/**
 * Creates the SiteVisitLog table in the live database.
 * Idempotent — checks for table existence first.
 *
 *   node scripts/apply-site-visit-log-migration.mjs            → dry run
 *   node scripts/apply-site-visit-log-migration.mjs --apply    → execute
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

const statements = [
  `CREATE TABLE [SiteVisitLog] (
    [id]           INT            NOT NULL IDENTITY(1,1),
    [companyId]    INT            NOT NULL,
    [employeeId]   INT            NOT NULL,
    [siteId]       INT            NOT NULL,
    [purpose]      NVARCHAR(300)  NOT NULL,
    [outcome]      NVARCHAR(500)  NULL,
    [status]       NVARCHAR(20)   NOT NULL DEFAULT 'CHECKED_IN',
    [checkInTime]  DATETIME2      NOT NULL DEFAULT GETDATE(),
    [checkInLat]   DECIMAL(9,6)   NOT NULL,
    [checkInLon]   DECIMAL(9,6)   NOT NULL,
    [checkOutTime] DATETIME2      NULL,
    [checkOutLat]  DECIMAL(9,6)   NULL,
    [checkOutLon]  DECIMAL(9,6)   NULL,
    [createdAt]    DATETIME2      NOT NULL DEFAULT GETDATE(),
    [updatedAt]    DATETIME2      NOT NULL DEFAULT GETDATE(),
    CONSTRAINT [PK_SiteVisitLog] PRIMARY KEY ([id])
  )`,
  `ALTER TABLE [SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Company]
    FOREIGN KEY ([companyId]) REFERENCES [Company]([id])`,
  `ALTER TABLE [SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Employee]
    FOREIGN KEY ([employeeId]) REFERENCES [Employee]([id])`,
  `ALTER TABLE [SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Site]
    FOREIGN KEY ([siteId]) REFERENCES [Site]([id])`,
  `CREATE INDEX [IX_SiteVisitLog_employeeId] ON [SiteVisitLog]([employeeId])`,
  `CREATE INDEX [IX_SiteVisitLog_siteId]     ON [SiteVisitLog]([siteId])`,
  `CREATE INDEX [IX_SiteVisitLog_companyId]  ON [SiteVisitLog]([companyId])`,
];

const apply = process.argv.includes("--apply");

if (!apply) {
  console.log("Dry run — statements to execute:\n");
  statements.forEach((s, i) => console.log(`--- [${i + 1}/${statements.length}] ---\n${s}\n`));
  console.log("Pass --apply to run against the database.");
  process.exit(0);
}

// Idempotency guard
const [row] = await prisma.$queryRawUnsafe(
  "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'SiteVisitLog'"
);
if (Number(row.n) > 0) {
  console.log("SiteVisitLog table already exists — nothing to do.");
  await prisma.$disconnect();
  process.exit(0);
}

await prisma.$transaction(async (tx) => {
  for (let i = 0; i < statements.length; i++) {
    console.log(`[${i + 1}/${statements.length}] executing…`);
    await tx.$executeRawUnsafe(statements[i]);
  }
});
console.log("SiteVisitLog table created successfully.");
await prisma.$disconnect();
