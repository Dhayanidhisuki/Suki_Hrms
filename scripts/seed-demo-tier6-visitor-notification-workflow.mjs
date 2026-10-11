/**
 * Tier 6 — populates the remaining empty platform/visitor tables that
 * nothing else has touched yet: VisitorScanLog, VisitorGateConfig,
 * GNRNotificationRule, WorkflowDelegation, WorkflowEscalation,
 * NotificationEvent, NotificationTemplate, NotificationDelivery,
 * ConfigSnapshot, WhatsAppConfig, UtilitySettings, FullAndFinalConfig.
 *
 * VisitorGateConfig / WhatsAppConfig / UtilitySettings / FullAndFinalConfig
 * are company-wide singletons (companyId is @unique on each) — exactly one
 * row per company, never more.
 *
 * NotificationEvent -> NotificationTemplate -> NotificationDelivery is a
 * real chain: a few registered events, one template per event/channel, and
 * delivery log rows that reference those templates and real employees/
 * users as recipients — matching src/lib/platform/notification/service.ts.
 *
 * Reuses real existing rows for FKs: company 1's VisitorGatePass (5 rows),
 * GateLocation ("GATE-1"), WorkflowRequest (ids 1/2/4) + WorkflowRequestType
 * codes (EMP_TRANSFER/EMP_PROMOTION/EMP_DESIGNATION_CHANGE), Employee,
 * and User. Nothing invented.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows (or, for
 * the singleton configs, if a row for companyId already exists).
 *
 *   node scripts/seed-demo-tier6-visitor-notification-workflow.mjs
 */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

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

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

// ---------------------------------------------------------------------------
// Visitor

async function seedVisitorScanLog(companyId, gatePasses, employees) {
  const existing = await prisma.visitorScanLog.count({ where: { companyId } });
  if (existing > 0) return console.log("VisitorScanLog already exists — skipping.");

  const rows = [
    { visitorGatePassId: gatePasses[2].id, token: "demo-token-checkin-ok", result: "SUCCESS", gateLocation: "GATE-1", scannedBy: employees[0].id, createdAt: daysAgo(3) },
    { visitorGatePassId: gatePasses[3].id, token: "demo-token-checkout-ok", result: "SUCCESS", gateLocation: "GATE-1", scannedBy: employees[0].id, createdAt: daysAgo(2) },
    { visitorGatePassId: gatePasses[4].id, token: "demo-token-rejected", result: "DENIED", reason: "Gate pass was rejected by host before check-in.", gateLocation: "GATE-1", scannedBy: employees[1].id, createdAt: daysAgo(1) },
    { visitorGatePassId: gatePasses[0].id, token: "demo-token-pending", result: "DENIED", reason: "Gate pass is still pending approval.", gateLocation: "GATE-1", scannedBy: employees[1].id, createdAt: daysAgo(0) },
  ];
  for (const r of rows) await prisma.visitorScanLog.create({ data: { companyId, ...r } });
  console.log(`Seeded ${rows.length} VisitorScanLog rows (3 SUCCESS/DENIED mix at the one real gate).`);
}

async function seedVisitorGateConfig(companyId, employees) {
  const existing = await prisma.visitorGateConfig.findUnique({ where: { companyId } });
  if (existing) return console.log("VisitorGateConfig already exists for company — skipping (singleton).");
  await prisma.visitorGateConfig.create({
    data: {
      companyId,
      defaultQrValidMinutes: 1440,
      defaultQrMaxScans: 10,
      allowEmergencyWalkIn: true,
      photoRequiredOnCheckIn: true,
      overdueEscalationEmpId: employees[0].id,
    },
  });
  console.log("Seeded 1 VisitorGateConfig row (singleton).");
}

async function seedGnrNotificationRule(companyId, employees) {
  const existing = await prisma.gNRNotificationRule.count({ where: { companyId } });
  if (existing > 0) return console.log("GNRNotificationRule already exists — skipping.");
  const defs = [
    { movementType: "MATERIAL_INWARD", notifyEmpId: employees[0].id },
    { movementType: "MATERIAL_OUTWARD", notifyEmpId: employees[1].id },
    { movementType: "RETURNABLE", notifyEmpId: employees[0].id },
  ];
  for (const d of defs) await prisma.gNRNotificationRule.create({ data: { companyId, ...d } });
  console.log(`Seeded ${defs.length} GNRNotificationRule rows.`);
}

// ---------------------------------------------------------------------------
// Workflow

