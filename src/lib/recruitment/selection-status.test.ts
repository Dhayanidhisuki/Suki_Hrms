import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { selectionStatusProblem } from './selection-rules';

describe('selection status message', () => {
  it('allows a proposal only once documents are the current step', () => {
    expect(selectionStatusProblem('DOCUMENTS_VERIFIED')).toBeNull();
    expect(selectionStatusProblem('DOCUMENT_VERIFICATION')).toBeNull();
  });

  it('says interviews come first only for candidates still before that', () => {
    for (const s of ['NEW', 'SCREENING', 'CALL_INTERVIEW', 'INTERVIEW_SCHEDULED', 'INTERVIEW_LEVEL_2', null]) {
      expect(selectionStatusProblem(s)).toBe('The candidate must finish the interviews first.');
    }
  });

  it('never tells a candidate past selection to finish interviews', () => {
    for (const s of ['OFFER_GENERATED', 'OFFER_SENT', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'APPOINTMENT_ISSUED', 'APPOINTMENT_ACCEPTED', 'JOINING_PENDING', 'JOINING_APPROVED', 'JOINED', 'EMPLOYEE_CREATED']) {
      expect(selectionStatusProblem(s)).toBe('The final selection for this candidate is already done.');
    }
  });

  it('says so when the application is closed or on hold, or already awaiting approval', () => {
    for (const s of ['REJECTED', 'WITHDRAWN', 'CANCELLED', 'ON_HOLD']) {
      expect(selectionStatusProblem(s)).toBe('This application is closed or on hold.');
    }
    expect(selectionStatusProblem('FINAL_APPROVAL')).toBe('A selection proposal is already awaiting approval.');
  });
});
