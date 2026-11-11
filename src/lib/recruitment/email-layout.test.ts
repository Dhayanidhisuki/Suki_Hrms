/**
 * Recruitment email layout and wording. No mail is sent and no database is used.
 * Set EMAIL_PREVIEW_DIR to also write sample emails as HTML files for checking by eye.
 */

import { describe, expect, it, vi } from 'vitest';
import path from 'path';
import { mkdir, writeFile } from 'fs/promises';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/email/sendEmail', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/email/mailTransport', () => ({ isMailConfigured: vi.fn(), mailFrom: vi.fn() }));

vi.mock('@/lib/email/mailConfig', () => ({ isMailConfigured: vi.fn(), mailFrom: vi.fn() }));
vi.mock('@/lib/file-storage', () => ({ readStoredFile: vi.fn() }));

import { DEFAULT_TEMPLATES, EVT, renderPlaceholders } from './mailer';
import { LOGO_CID, cleanEmailText, renderEmailHtml, type BrandView } from './email-layout';
import { footerText, safeColor } from '@/lib/email/layout';
import { parseBrandingInput } from '@/lib/email/branding-input';
import { eventHeading } from '@/lib/email/smtpTransport';
import { modeVars } from './interview-mail';

const FULL = {
  CandidateName: 'Arun Kumar', ApplicationNo: 'APP-2026-0026', Designation: 'Senior Software Engineer', Department: 'Product Engineering',
  JoiningDate: '15 Nov 2026', OfferNo: 'HRM/OFL/2026/0013', OfferValidUntil: '12 Nov 2026', AppointmentNo: 'KAPLHR/Appt/2026/0007',
  CompanyName: 'Acme Industries', SignatureName: 'HR Team', InterviewLevel: 'Level 1', InterviewType: 'Technical', InterviewDate: '10 Nov 2026',
  InterviewTime: '10:30 AM', InterviewerName: 'Mangalaraj S', MeetingLink: 'Chennai — Cabin 2', DocumentList: 'Aadhar Card\nPan Card',
};

/** A company's branding as Masters → Mail Templates would resolve it. */
const BRAND: BrandView = {
  companyName: 'Acme Industries',
  hasLogo: true,
  accentColor: '#ff6600',
  headingColor: '#112233',
  footer: { name: 'Acme Industries Pvt Ltd', address: '1 Main Road, Pune', phone: '+91 20 0000 0000', email: 'hr@acme.example', website: 'www.acme.example', cin: 'U00000MH2000PTC000000', note: '' },
};