async function seedWorkflowDelegation(companyId, employees, adminUserId) {
  const existing = await prisma.workflowDelegation.count({ where: { companyId } });
  if (existing > 0) return console.log("WorkflowDelegation already exists — skipping.");

  const from = daysAgo(2);
  const to = new Date(from);
  to.setDate(to.getDate() + 10);
  const expiredFrom = daysAgo(40);
  const expiredTo = daysAgo(20);

  const defs = [
    { delegatorEmpId: employees[0].id, delegateEmpId: employees[1].id, scopeType: "ALL", fromDate: from, toDate: to, reasonCode: "LEAVE", reasonText: "On planned annual leave — delegating all approvals.", status: "Active", createdByUserId: adminUserId },
    { delegatorEmpId: employees[2].id, delegateEmpId: employees[3].id, scopeType: "MODULE", scopeRefList: "LEAV,ATTN", fromDate: expiredFrom, toDate: expiredTo, reasonCode: "TRAVEL", reasonText: "Business travel — leave/attendance approvals only.", status: "Expired", createdByUserId: adminUserId },
    { delegatorEmpId: employees[4].id, delegateEmpId: employees[5].id, scopeType: "ALL", fromDate: daysAgo(15), toDate: daysAgo(5), reasonCode: "MEDICAL", reasonText: "Hospitalization — revoked once back at work.", status: "Revoked", revokedAt: daysAgo(6), revokedByUserId: adminUserId, createdByUserId: adminUserId },
  ];
  for (const d of defs) await prisma.workflowDelegation.create({ data: { companyId, ...d } });
  console.log(`Seeded ${defs.length} WorkflowDelegation rows (Active/Expired/Revoked).`);
}

async function seedWorkflowEscalation(companyId, workflowRequests, employees) {
  const existing = await prisma.workflowEscalation.count({ where: { companyId } });
  if (existing > 0) return console.log("WorkflowEscalation already exists — skipping.");

  const defs = [
    {
      requestId: workflowRequests[0].id, levelNo: 1, hopNo: 1,
      fromApproverEmpId: employees[0].id, toApproverEmpId: employees[1].id,
      mode: "ADD", dueAtBefore: daysAgo(3), dueAtAfter: daysAgo(1),
      elapsedBusinessDays: 2.0, triggerType: "AUTOMATIC",
      reasonText: "SLA breached at level 1 — added next-level approver automatically.",
      createdAt: daysAgo(1),
    },
    {
      requestId: workflowRequests[1].id, levelNo: 1, hopNo: 1,
      fromApproverEmpId: employees[0].id, toApproverEmpId: employees[2].id,
      mode: "REPLACE", dueAtBefore: daysAgo(2), dueAtAfter: daysAgo(0),
      elapsedBusinessDays: 1.5, triggerType: "MANUAL", triggeredByUserId: 2,
      reasonText: "Original approver on leave — HR manually reassigned.",
      createdAt: daysAgo(0),
    },
  ];
  for (const d of defs) await prisma.workflowEscalation.create({ data: { companyId, ...d } });
  console.log(`Seeded ${defs.length} WorkflowEscalation rows (AUTOMATIC/MANUAL).`);
}

// ---------------------------------------------------------------------------
// Notification chain: Event -> Template -> Delivery

