/**
 * Batch 3 of the "fill the empty modules" seed: Visitor module (DEMO company).
 *   VisitorGate, VisitorTypePurpose (type -> allowed purposes), VisitorDirectoryEntry,
 *   VisitorGatePass (10 passes across every status, October 2026), SiteVisitLog.
 * Uses the visitor_type / visitor_purpose DropdownMaster values already seeded
 * by seed-visitor-dropdowns.mjs, and the app's GPN/<TYPE>/<NNNN> numbering.
 *
 *   node scripts/seed-batch3-visitor.mjs            # dry run
 *   node scripts/seed-batch3-visitor.mjs --write    # apply
 *
 * Idempotent per block. Refuses to run unless the database is "hrmsdemo".
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const WRITE = process.argv.includes("--write");
const at = (d, hh, mm) => new Date(Date.UTC(2026, 9, d, hh, mm));
const dateOnly = (d) => new Date(Date.UTC(2026, 9, d));

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") { console.error(`REFUSING: connected to "${db}", not "hrmsdemo".`); process.exit(1); }
console.log(`Database ${db} — mode: ${WRITE ? "WRITE" : "DRY RUN"}`);

const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const cid = company.id;
const hrUser = await prisma.user.findFirst({ where: { companyId: cid, email: "hr.demo@suki.hrms" } });
const uid = hrUser?.id ?? null;
const dd = await prisma.dropdownMaster.findMany({ where: { category: { in: ["visitor_type", "visitor_purpose"] }, isActive: true, deletedAt: null } });
const types = dd.filter((d) => d.category === "visitor_type");
const purposes = dd.filter((d) => d.category === "visitor_purpose");
const labelOf = (list, v) => list.find((d) => d.value === v)?.label ?? v;
for (const t of ["CUSTOMER", "SUPPLIER", "SUBCONTRACTOR", "CONSULTANT", "BANKERS", "GOVERNMENT_BODIES", "LOCAL_PEOPLE"])
  if (!types.some((x) => x.value === t)) { console.error(`Missing visitor_type ${t} — run seed-visitor-dropdowns.mjs first.`); process.exit(1); }

const steps = [];
const add = (label, n, run) => steps.push({ label, n, run });

// 1. Gates
const gateNames = ["Main Gate", "Material Gate", "Contractor Gate"];
const haveGates = await prisma.visitorGate.findMany({ where: { companyId: cid } });
const newGates = gateNames.filter((n) => !haveGates.some((g) => g.name === n));
if (newGates.length) add("VisitorGate", newGates.length, () => prisma.visitorGate.createMany({ data: newGates.map((name) => ({ companyId: cid, name, createdBy: uid })) }));

// 2. Type -> purposes
const map = {
  CUSTOMER: ["CLIENT_BUSINESS_MEETING", "QUALITY_INSPECTION_AUDIT", "TRAINING_DEMO"],
  SUPPLIER: ["MATERIAL_DELIVERY", "DISPATCH_PICKUP", "QUALITY_INSPECTION_AUDIT"],
  SUBCONTRACTOR: ["MATERIAL_DELIVERY", "MACHINE_SERVICE_MAINTENANCE", "INSTALLATION_COMMISSIONING"],
  CONSULTANT: ["CLIENT_BUSINESS_MEETING", "TRAINING_DEMO"],
  BANKERS: ["CLIENT_BUSINESS_MEETING"],
  GOVERNMENT_BODIES: ["QUALITY_INSPECTION_AUDIT"],
  LOCAL_PEOPLE: ["CLIENT_BUSINESS_MEETING"],
};
const havePurp = new Set((await prisma.visitorTypePurpose.findMany({ where: { companyId: cid } })).map((r) => `${r.visitorType}|${r.value}`));
const purpRows = [];
for (const [t, vals] of Object.entries(map)) for (const v of vals)
  if (purposes.some((p) => p.value === v) && !havePurp.has(`${t}|${v}`)) purpRows.push({ companyId: cid, visitorType: t, value: v, label: labelOf(purposes, v), createdBy: uid });
if (purpRows.length) add("VisitorTypePurpose", purpRows.length, () => prisma.visitorTypePurpose.createMany({ data: purpRows }));

// 3. Directory
const dir = [
  ["CUSTOMER", "Aero Dynamics Pvt Ltd", "procurement@aerodynamics.example"], ["CUSTOMER", "Metro Precision Works", "9840012345"],
  ["SUPPLIER", "Sri Lakshmi Steels", "9884011122"], ["SUPPLIER", "Coastal Fasteners & Tools", "sales@coastalfasteners.example"],
  ["SUBCONTRACTOR", "Vel Industrial Services", "9791055566"], ["SUBCONTRACTOR", "Ambattur Electricals", "9444077788"],
  ["CONSULTANT", "Praxis Quality Consultants", "info@praxisqc.example"], ["BANKERS", "State Bank — Corporate Branch", "9840099001"],
  ["GOVERNMENT_BODIES", "Factories Inspectorate, Chennai", "044-24330000"], ["LOCAL_PEOPLE", "Ward Office — Ambattur", "044-26580000"],
];
const haveDir = new Set((await prisma.visitorDirectoryEntry.findMany({ where: { companyId: cid } })).map((r) => `${r.visitorType}|${r.name}`));
const dirRows = dir.filter(([t, n]) => !haveDir.has(`${t}|${n}`)).map(([visitorType, name, contact]) => ({ companyId: cid, visitorType, name, contact, createdBy: uid }));
if (dirRows.length) add("VisitorDirectoryEntry", dirRows.length, () => prisma.visitorDirectoryEntry.createMany({ data: dirRows }));

// 4. Gate passes
const gateIdByName = Object.fromEntries(haveGates.map((g) => [g.name, g.id]));
const passSpecs = [
  // [typeValue, passType, status, name, mobile, party, purpose, day, meetId, gate]
  ["CUSTOMER", "GATE_PASS", "CHECKED_OUT", "Ramesh Iyer", "9840111001", "Aero Dynamics Pvt Ltd", "CLIENT_BUSINESS_MEETING", 12, 1, "Main Gate"],
  ["CUSTOMER", "GATE_PASS", "CHECKED_IN", "Anita Desai", "9840111002", "Metro Precision Works", "QUALITY_INSPECTION_AUDIT", 30, 2, "Main Gate"],
  ["SUPPLIER", "GATE_PASS", "CHECKED_OUT", "Mohan Raj", "9884111003", "Sri Lakshmi Steels", "MATERIAL_DELIVERY", 14, 3, "Material Gate"],
  ["SUPPLIER", "GATE_PASS", "APPROVED", "Karthik Suresh", "9884111004", "Coastal Fasteners & Tools", "DISPATCH_PICKUP", 31, 3, "Material Gate"],
  ["SUBCONTRACTOR", "WORK_PERMIT", "CHECKED_IN", "Velmurugan S", "9791111005", "Vel Industrial Services", "MACHINE_SERVICE_MAINTENANCE", 30, 25, "Contractor Gate"],
  ["SUBCONTRACTOR", "WORK_PERMIT", "PENDING_APPROVAL", "Prakash N", "9444111006", "Ambattur Electricals", "INSTALLATION_COMMISSIONING", 31, 25, "Contractor Gate"],
  ["CONSULTANT", "GATE_PASS", "APPROVED", "Dr. Savitha Rao", "9840111007", "Praxis Quality Consultants", "TRAINING_DEMO", 31, 2, "Main Gate"],
  ["BANKERS", "GATE_PASS", "REJECTED", "Imran Sheikh", "9840111008", "State Bank — Corporate Branch", "CLIENT_BUSINESS_MEETING", 22, 1, "Main Gate"],
  ["GOVERNMENT_BODIES", "GATE_PASS", "CHECKED_OUT", "S. Balaji (Inspector)", "9840111009", "Factories Inspectorate, Chennai", "QUALITY_INSPECTION_AUDIT", 20, 2, "Main Gate"],
  ["LOCAL_PEOPLE", "GATE_PASS", "DRAFT", "Selvi Murugan", "9840111010", "Ward Office — Ambattur", "CLIENT_BUSINESS_MEETING", 31, 1, "Main Gate"],
];
const haveTypes = new Set((await prisma.visitorGatePass.findMany({ where: { companyId: cid, gatePassNo: { startsWith: "GPN/" } }, select: { gatePassNo: true } })).map((p) => p.gatePassNo.split("/")[1]));
const alreadySeeded = passSpecs.some(([t]) => haveTypes.has(t));
if (!alreadySeeded) {
  const seq = {};
  const rows = passSpecs.map(([t, passType, status, visitorName, mobileNo, partyName, purposeValue, d, personToMeetId, gate]) => {
    seq[t] = (seq[t] ?? 0) + 1;
    const out = status === "CHECKED_OUT", inn = out || status === "CHECKED_IN";
    const approved = !["DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(status);
    return {
      companyId: cid, gatePassNo: `GPN/${t}/${String(seq[t]).padStart(4, "0")}`, passType, status, visitorName, mobileNo, visitorTypeValue: t, partyName,
      identityProofType: "Aadhaar", identityProofNumber: "XXXX-XXXX-" + mobileNo.slice(-4), visitDate: dateOnly(d), validFrom: at(d, 3, 30), validTo: at(d, 12, 30),
      plannedInTime: "10:00", plannedOutTime: "16:00", personToMeetId, noOfPersons: 1, purposeValue, remarks: "Seeded demo pass",
      vehicleNumber: passType === "WORK_PERMIT" ? "TN09AB4521" : null, vehicleType: passType === "WORK_PERMIT" ? "Light Commercial" : null,
      approvedBy: approved || status === "REJECTED" ? uid : null, approvedAt: approved || status === "REJECTED" ? at(d, 3, 0) : null, approvalComments: approved ? "Approved" : null,
      rejectionReason: status === "REJECTED" ? "No prior appointment with the host" : null,
      checkInBy: inn ? uid : null, checkInTime: inn ? at(d, 4, 40) : null, checkInGate: inn ? gate : null,
      checkOutBy: out ? uid : null, checkOutTime: out ? at(d, 10, 15) : null, checkOutGate: out ? gate : null,
      qrToken: randomBytes(32).toString("hex"), gateId: gateIdByName[gate] ?? null, createdBy: uid,
    };
  });
  add("VisitorGatePass", rows.length, async () => {
    // gateId needs the gates created above; resolve again at write time.
    const gates = await prisma.visitorGate.findMany({ where: { companyId: cid } });
    const g = Object.fromEntries(gates.map((x) => [x.name, x.id]));
    const names = passSpecs.map((s) => s[9]);
    await prisma.visitorGatePass.createMany({ data: rows.map((r, i) => ({ ...r, gateId: g[names[i]] ?? null })) });
  });
}

// 5. Site visit logs (field employees)
if ((await prisma.siteVisitLog.count({ where: { companyId: cid } })) === 0) {
  const spec = [
    [25, 1, "Client requirement discussion", "Quote requested for fixtures", "CHECKED_OUT", 14, 13.0827, 80.2707],
    [26, 2, "Machine commissioning check", "Commissioning signed off", "CHECKED_OUT", 15, 13.0982, 80.162],
    [27, 2, "Vendor quality audit", "Two minor NCRs raised", "CHECKED_OUT", 21, 13.0985, 80.1615],
    [25, 1, "Bank documentation visit", "Documents submitted", "CHECKED_OUT", 23, 13.0831, 80.2711],
    [28, 2, "Site readiness walkthrough", null, "CHECKED_IN", 30, 13.0979, 80.1623],
  ];
  const rows = spec.map(([employeeId, siteId, purpose, outcome, status, d, lat, lon]) => ({
    companyId: cid, employeeId, siteId, purpose, outcome, status, checkInTime: at(d, 4, 15), checkInLat: lat, checkInLon: lon,
    checkOutTime: status === "CHECKED_OUT" ? at(d, 9, 45) : null, checkOutLat: status === "CHECKED_OUT" ? lat : null, checkOutLon: status === "CHECKED_OUT" ? lon : null,
  }));
  add("SiteVisitLog", rows.length, () => prisma.siteVisitLog.createMany({ data: rows }));
}

for (const s of steps) console.log(`  ${s.label}: ${s.n}`);
console.log(`Blocks to apply: ${steps.length}`);
if (!WRITE) { console.log("Dry run only — re-run with --write."); await prisma.$disconnect(); process.exit(0); }
for (const s of steps) { await s.run(); console.log(`  done: ${s.label}`); }
console.log("Batch 3 applied.");
await prisma.$disconnect();
