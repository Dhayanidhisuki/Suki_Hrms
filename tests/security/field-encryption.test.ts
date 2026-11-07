import { describe, expect, it } from 'vitest';
import { aadhaarHash, decryptResult, encryptArgs, ENC_PREFIX, maskSensitiveFields } from '@/lib/fieldEncryption';
import { isMaskedValue, maskValue } from '@/lib/crypto';

describe('field encryption', () => {
  it('encrypts a bank account on create and decrypts it on read', () => {
    const args = { data: { employeeId: 1, accountNumber: '123456789012', ifscCode: 'SBIN0001' } };
    encryptArgs('EmployeeBankDetail', 'create', args);
    expect(args.data.accountNumber.startsWith(ENC_PREFIX)).toBe(true);
    expect(args.data.ifscCode).toBe('SBIN0001');
    const read = decryptResult({ ...args.data });
    expect(read.accountNumber).toBe('123456789012');
  });

  it('encrypts nested writes (employee.create → bankDetail.create) and upserts', () => {
    const args = { data: { firstName: 'A', bankDetail: { create: { accountNumber: '998877' } } } };
    encryptArgs('Employee', 'create', args);
    expect(args.data.bankDetail.create.accountNumber.startsWith(ENC_PREFIX)).toBe(true);

    const up = { where: { employeeId: 1 }, create: { employeeId: 1, accountNumber: '111' }, update: { accountNumber: '222' } };
    encryptArgs('EmployeeBankDetail', 'upsert', up);
    expect(decryptResult(up.create).accountNumber).toBe('111');
    expect(decryptResult(up.update).accountNumber).toBe('222');
  });

  it('sets the Candidate aadhaarHash used by the duplicate check', () => {
    const args = { data: { firstName: 'C', aadhaar: '1234 5678 9012' } as Record<string, unknown> };
    encryptArgs('Candidate', 'create', args);
    expect(String(args.data.aadhaar).startsWith(ENC_PREFIX)).toBe(true);
    expect(args.data.aadhaarHash).toBe(aadhaarHash('123456789012'));
  });

  it('leaves legacy plaintext values readable and never double-encrypts', () => {
    expect(decryptResult({ accountNumber: '5551234' }).accountNumber).toBe('5551234');
    const args = { data: { accountNumber: '42424242' } };
    encryptArgs('EmployeeBankDetail', 'update', args);
    const once = args.data.accountNumber;
    encryptArgs('EmployeeBankDetail', 'update', args);
    expect(args.data.accountNumber).toBe(once);
  });

  it('decrypts inside nested includes and arrays (and keeps Dates intact)', () => {
    const args = { data: { accountNumber: '777000' } };
    encryptArgs('EmployeeBankDetail', 'create', args);
    const when = new Date('2026-11-07T00:00:00Z');
    const rows = decryptResult([{ id: 1, at: when, employee: { bankDetail: { accountNumber: args.data.accountNumber } } }]);
    expect(rows[0].employee.bankDetail.accountNumber).toBe('777000');
    expect(rows[0].at).toBe(when);
  });

  it('a masked value posted back from a form is recognised as "unchanged"', () => {
    expect(isMaskedValue(maskValue('123456789012'))).toBe(true);
    expect(isMaskedValue('123456789012')).toBe(false);
  });


  it('masks Aadhaar / bank numbers anywhere in an API response', () => {
    const body = maskSensitiveFields({ id: 1, aadhaar: '123456789012', esi: { bankAccount: '998877665544' }, list: [{ accountNumber: '1234567' }], name: 'A' });
    expect(body.aadhaar).toBe('XXXXXXXX9012');
    expect(body.esi.bankAccount).toBe('XXXXXXXX5544');
    expect(body.list[0].accountNumber).toBe('XXX4567');
    expect(body.name).toBe('A');
  });

  it('a masked number posted back by a form never overwrites the stored one', () => {
    const args = { data: { aadhaar: 'XXXXXXXX9012', firstName: 'C' } as Record<string, unknown> };
    encryptArgs('Candidate', 'update', args);
    expect('aadhaar' in args.data).toBe(false);
    expect('aadhaarHash' in args.data).toBe(false);
    expect(args.data.firstName).toBe('C');
  });
});