async function seedNotificationChain(companyId, employees, users) {
  const eventExisting = await prisma.notificationEvent.count({ where: { companyId } });
  if (eventExisting > 0) return console.log("NotificationEvent already exists — skipping full notification chain seed.");

  const eventDefs = [
    {
      code: "LEAVE_APPROVED", name: "Leave Request Approved", moduleCode: "LEAV", category: "TRANSACTIONAL",
      defaultPriority: "NORMAL", defaultRecipients: "REQUESTER", inAppEnabled: true, emailEnabled: true, smsEnabled: false, pushEnabled: false,
    },
    {
      code: "APPROVAL_PENDING", name: "Approval Pending Your Action", moduleCode: "CORE", category: "TRANSACTIONAL",
      defaultPriority: "NORMAL", defaultRecipients: "CURRENT_APPROVERS", inAppEnabled: true, emailEnabled: true, smsEnabled: false, pushEnabled: false,
    },
    {
      code: "VISITOR_OVERDUE", name: "Visitor Overdue at Gate", moduleCode: "CORE", category: "REMINDER",
      defaultPriority: "URGENT", defaultRecipients: "SUBJECT_EMPLOYEE", inAppEnabled: true, emailEnabled: false, smsEnabled: false, pushEnabled: false,
    },
    {
      code: "PAYSLIP_GENERATED", name: "Payslip Generated", moduleCode: "PAYR", category: "STATUTORY",
      defaultPriority: "NORMAL", defaultRecipients: "SUBJECT_EMPLOYEE", inAppEnabled: true, emailEnabled: true, smsEnabled: false, pushEnabled: false,
    },
  ];

  const events = [];
  for (const d of eventDefs) events.push(await prisma.notificationEvent.create({ data: { companyId, ...d } }));
  console.log(`Seeded ${events.length} NotificationEvent rows.`);

  const templateDefs = [
    {
      eventCode: "LEAVE_APPROVED", code: "LEAVE_APPROVED_INAPP", name: "Leave Approved — In-App", channel: "INAPP",
      bodyText: "Hi {{Employee.FirstName}}, your leave request has been approved.",
    },
    {
      eventCode: "LEAVE_APPROVED", code: "LEAVE_APPROVED_EMAIL", name: "Leave Approved — Email", channel: "EMAIL",
      subject: "Your leave request has been approved", bodyHtml: "<p>Hi {{Employee.FirstName}},</p><p>Your leave request has been approved.</p>", bodyText: "Hi {{Employee.FirstName}}, your leave request has been approved.",
    },
    {
      eventCode: "APPROVAL_PENDING", code: "APPROVAL_PENDING_INAPP", name: "Approval Pending — In-App", channel: "INAPP",
      bodyText: "A request from {{Requester.FullName}} is awaiting your approval.",
    },
    {
      eventCode: "VISITOR_OVERDUE", code: "VISITOR_OVERDUE_INAPP", name: "Visitor Overdue — In-App", channel: "INAPP",
      bodyText: "Your visitor has not checked out and is now overdue at the gate.",
    },
    {
      eventCode: "PAYSLIP_GENERATED", code: "PAYSLIP_GENERATED_EMAIL", name: "Payslip Generated — Email", channel: "EMAIL",
      subject: "Your payslip is ready", bodyHtml: "<p>Hi {{Employee.FirstName}},</p><p>Your payslip for this period is now available.</p>", bodyText: "Hi {{Employee.FirstName}}, your payslip for this period is now available.",
    },
  ];

  const templates = [];
  for (const d of templateDefs) {
    templates.push(
      await prisma.notificationTemplate.create({
        data: { companyId, effectiveFrom: new Date("2026-01-01"), language: "en-IN", versionNo: 1, status: "Active", ...d },
      }),
    );
  }
  console.log(`Seeded ${templates.length} NotificationTemplate rows.`);

  const byCode = Object.fromEntries(templates.map((t) => [t.code, t]));
  const emp = employees[0];
  const user = users[0];

  const deliveryDefs = [
    {
      eventCode: "LEAVE_APPROVED", templateId: byCode.LEAVE_APPROVED_INAPP.id, templateVersionNo: 1, channel: "INAPP",
      recipientType: "EMPLOYEE", recipientId: emp.id, renderedBody: "Hi John, your leave request has been approved.",
      status: "Delivered", sentAt: daysAgo(3), deliveredAt: daysAgo(3), readAt: daysAgo(2),
    },
    {
      eventCode: "LEAVE_APPROVED", templateId: byCode.LEAVE_APPROVED_EMAIL.id, templateVersionNo: 1, channel: "EMAIL",
      recipientType: "EMPLOYEE", recipientId: emp.id, recipientAddress: "employee.demo@suki.hrms", recipientAddressMasked: "em******@suki.hrms",
      renderedSubject: "Your leave request has been approved", status: "Sent", sentAt: daysAgo(3), attemptCount: 1,
    },
    {
      eventCode: "APPROVAL_PENDING", templateId: byCode.APPROVAL_PENDING_INAPP.id, templateVersionNo: 1, channel: "INAPP",
      recipientType: "USER", recipientId: user.id, renderedBody: "A request from Suresh Kumar is awaiting your approval.",
      status: "Queued", attemptCount: 0,
    },
    {
      eventCode: "VISITOR_OVERDUE", templateId: byCode.VISITOR_OVERDUE_INAPP.id, templateVersionNo: 1, channel: "INAPP",
      recipientType: "EMPLOYEE", recipientId: employees[1].id, renderedBody: "Your visitor has not checked out and is now overdue at the gate.",
      status: "Failed", attemptCount: 2, lastAttemptAt: daysAgo(1), failureReason: "In-app inbox write timed out twice (demo entry).",
    },
    {
      eventCode: "PAYSLIP_GENERATED", templateId: byCode.PAYSLIP_GENERATED_EMAIL.id, templateVersionNo: 1, channel: "EMAIL",
      recipientType: "EMPLOYEE", recipientId: employees[2].id, recipientAddress: "demo.payslip@example.com", recipientAddressMasked: "de******@example.com",
      renderedSubject: "Your payslip is ready", status: "Expired", queuedAt: daysAgo(10), expiresAt: daysAgo(7), attemptCount: 3,
    },
  ];
  for (const d of deliveryDefs) {
    await prisma.notificationDelivery.create({
      data: { companyId, moduleCode: "CORE", correlationId: `ntf-demo-${d.eventCode.toLowerCase()}`, priority: "NORMAL", ...d },
    });
  }
  console.log(`Seeded ${deliveryDefs.length} NotificationDelivery rows (Delivered/Sent/Queued/Failed/Expired).`);
}

