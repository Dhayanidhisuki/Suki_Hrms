import { describe, expect, it } from 'vitest';
import { SYSTEM_STAGES, transitionError } from './status-flow';
import { letterBody } from '../letters/generate-letter';

describe('transitionError', () => {
  it('blocks an offer going Draft → Accepted (skips the approval chain)', () => {
    expect(transitionError('offer', 'Draft', 'Accepted')).toMatch(/cannot be marked Accepted/);
  });
  it('allows the real offer moves', () => {
    expect(transitionError('offer', 'Sent', 'Accepted')).toBeNull();
    expect(transitionError('offer', 'Sent', 'Expired')).toBeNull();
    expect(transitionError('offer', 'Accepted', 'Closed')).toBeNull();
  });
  it('rejects unknown statuses and no-op moves', () => {
    expect(transitionError('offer', 'Sent', 'Foo')).toMatch(/not a valid offer status/);
    expect(transitionError('appointment', 'Sent', 'Sent')).toMatch(/already Sent/);
  });
  it('keeps an accepted appointment from going back to Draft', () => {
    expect(transitionError('appointment', 'Accepted', 'Draft')).not.toBeNull();
    expect(transitionError('appointment', 'Draft', 'Sent')).toBeNull();
    expect(transitionError('appointment', 'Sent', 'Declined')).toBeNull();
  });
  it('treats the workflow stages as system-owned', () => {
    expect(SYSTEM_STAGES).toContain('EMPLOYEE_CREATED');
    expect(SYSTEM_STAGES).not.toContain('REJECTED');
  });
});

describe('offer / appointment letter wording', () => {
  const base = { companyName: 'Acme', personName: 'A B', designation: 'Engineer', department: 'IT' };
  it('prints the offer\'s own probation, not a fixed six months', () => {
    expect(letterBody('OFFER LETTER', { ...base, probationMonths: 3 }, 'OFFER_LETTER').join(' ')).toContain('three months');
    expect(letterBody('OFFER LETTER', { ...base, probationMonths: 0 }, 'OFFER_LETTER').join(' ')).not.toContain('probation');
    expect(letterBody('APPOINTMENT ORDER', { ...base, probationMonths: 12 }, 'APPOINTMENT_LETTER').join(' ')).toContain('twelve months');
  });
  it('adds manager and site when the offer has them', () => {
    const lines = letterBody('APPOINTMENT ORDER', { ...base, reportingManager: 'C D', workLocation: 'Chennai' }, 'APPOINTMENT_LETTER').join(' ');
    expect(lines).toContain('report to C D');
    expect(lines).toContain('Chennai');
  });
});
