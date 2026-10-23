import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
});

describe('mail config', () => {
  it('formats the From header', async () => {
    const { formatFrom } = await import('./mailConfig');
    expect(formatFrom('Suki HRMS', 'hr@x.com')).toBe('Suki HRMS <hr@x.com>');
    expect(formatFrom('', 'hr@x.com')).toBe('hr@x.com');
    expect(formatFrom('A "B" <c>', 'hr@x.com')).toBe('A B c <hr@x.com>');
  });

  it('builds an SMTP config with the decrypted password', async () => {
    const { configFromRow } = await import('./mailConfig');
    const { encryptField } = await import('../crypto');
    const row = {
      provider: 'SMTP', fromName: 'HR', fromAddress: 'hr@x.com', smtpHost: 'mail.x.com', smtpPort: 465, smtpSecure: true,
      smtpUser: 'u', smtpPasswordEnc: encryptField('s3cret'),
    } as never;
    const c = configFromRow(row);
    expect(c).toMatchObject({ provider: 'SMTP', source: 'database', from: 'HR <hr@x.com>', smtp: { host: 'mail.x.com', port: 465, secure: true, user: 'u', password: 's3cret' } });
  });

  it('refuses a stored password it cannot decrypt (never sends unauthenticated)', async () => {
    const { configFromRow } = await import('./mailConfig');
    const row = { provider: 'SMTP', smtpHost: 'mail.x.com', smtpUser: 'u', smtpPasswordEnc: 'bm90LWEtdmFsaWQtY2lwaGVydGV4dC1hdC1hbGwtMTIzNDU2Nzg5MA==' } as never;
    expect(configFromRow(row)).toBeNull();
  });

  it('needs every Microsoft 365 field', async () => {
    const { configFromRow } = await import('./mailConfig');
    const { encryptField } = await import('../crypto');
    const full = { provider: 'MS365', ms365TenantId: 't', ms365ClientId: 'c', ms365ClientSecretEnc: encryptField('x'), ms365Mailbox: 'hr@x.com', fromName: null, fromAddress: null } as never;
    expect(configFromRow(full)).toMatchObject({ provider: 'MS365', from: 'hr@x.com' });
    expect(configFromRow({ ...(full as object), ms365Mailbox: null } as never)).toBeNull();
  });
});
