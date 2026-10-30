/**
 * Batch 2 of the "fill the empty modules" seed: the recruitment pipeline for
 * the DEMO candidates 1-6 (never touches candidate 7, a hand-entered record).
 *   ManpowerRequisition, CandidateDetail, CallInterview, CandidateChecklistItem,
 *   CandidateDocument (pending requests), JoiningForm, JoiningReport,
 *   AppointmentOrder, PF/ESI/Gratuity nominations, InsuranceForm,
 *   CandidatePortalToken, plus two intern candidates + Internship rows.
 *
 *   node scripts/seed-batch2-recruitment.mjs            # dry run
 *   node scripts/seed-batch2-recruitment.mjs --write    # apply
 *
 * Idempotent per block (skips a block whose rows already exist).
 * Refuses to run unless connected to a database named "hrmsdemo".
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
const day = (offset) => new Date(Date.UTC(2026, 9, 30) + offset * 864e5);

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") { console.error(`REFUSING: connected to "${db}", not "hrmsdemo".`); process.exit(1); }
console.log(`Database ${db} — mode: ${WRITE ? "WRITE" : "DRY RUN"}`);

const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const hrUser = await prisma.user.findFirst({ where: { companyId: company.id, email: "hr.demo@suki.hrms" } });
const cands = await prisma.candidate.findMany({ where: { id: { in: [1, 2, 3, 4, 5, 6] } }, orderBy: { id: "asc" } });
const byId = Object.fromEntries(cands.map((c) => [c.id, c]));
if (cands.length !== 6) { console.error("Expected demo candidates 1-6; aborting."); process.exit(1); }
const offers = Object.fromEntries((await prisma.offerLetter.findMany({ where: { candidateId: { in: [5, 6] } } })).map((o) => [o.candidateId, o]));
const checklist = await prisma.checklistMaster.findMany({ where: { isActive: true, deletedAt: null, NOT: { itemName: { startsWith: "ZZTEST" } } }, orderBy: { id: "asc" } });
const docTypes = await prisma.documentType.findMany({ where: { isActive: true, deletedAt: null, documentCode: { in: ["AADHAAR", "PAN", "RESUME"] } } });
const tpl = await prisma.appointmentTemplate.findFirst({ orderBy: { id: "asc" } });
const policy = await prisma.internshipPolicy.findFirst({ orderBy: { id: "asc" } });
const pairs = (await prisma.jobInfo.findMany({ where: { effectiveTo: null }, select: { departmentId: true, designationId: true }, distinct: ["departmentId", "designationId"], take: 6 }));
const name = (c) => `${c.firstName} ${c.lastName}`;
const empty = async (model, where) => (await prisma[model].count({ where })) === 0;

const steps = [];
const add = (label, run, n) => steps.push({ label, run, n });

// 1. Manpower requisitions
if (await empty("manpowerRequisition", { requisitionNo: { startsWith: "MRF/2026/" } })) {
  const P = (i) => pairs[i % pairs.length];
  const mrfs = [
    { requisitionNo: "MRF/2026/0001", title: "Sales Executive — North Region", ...P(0), vacancies: 2, recruitmentType: "New", status: "Approved", approvalRound: 1, justification: "Territory expansion for FY 26-27", minSalary: 240000, maxSalary: 360000, submittedAt: day(-40), decidedAt: day(-36) },
    { requisitionNo: "MRF/2026/0002", title: "CNC Machine Operator", ...P(1), vacancies: 3, recruitmentType: "Replacement", status: "Pending Approval", approvalRound: 1, justification: "Three operators resigned in Q3", minSalary: 216000, maxSalary: 288000, submittedAt: day(-6) },
    { requisitionNo: "MRF/2026/0003", title: "Accounts Assistant", ...P(2), vacancies: 1, recruitmentType: "New", status: "Draft", approvalRound: 0, justification: "Month-end closing workload", minSalary: 192000, maxSalary: 252000 },
    { requisitionNo: "MRF/2026/0004", title: "Senior Quality Engineer", ...P(3), vacancies: 1, recruitmentType: "New", status: "Rejected", approvalRound: 1, rejectionReason: "Headcount frozen until Q1 review", justification: "Customer audit readiness", minSalary: 480000, maxSalary: 660000, submittedAt: day(-30), decidedAt: day(-27) },
  ].map((m) => ({ ...m, companyId: company.id, employmentType: "Permanent", requiredByDate: day(45), raisedByUserId: hrUser?.id ?? null, locationId: 1 }));
  add("ManpowerRequisition", () => prisma.manpowerRequisition.createMany({ data: mrfs }), mrfs.length);
}

// 2. Candidate details
if (await empty("candidateDetail", { candidateId: { in: [1, 2, 3, 4, 5, 6] } })) {
  const rows = cands.map((c, i) => ({
    candidateId: c.id, gender: i % 2 ? "Female" : "Male", nationality: "Indian", religion: "Hindu", bloodGroup: ["O+", "A+", "B+", "AB+", "O-", "A-"][i], maritalStatus: i < 4 ? "Single" : "Married",
    communicationAddress: `${12 + i}, Gandhi Street, Chennai 600 0${10 + i}`, permanentAddress: `${12 + i}, Gandhi Street, Chennai 600 0${10 + i}`, languages: "English, Tamil",
    references: JSON.stringify([{ name: "Rajesh Kumar", mobile: "9840011122" }]),
  }));
  add("CandidateDetail", () => prisma.candidateDetail.createMany({ data: rows }), rows.length);
}

// 3. Call interviews
if (await empty("callInterview", { candidateId: { in: [1, 2, 3, 4, 5, 6] } })) {
  const rows = [
    [1, "Connected-Interested", true, 360000, "30 days", "Schedule technical round"],
    [2, "Proceed", true, 420000, "Immediate", "Move to HR interview"],
    [3, "Call Back", false, 300000, "60 days", "Call again on Monday"],
    [4, "Connected-Not Interested", false, 500000, "90 days", "Close — salary mismatch"],
    [1, "No Response", false, null, null, "Retry tomorrow"],
  ].map(([candidateId, callOutcome, candidateInterested, expectedSalary, noticePeriod, nextAction], i) => ({
    candidateId, recruiterId: 2, callDate: day(-20 + i * 2), callTime: "11:30", callOutcome, candidateInterested, expectedSalary, noticePeriod,
    availableJoiningDate: candidateInterested ? day(30) : null, remarks: `Screening call — ${callOutcome}`, nextAction,
  }));
  add("CallInterview", () => prisma.callInterview.createMany({ data: rows }), rows.length);
}

// 4. Checklist items for the late-stage candidates
if (await empty("candidateChecklistItem", { candidateId: { in: [5, 6] } }) && checklist.length) {
  const rows = [];
  for (const c of [5, 6]) checklist.forEach((m, i) => rows.push({ candidateId: c, checklistMasterId: m.id, status: c === 6 ? (i === checklist.length - 1 ? "Not Received" : "Received") : (i % 3 === 0 ? "Received" : i % 3 === 1 ? "Not Received" : "Not Required"), updatedById: 2 }));
  add("CandidateChecklistItem", () => prisma.candidateChecklistItem.createMany({ data: rows }), rows.length);
}

// 5. Document requests (pending uploads; no files are fabricated)
if (await empty("candidateDocument", { candidateId: { in: [4, 5] } }) && docTypes.length) {
  const rows = [];
  for (const c of [4, 5]) for (const d of docTypes) rows.push({ candidateId: c, documentTypeId: d.id, status: "Pending" });
  add("CandidateDocument (Pending)", () => prisma.candidateDocument.createMany({ data: rows }), rows.length);
}

// 6. Joining forms / report / appointment orders
if (await empty("joiningForm", { candidateId: { in: [5, 6] } })) {
  const rows = [5, 6].map((id) => { const c = byId[id]; return {
    candidateId: id, applicationNo: c.applicationNo, postApplied: "Sales Executive", applicantName: name(c), fatherName: "S. " + c.lastName, dateOfBirth: new Date(Date.UTC(1996 + id % 3, id, 10)), age: 28 - id % 3,
    gender: id % 2 ? "Male" : "Female", nationality: "Indian", religion: "Hindu", communicationAddress: "Chennai", permanentAddress: "Chennai", educationalQualification: "B.Com", maritalStatus: "Single", email: c.email, bloodGroup: "O+", mobile: c.mobile,
    status: id === 6 ? "Verified" : "Pending", verifiedById: id === 6 ? 2 : null, verifiedAt: id === 6 ? day(-2) : null,
  }; });
  add("JoiningForm", () => prisma.joiningForm.createMany({ data: rows }), rows.length);
}
if (await empty("joiningReport", { candidateId: 6 })) {
  add("JoiningReport", () => prisma.joiningReport.create({ data: { candidateId: 6, joiningDate: day(-3), locationId: 1, designationId: byId[6].designationId, reportedTo: "Priya Raman", contactNumber: byId[6].mobile, emergencyContact: "Krishnan — 9840099988", panNo: "ABCPK1234F", presentAddress: "Chennai", permanentAddress: "Chennai", certificatesVerifiedBy: "HR Admin", status: "Completed" } }), 1);
}
if (await empty("appointmentOrder", { candidateId: { in: [5, 6] } })) {
  const rows = [
    { candidateId: 5, apptNo: "KAPLHR/Appt/2026/0001", offerLetterId: offers[5]?.id ?? null, appointmentTemplateId: tpl?.id ?? null, status: "Sent", sentAt: day(-4) },
    { candidateId: 6, apptNo: "KAPLHR/Appt/2026/0002", offerLetterId: offers[6]?.id ?? null, appointmentTemplateId: tpl?.id ?? null, status: "Accepted", sentAt: day(-9), acceptedAt: day(-7) },
  ];
  add("AppointmentOrder", () => prisma.appointmentOrder.createMany({ data: rows }), rows.length);
}

// 7. Statutory onboarding forms
if (await empty("pfNomination", { candidateId: { in: [5, 6] } })) {
  add("PfNomination + nominees", async () => { for (const id of [5, 6]) { const c = byId[id]; await prisma.pfNomination.create({ data: { candidateId: id, employeeName: name(c), mobile: c.mobile, status: id === 6 ? "Verified" : "Pending", nominees: { create: [{ nomineeName: "S. " + c.lastName, relationship: "Father", age: 58, proportion: 60 }, { nomineeName: "Meena " + c.lastName, relationship: "Mother", age: 54, proportion: 40 }] } } }); } }, 2);
}
if (await empty("gratuityNomination", { candidateId: { in: [6] } })) {
  add("GratuityNomination + nominees", () => prisma.gratuityNomination.create({ data: { candidateId: 6, employeeName: name(byId[6]), sex: "Female", religion: "Hindu", maritalStatus: "Single", department: "Sales", postHeld: "Sales Executive", appointmentDate: day(-3), permanentAddress: "Chennai", status: "Verified", nominees: { create: [{ nomineeName: "S. Krishnan", relationship: "Father", age: 58, proportion: 100 }] } } }), 1);
}
if (await empty("esiApplication", { candidateId: { in: [5, 6] } })) {
  const rows = [5, 6].map((id) => ({ candidateId: id, applicable: id === 6, mobile: byId[id].mobile, dateOfJoining: day(id === 6 ? -3 : 7), reasonIfNotApplicable: id === 6 ? null : "Gross salary above ESI ceiling", status: id === 6 ? "Verified" : "Pending" }));
  add("EsiApplication", () => prisma.esiApplication.createMany({ data: rows }), rows.length);
}
if (await empty("insuranceForm", { candidateId: 6 })) {
  add("InsuranceForm", () => prisma.insuranceForm.create({ data: { candidateId: 6, employeeName: name(byId[6]), policyNo: "GMC/2026/00417", provider: "Star Health Insurance", coverageType: "Group Mediclaim", coverageAmount: 300000, premiumAmount: 4200, nomineeName: "S. Krishnan", nomineeRelationship: "Father", nomineeAge: 58, status: "Verified" } }), 1);
}

// 8. Candidate portal tokens
if (await empty("candidatePortalToken", { candidateId: { in: [4, 5] } })) {
  add("CandidatePortalToken", () => prisma.candidatePortalToken.createMany({ data: [4, 5].map((id) => ({ candidateId: id, token: randomBytes(24).toString("hex"), expiresAt: day(14) })) }), 2);
}

// 9. Interns (two new candidates + internships)
if (await empty("internship", { internId: { startsWith: "INT/2026/" } }) && await empty("candidate", { applicationNo: { in: ["APP/2026/DEMO007", "APP/2026/DEMO008"] } })) {
  add("Intern candidates + Internship", async () => {
    const people = [["Kavin", "Raj", "APP/2026/DEMO007", "Anna University", "B.E. Mechanical", "Active", -20, 70], ["Meera", "Subramanian", "APP/2026/DEMO008", "SRM Institute", "B.Tech IT", "Applied", 15, 105]];
    for (const [i, [firstName, lastName, applicationNo, college, course, status, startOff, endOff]] of people.entries()) {
      const cand = await prisma.candidate.create({ data: { applicationNo, firstName, lastName, mobile: `98765200${i}0`, email: `${firstName.toLowerCase()}.demo@example.com`, departmentId: byId[1].departmentId, designationId: byId[1].designationId, currentStatusId: 1 } });
      await prisma.internship.create({ data: { internId: `INT/2026/000${i + 1}`, candidateId: cand.id, college, regNo: `REG${2200 + i}`, course, departmentId: byId[1].departmentId, mentorId: 2, trainingStart: day(startOff), trainingEnd: day(endOff), stipend: 8000, policyId: policy?.id ?? null, status } });
    }
  }, 2);
}

for (const s of steps) console.log(`  ${s.label}: ${s.n}`);
console.log(`Blocks to apply: ${steps.length}`);
if (!WRITE) { console.log("Dry run only — re-run with --write."); await prisma.$disconnect(); process.exit(0); }
for (const s of steps) { await s.run(); console.log(`  done: ${s.label}`); }
console.log("Batch 2 applied.");
await prisma.$disconnect();
