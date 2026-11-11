import { describe, expect, it } from 'vitest';
import { computeFlow, type FlowFacts } from './flow';

const noDocs = { ok: true, missing: [], notVerified: [], requiredCount: 0 };

const base: FlowFacts = {
  candidateId: 7,
  statusCode: 'NEW',
  statusName: 'New',
  converted: false,
  lastCallOutcome: null,
  openInterview: null,
  pendingOverrideId: null,
  nextLevel: { name: 'Level 1', retry: false, mandatory: true },
  offer: null,
  appointment: null,
  joining: null,
  checklistPending: 0,
  docsBeforeOffer: noDocs,
  docsBeforeJoining: noDocs,
};

const run = (over: Partial<FlowFacts>) => computeFlow({ ...base, ...over });
const open = { id: 3, levelName: 'Level 1', scheduledDate: '2026-11-05', startTime: '10:30', interviewerId: 9, interviewerName: 'Asha Rao' };
const badDocs = { ok: false, missing: ['PAN'], notVerified: ['Aadhaar'], requiredCount: 2 };

describe('computeFlow', () => {
  it('walks the stages in order, one action each', () => {
    expect(run({}).stage).toBe('applied');
    expect(run({}).action?.label).toBe('Log Screening Call');

    expect(run({ statusCode: 'SCREENING', lastCallOutcome: 'Call Back' }).stage).toBe('screening');
    expect(run({ statusCode: 'SCREENING', lastCallOutcome: 'Call Back' }).action?.label).toBe('Log Screening Call');

    const cleared = run({ statusCode: 'CALL_INTERVIEW' });
    expect(cleared.stage).toBe('screening');
    expect(cleared.action?.label).toBe('Schedule Interview');

    const toSchedule = run({ statusCode: 'INTERVIEW_LEVEL_2', nextLevel: { name: 'Level 2', retry: false, mandatory: true } });
    expect(toSchedule.stage).toBe('interview');
    expect(toSchedule.statusText).toBe('Level 2 — not scheduled');

    const toEvaluate = run({ statusCode: 'INTERVIEW_SCHEDULED', openInterview: open });
    expect(toEvaluate.stage).toBe('evaluation');
    expect(toEvaluate.action?.owner).toBe('interviewer');
    expect(toEvaluate.waitingOn).toBe('Waiting for Asha Rao to evaluate');
    expect(toEvaluate.interviewerEmployeeId).toBe(9);

    expect(run({ statusCode: 'DOCUMENT_VERIFICATION', docsBeforeOffer: badDocs }).action?.label).toBe('Verify Documents');
    expect(run({ statusCode: 'DOCUMENTS_VERIFIED' }).action?.label).toBe('Propose Selection');

    const draft = { id: 1, offerNo: 'O1', status: 'Draft', acceptedAt: null };
    expect(run({ statusCode: 'FINAL_APPROVAL', offer: draft }).stage).toBe('selection');
    expect(run({ statusCode: 'FINAL_APPROVAL', offer: draft }).action?.owner).toBe('approver');

    expect(run({ offer: { ...draft, status: 'Pending Offer' } }).action?.label).toBe('Generate Offer');
    expect(run({ offer: { ...draft, status: 'Generated' } }).action?.label).toBe('Send Offer');
    expect(run({ offer: { ...draft, status: 'Sent' } }).action?.label).toBe('Record Candidate Response');

    const acceptedOffer = { ...draft, status: 'Accepted', acceptedAt: '2026-11-04' };
    expect(run({ offer: acceptedOffer, docsBeforeJoining: badDocs }).action?.label).toBe('Collect Joining Documents');
    expect(run({ offer: acceptedOffer }).action?.label).toBe('Issue Joining Letter');
    expect(run({ offer: acceptedOffer, appointment: { apptNo: 'A1', status: 'Draft' } }).action?.label).toBe('Send Joining Letter');
    expect(run({ offer: acceptedOffer, appointment: { apptNo: 'A1', status: 'Sent' } }).action?.label).toBe('Record Letter Acceptance');
    expect(run({ offer: acceptedOffer, appointment: { apptNo: 'A1', status: 'Accepted' } }).action?.label).toBe('Start Joining');

    const pendingJoin = { id: 1, approvalStatus: 'Pending', joiningStatus: 'Joining Pending' };
    expect(run({ offer: acceptedOffer, joining: pendingJoin, checklistPending: 3 }).action?.label).toBe('Complete Checklist');
    expect(run({ offer: acceptedOffer, joining: pendingJoin }).action?.label).toBe('Approve Joining');
    expect(run({ offer: acceptedOffer, joining: { ...pendingJoin, approvalStatus: 'Approved' } }).action?.label).toBe('Convert to Employee');

    const finished = run({ converted: true, statusCode: 'EMPLOYEE_CREATED' });
    expect(finished.stage).toBe('employee');
    expect(finished.done).toBe(true);
    expect(finished.action).toBeNull();
  });

  // The mismatches on the old pipeline, each from a real row.
  it('does not trust a status with no interview behind it (Karan Patel)', () => {
    const f = run({ statusCode: 'INTERVIEW_SCHEDULED', nextLevel: { name: 'Level 1', retry: false, mandatory: true } });
    expect(f.statusText).toBe('Level 1 — not scheduled');
    expect(f.action?.label).toBe('Schedule Interview');
  });

  it('never calls an unconverted candidate Joined (APP-2026-0002)', () => {
    const f = run({ statusCode: 'JOINED', offer: { id: 1, offerNo: 'O', status: 'Accepted', acceptedAt: '2026-01-01' }, joining: { id: 1, approvalStatus: 'Approved', joiningStatus: 'Joined' } });
    expect(f.statusText).toBe('Joining approved — not yet an employee');
    expect(f.action?.label).toBe('Convert to Employee');
  });

  it('a rejected selection proposal goes back to Propose Selection, not Revise Offer', () => {
    const f = run({ statusCode: 'DOCUMENTS_VERIFIED', offer: { id: 1, offerNo: 'O', status: 'Rejected', acceptedAt: null } });
    expect(f.action?.label).toBe('Propose Selection');
  });

  it('a declined offer is Revise Offer', () => {
    const f = run({ statusCode: 'OFFER_REJECTED', offer: { id: 1, offerNo: 'O', status: 'Rejected', acceptedAt: null } });
    expect(f.action?.label).toBe('Revise Offer');
  });

  it('closed candidates have no action, whatever else is on record', () => {
    for (const statusCode of ['REJECTED', 'ON_HOLD', 'WITHDRAWN', 'CANCELLED']) {
      const f = run({ statusCode, openInterview: open });
      expect(f.closed).toBe(true);
      expect(f.stage).toBe('closed');
      expect(f.action).toBeNull();
    }
  });

  it('holds the candidate while an override waits', () => {
    const f = run({ statusCode: 'INTERVIEW_LEVEL_1', pendingOverrideId: 5 });
    expect(f.stage).toBe('evaluation');
    expect(f.waitingOn).toBe('Waiting for override approval');
  });

  it('moves on when every level is passed but the status lagged', () => {
    expect(run({ statusCode: 'INTERVIEW_LEVEL_3', nextLevel: null }).action?.label).toBe('Propose Selection');
    expect(run({ statusCode: 'INTERVIEW_LEVEL_3', nextLevel: null, docsBeforeOffer: badDocs }).action?.label).toBe('Verify Documents');
  });

  it('says so when a later status has no record behind it', () => {
    const f = run({ statusCode: 'OFFER_SENT', statusName: 'Offer Sent' });
    expect(f.action?.label).toBe('Propose Selection');
    expect(f.note).toContain('no offer or joining record');
  });
});

