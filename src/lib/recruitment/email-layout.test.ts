/**
 * Recruitment email layout and wording. No mail is sent and no database is used.
 * Set EMAIL_PREVIEW_DIR to also write sample emails as HTML files for checking by eye.
 */

import { describe, expect, it, vi } from 'vitest';
import path from 'path';
import { mkdir, readFile, writeFile } from 'fs/promises';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/email/sendEmail', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/email/mailTransport', () => ({ isMailConfigured: vi.fn(), mailFrom: vi.fn() }));

import { DEFAULT_TEMPLATES, EVT, renderPlaceholders } from './mailer';
import { LOGO_CID, cleanEmailText, renderEmailHtml } from './email-layout';
import { modeVars } from './interview-mail';

const FULL = {
  CandidateName: 'Arun Kumar', ApplicationNo: 'APP-2026-0026', Designation: 'Senior Software Engineer', Department: 'Product Engineering',
  JoiningDate: '15 Nov 2026', OfferNo: 'HRM/OFL/2026/0013', OfferValidUntil: '12 Nov 2026', AppointmentNo: 'KAPLHR/Appt/2026/0007',
  CompanyName: 'Suki Software Solutions Pvt Ltd', InterviewLevel: 'Level 1', InterviewType: 'Technical', InterviewDate: '10 Nov 2026',
  InterviewTime: '10:30 AM', InterviewerName: 'Mangalaraj S', MeetingLink: 'Chennai — Cabin 2', DocumentList: 'Aadhar Card\nPan Card',
};

describe('email layout', () => {
  it('turns Label: value lines into a table, and keeps the logo and footer', () => {
    const html = renderEmailHtml({ heading: 'Offer Letter', body: 'Dear A,\n\nPosition: X\nDate: Y\n\nRegards,\nHR Team', companyName: 'Suki', hasLogo: true });
    expect(html).toContain(`cid:${LOGO_CID}`);
    expect(html).toContain('Position</td>');
    expect(html).toContain('info@sukisoft.com');
  });

  it('drops a row whose value is empty', () => {
    expect(cleanEmailText('Hello\n\nPosition: \nDate: 5 Nov')).toBe('Hello\n\nDate: 5 Nov');
    expect(cleanEmailText('Portal Link: \n\nRegards,\nHR')).toBe('Regards,\nHR');
  });

  it('keeps an ordinary sentence ending in a colon', () => {
    expect(cleanEmailText('Please submit:\nAadhar')).toBe('Please submit:\nAadhar');
  });

  it('escapes HTML typed into a value', () => {
    expect(renderEmailHtml({ heading: 'H', body: 'Hi <b>x</b>', companyName: 'S', hasLogo: false })).toContain('Hi &lt;b&gt;x&lt;/b&gt;');
  });

  it('works without the logo file', () => {
    const html = renderEmailHtml({ heading: 'H', body: 'x', companyName: 'Suki', hasLogo: false });
    expect(html).not.toContain('cid:');
    expect(html).toContain('Suki');
  });
});

describe('placeholders', () => {
  it('never leaves raw braces, old or new style', () => {
    expect(renderPlaceholders('A {{Nope}} B {PortalLink} C {Name}', { Name: 'x' })).toBe('A  B  C x');
  });
});

describe('built-in wording', () => {
  it.each(Object.keys(DEFAULT_TEMPLATES))('%s reads cleanly when designation and department are missing', (event) => {
    const t = DEFAULT_TEMPLATES[event];
    const body = cleanEmailText(renderPlaceholders(t.body, { ...FULL, Designation: '', Department: '' }));
    expect(body).not.toMatch(/\{|\}/);
    expect(body).not.toMatch(/\s[.,]/); // the "position of ." bug
    expect(body).not.toMatch(/\b(of|in|for|as)\s*$/m);
    expect(body).not.toContain('Position:');
    expect(renderPlaceholders(t.subject, FULL)).not.toMatch(/\{|\}/);
  });

  it('interview mail shows the meeting link when online and the venue otherwise', () => {
    const render = (mode: string, where: string | null) =>
      cleanEmailText(renderPlaceholders(DEFAULT_TEMPLATES[EVT.INTERVIEW_SCHEDULED].body, { ...FULL, ...modeVars(mode, where) }));
    const online = render('Online', 'https://meet.google.com/abc-defg-hij');
    expect(online).toContain('Meeting Link: https://meet.google.com/abc-defg-hij');
    expect(online).toContain('Mode: Online (video call)');
    expect(online).not.toContain('Venue:');
    const inPerson = render('In-person', 'Chennai — Cabin 2');
    expect(inPerson).toContain('Venue: Chennai — Cabin 2');
    expect(inPerson).not.toContain('Meeting Link:');
    expect(inPerson).toContain('photo ID');
    const phone = render('Phone', null);
    expect(phone).toContain('Mode: Phone call');
    expect(phone).not.toMatch(/Meeting Link:|Venue:/);
    const interviewer = cleanEmailText(renderPlaceholders(DEFAULT_TEMPLATES[EVT.INTERVIEWER_ASSIGNED].body, { ...FULL, ...modeVars('Online', 'https://meet.example/x') }));
    expect(interviewer).toContain('Meeting Link: https://meet.example/x');
  });

  it('writes preview files when asked', async () => {
    const dir = process.env.EMAIL_PREVIEW_DIR;
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    const logo = (await readFile(path.join(process.cwd(), 'public', 'suki-logo-email.png'))).toString('base64');
    for (const [name, event, vars] of [
      ['offer-full', EVT.OFFER_LETTER, FULL],
      ['offer-test-one', EVT.OFFER_LETTER, { ...FULL, CandidateName: 'TEST One', Designation: '', Department: '' }],
      ['interview', EVT.INTERVIEW_SCHEDULED, { ...FULL, ...modeVars('In-person', FULL.MeetingLink) }],
      ['interview-online', EVT.INTERVIEW_SCHEDULED, { ...FULL, ...modeVars('Online', 'https://meet.google.com/abc-defg-hij') }],
      ['interviewer-online', EVT.INTERVIEWER_ASSIGNED, { ...FULL, ...modeVars('Online', 'https://meet.google.com/abc-defg-hij') }],
    ] as const) {
      const body = renderPlaceholders(DEFAULT_TEMPLATES[event].body, vars);
      const html = renderEmailHtml({ heading: event, body, companyName: FULL.CompanyName, hasLogo: true }).replace(`cid:${LOGO_CID}`, `data:image/png;base64,${logo}`);
      await writeFile(path.join(dir, `${name}.html`), html);
    }
  });
});
