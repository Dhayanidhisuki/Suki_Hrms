/**
 * Every notification event the application code can raise. A company that is
 * missing one (older database, partial seeding, a new company) gets it created
 * automatically — when the code raises it (notify) and when Masters → Mail
 * Templates is opened — so it shows up there for the admin to write.
 *
 * A new row has no wording and its email is off: no text is written into the
 * code; whoever has permission writes the mail on the page and switches it on.
 */

import { prisma } from '@/lib/prisma';

export interface EventDef { code: string; name: string; moduleCode: string; recipients: string; category?: string }

const ESS: [key: string, module: string, noun: string][] = [
  ['LEAVE', 'LEAV', 'Leave application'], ['PERMISSION', 'ATTN', 'Permission request'], ['MISPUNCH', 'ATTN', 'Mis-punch request'],
  ['OT', 'ATTN', 'Overtime request'], ['COMP_OFF', 'LEAV', 'Comp-off request'], ['SHIFT_CHANGE', 'ATTN', 'Shift change request'],
  ['WFH', 'ATTN', 'Work from home request'], ['ON_DUTY', 'ATTN', 'On-duty request'], ['VISITOR_PASS', 'ESSV', 'Visitor pass request'],
];

export const EVENT_REGISTRY: EventDef[] = [
  ...ESS.flatMap(([key, moduleCode, noun]) => [
    { code: `${key}_SUBMITTED`, name: `${noun} submitted`, moduleCode, recipients: key === 'VISITOR_PASS' ? 'SUBJECT_EMPLOYEE' : 'REQUESTER_MANAGER_L1' },
    { code: `${key}_APPROVED`, name: `${noun} approved`, moduleCode, recipients: key === 'VISITOR_PASS' ? 'REQUESTER,SUBJECT_EMPLOYEE' : 'SUBJECT_EMPLOYEE' },
    { code: `${key}_REJECTED`, name: `${noun} rejected`, moduleCode, recipients: key === 'VISITOR_PASS' ? 'REQUESTER,SUBJECT_EMPLOYEE' : 'SUBJECT_EMPLOYEE' },
    { code: `${key}_CANCELLED`, name: `${noun} cancelled`, moduleCode, recipients: key === 'VISITOR_PASS' ? 'SUBJECT_EMPLOYEE,REQUESTER' : 'SUBJECT_EMPLOYEE,REQUESTER_MANAGER_L1', category: 'INFORMATIONAL' },
  ]),
  { code: 'LEAVE_CONFLICT', name: 'Attendance punched on an approved leave day', moduleCode: 'LEAV', recipients: 'ROLE:hr-admin' },
  { code: 'LEAVE_CONFLICT_RESOLVED', name: 'Leave-day punch decided by HR', moduleCode: 'LEAV', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'SHIFT_CHANGE_UNMATCHED', name: 'Punch-in outside every shift tolerance', moduleCode: 'ATTN', recipients: 'ROLE:hr-admin' },
  { code: 'PAYSLIP_PUBLISHED', name: 'Payslip published', moduleCode: 'PAYR', recipients: 'SUBJECT_EMPLOYEE', category: 'INFORMATIONAL' },
  { code: 'WF_PENDING_APPROVAL', name: 'Approval pending on you', moduleCode: 'PLAT', recipients: 'CURRENT_APPROVERS' },
  { code: 'WF_APPROVED', name: 'Request approved', moduleCode: 'PLAT', recipients: 'REQUESTER,SUBJECT_EMPLOYEE' },
  { code: 'WF_REJECTED', name: 'Request rejected', moduleCode: 'PLAT', recipients: 'REQUESTER,SUBJECT_EMPLOYEE' },
  { code: 'WF_RETURNED', name: 'Request returned for correction', moduleCode: 'PLAT', recipients: 'REQUESTER' },
  { code: 'WF_ESCALATED', name: 'Request escalated', moduleCode: 'PLAT', recipients: 'CURRENT_APPROVERS,REQUESTER' },
  { code: 'WF_ESCALATION_EXHAUSTED', name: 'Escalation chain exhausted', moduleCode: 'PLAT', recipients: 'ROLE:hr-admin,ROLE:company-admin' },
  { code: 'WF_DELEGATION_ACTIVE', name: 'Delegation of authority active', moduleCode: 'PLAT', recipients: 'REQUESTER,SUBJECT_EMPLOYEE' },
  { code: 'EMPLOYEE_CREATED', name: 'Employee created', moduleCode: 'CORE', recipients: 'ROLE:hr-admin' },
  { code: 'EMPLOYEE_REHIRED', name: 'Employee rehired', moduleCode: 'CORE', recipients: 'ROLE:hr-admin' },
  { code: 'EMPLOYEE_STATE_CHANGED', name: 'Employee lifecycle state changed', moduleCode: 'CORE', recipients: 'SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'EMPLOYEE_JOB_CHANGED', name: 'Employee job details changed', moduleCode: 'CORE', recipients: 'SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'DOCUMENT_UPLOADED', name: 'Document uploaded', moduleCode: 'PLAT', recipients: 'ROLE:hr-admin' },
  { code: 'DOCUMENT_VERIFIED', name: 'Document verified', moduleCode: 'PLAT', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'DOCUMENT_REJECTED', name: 'Document rejected', moduleCode: 'PLAT', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'DOCUMENT_RESUBMISSION_REQUESTED', name: 'Document re-upload requested', moduleCode: 'PLAT', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'DOCUMENT_EXPIRY_ALERT', name: 'Document expiring', moduleCode: 'PLAT', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'ANNOUNCEMENT_PUBLISHED', name: 'Announcement published', moduleCode: 'PLAT', recipients: '', category: 'INFORMATIONAL' },
  { code: 'TNA_SUBMITTED', name: 'Training need submitted', moduleCode: 'TRDV', recipients: 'ROLE:hr-admin,ROLE:company-admin' },
  { code: 'TNA_APPROVED', name: 'Training need approved', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1' },
  { code: 'TNA_REJECTED', name: 'Training need rejected', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1' },
  { code: 'TNA_RETURNED', name: 'Training need returned for correction', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1' },
  { code: 'NOMINATION_SUBMITTED', name: 'Training nomination submitted', moduleCode: 'TRDV', recipients: 'SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'NOMINATION_APPROVED', name: 'Training nomination approved', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'NOMINATION_REJECTED', name: 'Training nomination rejected', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'NOMINATION_RETURNED', name: 'Training nomination returned for correction', moduleCode: 'TRDV', recipients: 'SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'TRAINING_SCHEDULED', name: 'Training scheduled', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'TRAINING_REMINDER', name: 'Training reminder', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1' },
  { code: 'TRAINING_COMPLETED', name: 'Training completed', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'FEEDBACK_PENDING', name: 'Training feedback pending', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'INDUCTION_ASSIGNED', name: 'Induction program assigned', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1' },
  { code: 'EFFECTIVENESS_PENDING', name: 'Training effectiveness evaluation due', moduleCode: 'TRDV', recipients: 'SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'CERT_EXPIRING', name: 'Certification expiring', moduleCode: 'TRDV', recipients: 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1,ROLE:hr-admin' },
  { code: 'EXTERNAL_STATUS_CHANGED', name: 'External training status changed', moduleCode: 'TRDV', recipients: 'ROLE:hr-admin,ROLE:company-admin' },
  { code: 'PLAN_STATUS_CHANGED', name: 'Training plan status changed', moduleCode: 'TRDV', recipients: 'ROLE:hr-admin,ROLE:company-admin' },
  { code: 'FNF_SUBMITTED', name: 'F&F submitted for approval', moduleCode: 'FNFS', recipients: 'ROLE:hr-admin,SUBJECT_MANAGER_L1' },
  { code: 'FNF_MANAGER_APPROVED', name: 'F&F manager approved', moduleCode: 'FNFS', recipients: 'ROLE:hr-admin' },
  { code: 'FNF_APPROVED', name: 'F&F HR approved', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE,ROLE:hr-admin' },
  { code: 'FNF_FINANCE_VERIFIED', name: 'F&F finance verified', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE,ROLE:hr-admin' },
  { code: 'FNF_REJECTED', name: 'F&F rejected', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE,ROLE:hr-admin' },
  { code: 'FNF_PAID', name: 'F&F marked paid', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'FNF_COMPLETED', name: 'F&F completed', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE' },
  { code: 'FNF_CANCELLED', name: 'F&F cancelled', moduleCode: 'FNFS', recipients: 'ROLE:hr-admin' },
  { code: 'FNF_ON_HOLD', name: 'F&F put on hold', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE,ROLE:hr-admin' },
  { code: 'FNF_REOPENED', name: 'F&F reopened', moduleCode: 'FNFS', recipients: 'SUBJECT_EMPLOYEE,ROLE:hr-admin' },
];

const BY_CODE = new Map(EVENT_REGISTRY.map((e) => [e.code, e]));

/** "PLAN_STATUS_CHANGED" → "Plan status changed", for an event the registry doesn't know. */
const nameFromCode = (code: string) => code.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function rowFor(companyId: number, def: EventDef) {
  return {
    companyId, code: def.code, name: def.name.slice(0, 120), moduleCode: def.moduleCode.slice(0, 4),
    category: def.category ?? 'TRANSACTIONAL', defaultRecipients: def.recipients || null,
    // No wording exists yet: in-app and email stay off until someone writes it.
    inAppEnabled: false, emailEnabled: false,
  };
}

/** Create any registry event the company doesn't have yet. Returns how many were added. */
export async function ensureRegisteredEvents(companyId: number): Promise<number> {
  const have = new Set((await prisma.notificationEvent.findMany({ where: { companyId }, select: { code: true } })).map((e) => e.code));
  const missing = EVENT_REGISTRY.filter((e) => !have.has(e.code));
  let added = 0;
  for (const def of missing) {
    try {
      await prisma.notificationEvent.create({ data: rowFor(companyId, def) });
      added++;
    } catch {
      /* created concurrently — fine */
    }
  }
  return added;
}

/** An event raised by the code that the company doesn't have: register it (off, no wording). */
export async function registerMissingEvent(companyId: number, code: string) {
  const def = BY_CODE.get(code) ?? { code, name: nameFromCode(code), moduleCode: 'PLAT', recipients: '' };
  try {
    return await prisma.notificationEvent.create({ data: rowFor(companyId, def) });
  } catch {
    return prisma.notificationEvent.findFirst({ where: { companyId, code } });
  }
}