describe('computeFlow — internship track', () => {
  const intern = (internship: NonNullable<FlowFacts['intern']>['internship'] = null): FlowFacts['intern'] => ({ track: true, internship });
  const record = (status: string, acceptanceIssued = false, completionIssued = false) => ({ id: 4, internId: 'INT-2026-0004', status, acceptanceIssued, completionIssued });

  it('takes interns through the same interview rounds and documents', () => {
    const f = run({ statusCode: 'INTERVIEW_LEVEL_1', intern: intern() });
    expect(f.action?.label).toBe('Schedule Interview');
    expect(f.track).toBe('intern');
    expect(run({ statusCode: 'DOCUMENT_VERIFICATION', docsBeforeOffer: badDocs, intern: intern() }).action?.label).toBe('Verify Documents');
  });

  it('offers Create Internship where a full-time hire gets Propose Selection', () => {
    const f = run({ statusCode: 'DOCUMENTS_VERIFIED', intern: intern() });
    expect(f.stage).toBe('internship');
    expect(f.action?.label).toBe('Create Internship');
    expect(f.action?.href).toBe('/recruitment/internship?candidateId=7&new=1');
    expect(run({ statusCode: 'INTERVIEW_LEVEL_2', nextLevel: null, intern: intern() }).action?.label).toBe('Create Internship');
    expect(run({ statusCode: 'DOCUMENTS_VERIFIED' }).action?.label).toBe('Propose Selection');
  });

  it('walks the internship itself', () => {
    const at = (r: ReturnType<typeof record>) => run({ statusCode: 'DOCUMENTS_VERIFIED', intern: intern(r) });
    expect(at(record('Applied')).action?.label).toBe('Issue Acceptance Letter');
    expect(at(record('Accepted', true)).action?.label).toBe('Start Internship');
    expect(at(record('Active', true)).action?.label).toBe('Mark Completed');
    expect(at(record('Completed', true)).action?.label).toBe('Issue Completion Certificate');
    const done = at(record('Completed', true, true));
    expect(done.done).toBe(true);
    expect(done.action).toBeNull();
    expect(at(record('Terminated', true)).closed).toBe(true);
  });

  it('a converted intern continues as a full-time hire', () => {
    const f = run({ statusCode: 'DOCUMENTS_VERIFIED', intern: { track: false, internship: record('Converted', true, true) } });
    expect(f.track).toBe('employee');
    expect(f.action?.label).toBe('Propose Selection');
  });
});
