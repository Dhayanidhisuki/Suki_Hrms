/**
 * Payslip facts captured on a payroll line: the account number is sealed so
 * whole-row payroll APIs never carry it, and the payslip prefers the captured
 * values over today's. No database.
 */

import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { openAccountNo, parseLeaveBalanceFacts, payslipFactsFor, sealAccountNo } from './payslip-facts';

beforeAll(() => {
  process.env.ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
});

const live = { bankAccountNo: '99990000111', bankName: 'New Bank', leaveBalances: [{ label: 'CL', days: 2 }] };

describe('payslip facts', () => {
  it('seals the account number out of the shared decrypt-on-read prefix', () => {
    const sealed = sealAccountNo('50100223344556')!;
    expect(sealed.startsWith('pslip:v1:')).toBe(true);
    expect(sealed.startsWith('enc:v1:')).toBe(false);
    expect(sealed).not.toContain('50100223344556');
    expect(openAccountNo(sealed)).toBe('50100223344556');
    expect(openAccountNo('50100223344556')).toBeNull();
    expect(sealAccountNo(null)).toBeNull();
  });

  it('prints what was captured at approval, not today', () => {
    const line = {
      bankAccountEnc: sealAccountNo('50100223344556'),
      bankName: 'Old Bank',
      leaveBalanceJson: JSON.stringify([{ label: 'CL', days: 6 }, { label: 'EL', days: 12.5 }]),
      factsCapturedAt: new Date(),
    };
    expect(payslipFactsFor(line, live)).toEqual({
      bankAccountNo: '50100223344556',
      bankName: 'Old Bank',
      leaveBalances: [{ label: 'CL', days: 6 }, { label: 'EL', days: 12.5 }],
    });
  });

  it('reads live values for runs approved before the capture existed', () => {
    expect(payslipFactsFor({ bankAccountEnc: null, bankName: null, leaveBalanceJson: null, factsCapturedAt: null }, live)).toEqual(live);
  });

  it('falls back to the live account when none was captured, never a blank', () => {
    const f = payslipFactsFor({ bankAccountEnc: null, bankName: null, leaveBalanceJson: '[]', factsCapturedAt: new Date() }, live);
    expect(f.bankAccountNo).toBe('99990000111');
    expect(f.bankName).toBe('New Bank');
    expect(f.leaveBalances).toEqual([]);
  });

  it('ignores a damaged leave snapshot', () => {
    expect(parseLeaveBalanceFacts('not json')).toBeNull();
    expect(parseLeaveBalanceFacts('{"a":1}')).toBeNull();
  });
});