// ---------------------------------------------------------------------------
// Config snapshot

async function seedConfigSnapshot(companyId, workflowRequests, adminUserId) {
  const existing = await prisma.configSnapshot.count({ where: { companyId } });
  if (existing > 0) return console.log("ConfigSnapshot already exists — skipping.");

  const req = workflowRequests[0];
  const content = JSON.stringify({ requestId: req.id, requestNo: req.requestNo, snapshotNote: "Demo config snapshot taken at submit time." });
  const hash = createHash("sha256").update(content).digest("hex");
  await prisma.configSnapshot.create({
    data: {
      companyId, snapshotTypeCode: "INTERVIEW_CONFIG", sourceEntityType: "WORKFLOW_REQUEST", sourceEntityId: req.id,
      triggerRequestId: req.id, contentJson: content, sha256Hash: hash, takenByUserId: adminUserId,
      note: "Demo ConfigSnapshot — captured interview config state at the time this request was submitted.",
    },
  });
  console.log("Seeded 1 ConfigSnapshot row.");
}

// ---------------------------------------------------------------------------
// Singleton configs

async function seedWhatsAppConfig(companyId) {
  const existing = await prisma.whatsAppConfig.findUnique({ where: { companyId } });
  if (existing) return console.log("WhatsAppConfig already exists for company — skipping (singleton).");
  await prisma.whatsAppConfig.create({
    data: {
      companyId, provider: "NONE", defaultCountryCode: "+91",
      notifyPayslip: false, notifyLeaveStatus: false, notifyAttendance: false, isActive: false,
    },
  });
  console.log("Seeded 1 WhatsAppConfig row (singleton, provider NONE / inactive — matches a not-yet-configured demo).");
}

async function seedUtilitySettings(companyId) {
  const existing = await prisma.utilitySettings.findUnique({ where: { companyId } });
  if (existing) return console.log("UtilitySettings already exists for company — skipping (singleton).");
  await prisma.utilitySettings.create({
    data: {
      companyId, financialYearStartMonth: 4, dateFormat: "DD-MM-YYYY", currencyCode: "INR",
      defaultCountryCode: "+91", decimalPlaces: 2, weekOffDay: 0, isActive: true,
    },
  });
  console.log("Seeded 1 UtilitySettings row (singleton).");
}

async function seedFullAndFinalConfig(companyId) {
  const existing = await prisma.fullAndFinalConfig.findUnique({ where: { companyId } });
  if (existing) return console.log("FullAndFinalConfig already exists for company — skipping (singleton).");
  await prisma.fullAndFinalConfig.create({
    data: { companyId },
  });
  console.log("Seeded 1 FullAndFinalConfig row (singleton, schema defaults).");
}

// ---------------------------------------------------------------------------

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const companyId = company.id;

  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  if (!admin) { console.error("DEMO admin login not found."); process.exit(1); }

  const employees = await prisma.employee.findMany({ where: { companyId }, orderBy: { id: "asc" } });
  const users = await prisma.user.findMany({ where: { companyId }, orderBy: { id: "asc" } });
  const gatePasses = await prisma.visitorGatePass.findMany({ where: { companyId }, orderBy: { id: "asc" } });
  const workflowRequests = await prisma.workflowRequest.findMany({ where: { companyId }, orderBy: { id: "asc" } });

  if (employees.length < 6) { console.error("Fewer than 6 Employee rows for company 1 — cannot seed safely without inventing FKs."); process.exit(1); }
  if (gatePasses.length < 5) { console.error("Fewer than 5 VisitorGatePass rows for company 1 — cannot seed VisitorScanLog safely."); process.exit(1); }
  if (workflowRequests.length < 2) { console.error("Fewer than 2 WorkflowRequest rows for company 1 — cannot seed WorkflowEscalation/ConfigSnapshot safely."); process.exit(1); }

  await seedVisitorScanLog(companyId, gatePasses, employees);
  await seedVisitorGateConfig(companyId, employees);
  await seedGnrNotificationRule(companyId, employees);

  await seedWorkflowDelegation(companyId, employees, admin.id);
  await seedWorkflowEscalation(companyId, workflowRequests, employees);

  await seedNotificationChain(companyId, employees, users);
  await seedConfigSnapshot(companyId, workflowRequests, admin.id);

  await seedWhatsAppConfig(companyId);
  await seedUtilitySettings(companyId);
  await seedFullAndFinalConfig(companyId);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