describe('email layout', () => {
  it('turns Label: value lines into a table, and keeps the logo and footer', () => {
    const html = renderEmailHtml({ brand: BRAND, heading: 'Offer Letter', body: 'Dear A,\n\nPosition: X\nDate: Y\n\nRegards,\nHR Team' });
    expect(html).toContain(`cid:${LOGO_CID}`);
    expect(html).toContain('Position</td>');
    expect(html).toContain('hr@acme.example');
    expect(html).toContain('CIN: U00000MH2000PTC000000');
  });

  it("draws the company's own colours and never another company's details", () => {
    const html = renderEmailHtml({ brand: BRAND, heading: 'H', body: 'x' });
    expect(html).toContain('border-bottom:3px solid #ff6600');
    expect(html).not.toMatch(/sukisoft|U72400TN2010PTC078545|Prasanth Colony/i);
  });

  it('leaves out footer lines that have no value, and the whole footer when switched off', () => {
    const sparse = renderEmailHtml({ brand: { ...BRAND, footer: { ...BRAND.footer!, cin: '', website: '', phone: '' } }, heading: 'H', body: 'x' });
    expect(sparse).not.toContain('CIN:');
    expect(sparse).not.toContain(' |  | ');
    const none = renderEmailHtml({ brand: { ...BRAND, footer: null }, heading: 'H', body: 'x' });
    expect(none).not.toContain('Acme Industries Pvt Ltd');
  });

  it('uses a preview data: URL instead of the cid when given', () => {
    const html = renderEmailHtml({ brand: { ...BRAND, logoSrc: 'data:image/png;base64,AAAA' }, heading: 'H', body: 'x' });
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).not.toContain('cid:');
  });

  it('drops a row whose value is empty', () => {
    expect(cleanEmailText('Hello\n\nPosition: \nDate: 5 Nov')).toBe('Hello\n\nDate: 5 Nov');
    expect(cleanEmailText('Portal Link: \n\nRegards,\nHR')).toBe('Regards,\nHR');
  });

  it('keeps an ordinary sentence ending in a colon', () => {
    expect(cleanEmailText('Please submit:\nAadhar')).toBe('Please submit:\nAadhar');
  });

  it('escapes HTML typed into a value', () => {
    expect(renderEmailHtml({ brand: BRAND, heading: 'H', body: 'Hi <b>x</b>' })).toContain('Hi &lt;b&gt;x&lt;/b&gt;');
  });

  it('shows the company name when there is no logo', () => {
    const html = renderEmailHtml({ brand: { ...BRAND, hasLogo: false }, heading: 'H', body: 'x' });
    expect(html).not.toContain('cid:');
    expect(html).toContain('Acme Industries');
  });

  it('gives a plain-text footer with only the lines that are filled in', () => {
    expect(footerText({ ...BRAND, footer: { ...BRAND.footer!, website: '', cin: '' } })).toBe('Acme Industries Pvt Ltd\n1 Main Road, Pune\n+91 20 0000 0000 | hr@acme.example');
    expect(footerText({ ...BRAND, footer: null })).toBe('');
  });

  it('falls back to the default colours for a bad value', () => {
    expect(safeColor('red; background:url(x)', '#1d91ff')).toBe('#1d91ff');
    expect(safeColor('#ABC', '#1d91ff')).toBe('#ABC');
  });
});

describe('branding form', () => {
  it('cleans and accepts a normal form', () => {
    const r = parseBrandingInput({ accentColor: '#1d91ff', footerCin: '  U1  ', footerAddress: 'Line 1\n Line 2', replyTo: 'hr@acme.example', showFooter: true });
    expect('data' in r && r.data).toMatchObject({ accentColor: '#1D91FF', footerCin: 'U1', footerAddress: 'Line 1, Line 2', replyTo: 'hr@acme.example', showLogo: true, showFooter: true, footerWebsite: null });
  });

  it('refuses a bad colour or email', () => {
    expect(parseBrandingInput({ accentColor: 'blue' })).toHaveProperty('error');
    expect(parseBrandingInput({ replyTo: 'not-an-email' })).toHaveProperty('error');
    expect(parseBrandingInput({ footerCin: 'x'.repeat(41) })).toHaveProperty('error');
  });
});

describe('notification mail heading', () => {
  it('reads the event code as words', () => {
    expect(eventHeading('LEAVE_APPROVED')).toBe('Leave Approved');
    expect(eventHeading('WF_PENDING_APPROVAL')).toBe('Workflow Pending Approval');
    expect(eventHeading('FNF_PAID')).toBe('F&F Paid');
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
    for (const [name, event, vars] of [
      ['offer-full', EVT.OFFER_LETTER, FULL],
      ['offer-test-one', EVT.OFFER_LETTER, { ...FULL, CandidateName: 'TEST One', Designation: '', Department: '' }],
      ['interview', EVT.INTERVIEW_SCHEDULED, { ...FULL, ...modeVars('In-person', FULL.MeetingLink) }],
      ['interview-online', EVT.INTERVIEW_SCHEDULED, { ...FULL, ...modeVars('Online', 'https://meet.google.com/abc-defg-hij') }],
      ['interviewer-online', EVT.INTERVIEWER_ASSIGNED, { ...FULL, ...modeVars('Online', 'https://meet.google.com/abc-defg-hij') }],
    ] as const) {
      const body = renderPlaceholders(DEFAULT_TEMPLATES[event].body, vars);
      const html = renderEmailHtml({ brand: { ...BRAND, hasLogo: false }, heading: event, body });
      await writeFile(path.join(dir, `${name}.html`), html);
    }
  });
});
