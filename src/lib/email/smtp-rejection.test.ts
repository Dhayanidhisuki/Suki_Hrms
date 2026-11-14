import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const { isReservedAddress, isHardRejection } = await import('./smtpTransport');

describe('isReservedAddress', () => {
  it('flags RFC 2606 / 6761 test domains', () => {
    for (const a of ['zz.user@example.com', 'a@EXAMPLE.org', 'b@mail.example.net', 'c@demo.test', 'd@x.invalid', 'e@localhost', 'f@foo.example', 'g@hr.demo-hrms.test']) {
      expect(isReservedAddress(a)).toBe(true);
    }
  });
  it('lets real domains through', () => {
    for (const a of ['hr@sukisoft.com', 'x@gmail.com', 'y@examples.com', 'z@myexample.com', 'w@test.sukisoft.com']) {
      expect(isReservedAddress(a)).toBe(false);
    }
  });
});

describe('isHardRejection', () => {
  it('treats a 5xx refusal as final', () => {
    expect(isHardRejection({ responseCode: 501, message: '501 5.1.5 Recipient address reserved' })).toBe(true);
    expect(isHardRejection({ responseCode: 550 })).toBe(true);
  });
  it('keeps sign-in, temporary and connection failures retryable', () => {
    expect(isHardRejection({ responseCode: 535 })).toBe(false);
    expect(isHardRejection({ responseCode: 451 })).toBe(false);
    expect(isHardRejection(new Error('TLS handshake timed out'))).toBe(false);
    expect(isHardRejection(null)).toBe(false);
  });
});
