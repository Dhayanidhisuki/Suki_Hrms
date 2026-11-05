/**
 * Recruitment Status master — the one list of lifecycle statuses the module
 * writes (BRD §12.10). Pure data, no Prisma import, so both the seed script
 * (prisma/seed-recruitment.ts) and the API helpers
 * (src/lib/recruitment/status-transitions.ts) read the same definitions.
 *
 * Every `statusCode` an API route writes to a candidate must be in here;
 * `ensureRecruitmentStatus()` creates a missing row from this list instead
 * of silently skipping the transition.
 */

export interface RecruitmentStatusDef {
  statusCode: string;
  statusName: string;
  stageCategory: 'Screening' | 'Interview' | 'Verification' | 'Selection' | 'Offer' | 'Joining';
  sequence: number;
  isTerminal: boolean;
  color: string;
  description?: string;
}

export const RECRUITMENT_STATUS_DEFS: readonly RecruitmentStatusDef[] = [
  { sequence: 1, statusCode: 'NEW', statusName: 'New', stageCategory: 'Screening', isTerminal: false, color: '#3b82f6' },
  { sequence: 2, statusCode: 'SCREENING', statusName: 'Screening', stageCategory: 'Screening', isTerminal: false, color: '#3b82f6' },
  { sequence: 3, statusCode: 'CALL_INTERVIEW', statusName: 'Call Cleared', stageCategory: 'Screening', isTerminal: false, color: '#f59e0b' },
  { sequence: 4, statusCode: 'INTERVIEW_SCHEDULED', statusName: 'Interview Scheduled', stageCategory: 'Interview', isTerminal: false, color: '#8b5cf6' },
  { sequence: 5, statusCode: 'INTERVIEW_LEVEL_1', statusName: 'Interview Level 1', stageCategory: 'Interview', isTerminal: false, color: '#8b5cf6' },
  { sequence: 6, statusCode: 'INTERVIEW_LEVEL_2', statusName: 'Interview Level 2', stageCategory: 'Interview', isTerminal: false, color: '#8b5cf6' },
  { sequence: 7, statusCode: 'INTERVIEW_LEVEL_3', statusName: 'Interview Level 3', stageCategory: 'Interview', isTerminal: false, color: '#8b5cf6' },
  { sequence: 8, statusCode: 'DOCUMENT_VERIFICATION', statusName: 'Document Verification', stageCategory: 'Verification', isTerminal: false, color: '#f59e0b' },
  {
    sequence: 9, statusCode: 'DOCUMENTS_VERIFIED', statusName: 'Documents Verified', stageCategory: 'Verification', isTerminal: false, color: '#10b981',
    description: 'All uploaded documents verified — ready for final selection.',
  },
  { sequence: 10, statusCode: 'FINAL_APPROVAL', statusName: 'Awaiting Selection Approval', stageCategory: 'Selection', isTerminal: false, color: '#f59e0b' },
  { sequence: 11, statusCode: 'OFFER_GENERATED', statusName: 'Offer Generated', stageCategory: 'Offer', isTerminal: false, color: '#10b981' },
  { sequence: 12, statusCode: 'OFFER_SENT', statusName: 'Offer Sent', stageCategory: 'Offer', isTerminal: false, color: '#10b981' },
  { sequence: 13, statusCode: 'OFFER_ACCEPTED', statusName: 'Offer Accepted', stageCategory: 'Offer', isTerminal: false, color: '#10b981' },
  { sequence: 14, statusCode: 'OFFER_REJECTED', statusName: 'Offer Declined', stageCategory: 'Offer', isTerminal: false, color: '#ef4444', description: 'Candidate declined or the offer expired — revise or close.' },
  { sequence: 15, statusCode: 'APPOINTMENT_DRAFT', statusName: 'Joining Letter Draft', stageCategory: 'Offer', isTerminal: false, color: '#f59e0b' },
  { sequence: 16, statusCode: 'APPOINTMENT_ISSUED', statusName: 'Joining Letter Issued', stageCategory: 'Offer', isTerminal: false, color: '#10b981' },
  { sequence: 17, statusCode: 'APPOINTMENT_ACCEPTED', statusName: 'Joining Letter Accepted', stageCategory: 'Offer', isTerminal: false, color: '#10b981' },
  { sequence: 18, statusCode: 'JOINING_PENDING', statusName: 'Joining Pending', stageCategory: 'Joining', isTerminal: false, color: '#f59e0b' },
  { sequence: 19, statusCode: 'JOINING_APPROVAL', statusName: 'Joining Approval', stageCategory: 'Joining', isTerminal: false, color: '#f59e0b' },
  { sequence: 20, statusCode: 'JOINING_APPROVED', statusName: 'Joining Approved', stageCategory: 'Joining', isTerminal: false, color: '#10b981' },
  { sequence: 21, statusCode: 'JOINED', statusName: 'Joined', stageCategory: 'Joining', isTerminal: false, color: '#10b981' },
  { sequence: 22, statusCode: 'EMPLOYEE_CREATED', statusName: 'Employee Created', stageCategory: 'Joining', isTerminal: false, color: '#10b981' },
  { sequence: 90, statusCode: 'REJECTED', statusName: 'Rejected', stageCategory: 'Screening', isTerminal: true, color: '#ef4444' },
  { sequence: 91, statusCode: 'ON_HOLD', statusName: 'On Hold', stageCategory: 'Screening', isTerminal: true, color: '#f59e0b' },
  { sequence: 92, statusCode: 'WITHDRAWN', statusName: 'Withdrawn', stageCategory: 'Screening', isTerminal: true, color: '#6b7280' },
  { sequence: 93, statusCode: 'CANCELLED', statusName: 'Cancelled', stageCategory: 'Screening', isTerminal: true, color: '#6b7280' },
];

export type RecruitmentStatusCode = (typeof RECRUITMENT_STATUS_DEFS)[number]['statusCode'];

export function findStatusDef(code: string): RecruitmentStatusDef | undefined {
  return RECRUITMENT_STATUS_DEFS.find((d) => d.statusCode === code);
}
