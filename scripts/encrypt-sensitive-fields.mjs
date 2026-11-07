/**
 * One-time conversion of existing plaintext bank account / Aadhaar values to
 * encrypted storage (security audit 2026-11-07, M5). Run AFTER migration
 * 20261107120000_security_hardening and after the new app build is deployed.
 *
 *   node scripts/encrypt-sensitive-fields.mjs            → dry run: counts only, changes nothing
 *   node scripts/encrypt-sensitive-fields.mjs --apply    → encrypts plaintext rows
 *
 * Uses the server's own ENCRYPTION_KEY from .env (the same key as employee
 * PAN/Aadhaar). Safe to re-run: values already starting with "enc:v1:" are
 * skipped. Output never prints a number — only row counts.
 *
 * BEFORE --apply: take a database backup. Rows encrypted with a key that is
 * later lost cannot be recovered.
 */

import { readFileSync } from "node:fs";
import { randomBytes, createCipheriv, createHmac } from "node:crypto";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const apply = process.argv.includes("--apply");
const raw = process.env.ENCRYPTION_KEY;
if (!raw) {
  console.error("ENCRYPTION_KEY is not set in .env — refusing to run.");
  process.exit(1);
}
const key = Buffer.from(raw, "base64");
if (key.length !== 32) {
  console.error("ENCRYPTION_KEY must decode to exactly 32 bytes (base64).");
  process.exit(1);
}

const PREFIX = "enc:v1:";
// Must match src/lib/crypto.ts encryptField: base64(iv[12] || authTag[16] || ciphertext)
function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}
// Must match src/lib/fieldEncryption.ts aadhaarHash
function aadhaarHash(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? createHmac("sha256", raw).update(`aadhaar:${digits}`).digest("hex") : null;
}

const TARGETS = [
  { table: "EmployeeBankDetail", column: "accountNumber" },
  { table: "Candidate", column: "aadhaar", hash: "aadhaarHash" },
  { table: "EsiApplication", column: "aadhaar" },
  { table: "EsiApplication", column: "bankAccount" },
  { table: "PfNomination", column: "aadhaar" },
];

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  for (const t of TARGETS) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT [id], [${t.column}] AS v FROM [dbo].[${t.table}] WHERE [${t.column}] IS NOT NULL AND [${t.column}] <> '' AND [${t.column}] NOT LIKE 'enc:v1:%'`
    );
    console.log(`${t.table}.${t.column}: ${rows.length} plaintext row(s)${apply ? " — encrypting" : ""}`);
    if (!apply) continue;
    let done = 0;
    for (const r of rows) {
      const enc = encrypt(String(r.v));
      if (t.hash) {
        await prisma.$executeRawUnsafe(`UPDATE [dbo].[${t.table}] SET [${t.column}] = @P1, [${t.hash}] = @P2 WHERE [id] = @P3`, enc, aadhaarHash(r.v), r.id);
      } else {
        await prisma.$executeRawUnsafe(`UPDATE [dbo].[${t.table}] SET [${t.column}] = @P1 WHERE [id] = @P2`, enc, r.id);
      }
      done++;
    }
    console.log(`  encrypted ${done}`);
  }
  if (!apply) console.log("\nDry run only — pass --apply to encrypt (take a DB backup first).");
} finally {
  await prisma.$disconnect();
}
