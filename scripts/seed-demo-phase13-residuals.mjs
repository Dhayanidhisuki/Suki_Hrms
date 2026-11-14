/**
 * Phase 9/13 residuals — the last two zero-row models:
 *   CandidateOtherDocument (joining "other documents" per candidate,
 *   Pending/Verified/Rejected) and CandidatePortalMessage (the
 *   candidate-portal chat thread, hr <-> candidate).
 *
 * SAFETY: refuses any DB not named "hrmsdemo". Idempotent.
 *   node scripts/seed-demo-phase13-residuals.mjs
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

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

async function main() {
  await assertDemoDatabase();
  const candidates = await prisma.candidate.findMany({ orderBy: { id: "asc" } });
  const docTypes = await prisma.otherJoiningDocType.findMany({ where: { isActive: true, docCode: { not: "ZZT01" } } });

  // ── CandidateOtherDocument: 2-3 per candidate, all three statuses ─────────
  const VERIF = ["Verified", "Pending", "Rejected"];
  for (const [i, c] of candidates.entries()) {
    for (const dt of docTypes.slice(0, 2 + (i % 2))) {
      const found = await prisma.candidateOtherDocument.findFirst({ where: { candidateId: c.id, otherDocTypeId: dt.id } });
      if (found) continue;
      const status = VERIF[(i + dt.id) % 3];
      await prisma.candidateOtherDocument.create({
        data: {
          candidateId: c.id,
          otherDocTypeId: dt.id,
          documentName: `${dt.docName} — ${c.firstName} ${c.lastName}`,
          fileName: `${dt.docCode.toLowerCase()}_${c.id}.pdf`,
          filePath: `uploads/candidates/${c.id}/${dt.docCode.toLowerCase()}.pdf`,
          verificationStatus: status,
          remarks: status === "Rejected" ? "Document illegible — please re-upload" : null,
          verifiedAt: status === "Verified" ? new Date() : null,
        },
      });
    }
    console.log(`other docs: ${c.firstName} ${c.lastName}`);
  }

  // ── CandidatePortalMessage: short hr<->candidate threads ──────────────────
  const THREADS = [
    ["hr", "Priya Raman", "Your offer letter has been released on the portal. Please review and accept."],
    ["candidate", null, "Thank you! I've accepted the offer and uploaded my documents."],
    ["hr", "Priya Raman", "Received — HR will verify them within 2 working days."],
    ["hr", "Priya Raman", "Your joining checklist is now open. Kindly complete sections A–C before your joining date."],
    ["candidate", null, "Done — bank details and PF forms submitted."],
  ];
  for (const c of candidates.slice(0, 4)) {
    for (const [i, [role, name, message]] of THREADS.entries()) {
      const fromName = name ?? `${c.firstName} ${c.lastName}`;
      const found = await prisma.candidatePortalMessage.findFirst({ where: { candidateId: c.id, fromRole: role, message } });
      if (found) continue;
      await prisma.candidatePortalMessage.create({
        data: { candidateId: c.id, fromRole: role, fromName, message, isRead: i < 3 },
      });
    }
    console.log(`portal thread: ${c.firstName} ${c.lastName}`);
  }

  console.log("Residuals done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
