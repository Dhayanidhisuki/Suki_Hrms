/**
 * Birthday mails + popup data (2026-11-19) and the rotational punch-mail
 * timing. No database: prisma and the mail helpers are mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Emp = { id: number; employeeCode: string; firstName: string; lastName: string; officeEmail: string | null; profilePhotoPath: string | null; personalDetails: { dateOfBirth: Date } | null; jobInfos: { department: { name: string } | null; designation: { name: string } | null }[] };
let employees: Emp[] = [];
const sent: { to: string; subject: string; attachments: { cid?: string }[] }[] = [];
let enabledCodes = new Set(['BIRTHDAY_WISHES', 'BIRTHDAY_TODAY_ALL']);
const logs: { kind: string; runKey: string }[] = [];

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: {
      findMany: async ({ select }: { select: Record<string, unknown> }) =>
        select.personalDetails ? employees.filter((e) => e.personalDetails) : employees.map((e) => ({ id: e.id, firstName: e.firstName, officeEmail: e.officeEmail })),
      findUnique: async ({ where }: { where: { id: number } }) => (employees.find((e) => e.id === where.id)?.profilePhotoPath ? { profilePhoto: Buffer.from('PNGDATA'), profilePhotoMime: 'image/png' } : null),
    },
    attendanceMailLog: {
      create: async ({ data }: { data: { kind: string; runKey: string } }) => {
        if (logs.some((l) => l.kind === data.kind && l.runKey === data.runKey)) throw Object.assign(new Error('dup'), { code: 'P2002' });
        logs.push(data);
        return { id: logs.length };
      },
      update: async () => ({}),
    },
  },
}));
vi.mock('@/lib/email/sendEmail', () => ({
  sendEmail: async (m: { to: string; subject: string; attachments: { cid?: string }[] }) => { sent.push(m); return { ok: true }; },
}));
vi.mock('@/lib/email/mail-template', async () => {
  const actual = await vi.importActual<typeof import('@/lib/email/mail-template')>('@/lib/email/mail-template');
  return {
    ...actual,
    effectiveTemplate: async (_c: number, t: { code: string; defaults: object }) => ({ ...t.defaults, isEnabled: enabledCodes.has(t.code) }),
    renderSystemMail: async (_c: number, code: string, vars: Record<string, string>) =>
      enabledCodes.has(code) ? { subject: `${code}:${vars.FirstName ?? vars.BirthdayNames}`, html: '', text: '', attachments: [] } : null,
  };
});

const { isBirthdayOn } = await import('@/lib/birthdays');
const { joinNames, runBirthdayMails } = await import('@/lib/birthdayMail');
const { punchMailDue } = await import('@/lib/attendanceMail/punchMail');
const { renderBody } = await import('@/lib/email/mail-template');

const emp = (id: number, first: string, dob: string | null, over: Partial<Emp> = {}): Emp => ({
  id, employeeCode: `E${id}`, firstName: first, lastName: 'K', officeEmail: `${first.toLowerCase()}@x.com`, profilePhotoPath: null,
  personalDetails: dob ? { dateOfBirth: new Date(`${dob}T00:00:00Z`) } : null,
  jobInfos: [{ department: { name: 'Projects' }, designation: { name: 'Engineer' } }], ...over,
});

beforeEach(() => {
  sent.length = 0; logs.length = 0;
  enabledCodes = new Set(['BIRTHDAY_WISHES', 'BIRTHDAY_TODAY_ALL']);
});

describe('isBirthdayOn', () => {
  it('matches month and day, any year', () => {
    expect(isBirthdayOn(new Date('1995-11-19T00:00:00Z'), '2026-11-19')).toBe(true);
    expect(isBirthdayOn(new Date('1995-11-20T00:00:00Z'), '2026-11-19')).toBe(false);
  });
  it('29 Feb is celebrated on 28 Feb in a non-leap year only', () => {
    const leapling = new Date('2000-02-29T00:00:00Z');
    expect(isBirthdayOn(leapling, '2027-02-28')).toBe(true);
    expect(isBirthdayOn(leapling, '2028-02-28')).toBe(false);
    expect(isBirthdayOn(leapling, '2028-02-29')).toBe(true);
  });
});

describe('joinNames', () => {
  it('reads naturally', () => {
    expect(joinNames(['A'])).toBe('A');
    expect(joinNames(['A', 'B'])).toBe('A and B');
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
  });
});

describe('runBirthdayMails', () => {
  it('wishes the birthday person and tells everyone else, with the photo inline', async () => {
    employees = [emp(1, 'Priya', '1995-11-19', { profilePhotoPath: '/p' }), emp(2, 'Arun', '1990-01-05'), emp(3, 'Meena', null), emp(4, 'Ravi', '1988-03-03', { officeEmail: null })];
    expect(await runBirthdayMails(9, '2026-11-19')).toBe('sent');
    const wishes = sent.filter((m) => m.subject.startsWith('BIRTHDAY_WISHES'));
    const all = sent.filter((m) => m.subject.startsWith('BIRTHDAY_TODAY_ALL'));
    expect(wishes.map((m) => m.to)).toEqual(['priya@x.com']);
    expect(all.map((m) => m.to).sort()).toEqual(['arun@x.com', 'meena@x.com']); // not Priya herself, not Ravi (no email)
    expect(all[0].attachments.some((a) => a.cid === 'bday-1')).toBe(true);
    // A second run the same day sends nothing.
    expect(await runBirthdayMails(9, '2026-11-19')).toBe('done');
    expect(sent).toHaveLength(3);
  });

  it('two birthdays: each also hears about the other', async () => {
    employees = [emp(1, 'Priya', '1995-11-19'), emp(2, 'Arun', '1990-11-19'), emp(3, 'Meena', '1992-06-01')];
    await runBirthdayMails(9, '2026-11-19');
    const all = sent.filter((m) => m.subject.startsWith('BIRTHDAY_TODAY_ALL'));
    expect(all.find((m) => m.to === 'priya@x.com')?.subject).toBe('BIRTHDAY_TODAY_ALL:Arun K');
    // (the real query sorts by first name; this fake keeps insertion order)
    expect(all.find((m) => m.to === 'meena@x.com')?.subject).toBe('BIRTHDAY_TODAY_ALL:Priya K and Arun K');
  });

  it('respects the on/off switch, and leaves the day open when both are off', async () => {
    employees = [emp(1, 'Priya', '1995-11-19'), emp(2, 'Arun', '1990-01-05')];
    enabledCodes = new Set(['BIRTHDAY_WISHES']);
    await runBirthdayMails(9, '2026-11-19');
    expect(sent.every((m) => m.subject.startsWith('BIRTHDAY_WISHES'))).toBe(true);

    sent.length = 0; logs.length = 0;
    enabledCodes = new Set();
    expect(await runBirthdayMails(9, '2026-11-19')).toBe('off');
    expect(logs).toHaveLength(0);
  });

  it('no birthday → nothing claimed, nothing sent', async () => {
    employees = [emp(2, 'Arun', '1990-01-05')];
    expect(await runBirthdayMails(9, '2026-11-19')).toBe('none');
    expect(sent).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });
});

describe('[[PHOTOS]] block', () => {
  const brand = { accentColor: '#123456' } as unknown as Parameters<typeof renderBody>[2];
  it('draws the photo, or initials when there is none, with name and caption', () => {
    const out = renderBody('Hi\n\n[[PHOTOS]]', { photos: [{ src: 'cid:bday-1', name: 'Priya Ramesh', caption: 'Engineer · Projects' }, { src: null, name: 'Arun Kumar' }] }, brand);
    expect(out.html).toContain('src="cid:bday-1"');
    expect(out.html).toContain('>AK<');
    expect(out.html).toContain('Engineer · Projects');
    expect(out.text).toContain('Priya Ramesh — Engineer · Projects');
  });
});

describe('punchMailDue', () => {
  const at = (h: number, m: number) => new Date(Date.UTC(2026, 10, 19, h, m));
  it('is due from N minutes after the punch, for up to three hours', () => {
    expect(punchMailDue(at(6, 0), 15, at(6, 14))).toBe(false);
    expect(punchMailDue(at(6, 0), 15, at(6, 15))).toBe(true);
    expect(punchMailDue(at(6, 0), 15, at(9, 15))).toBe(true);
    expect(punchMailDue(at(6, 0), 15, at(9, 16))).toBe(false);
  });
});
