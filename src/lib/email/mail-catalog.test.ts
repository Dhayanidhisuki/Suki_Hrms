/**
 * Mail trigger catalog and template rendering. No database, no mail sent.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/file-storage', () => ({ readStoredFile: vi.fn() }));

import { CATALOG, catalogProblems, catalogTrigger, notificationGroup, recruitmentCodeForEvent } from './mail-catalog';
import { fillPlaceholders, renderWith } from './mail-template';
import type { MailBrand } from './branding';
import { EVENT_REGISTRY } from '@/lib/platform/notification/event-registry';
import { joinIds, parseIds } from './copy-recipients';

const BRAND: MailBrand = {
  companyId: 1, companyName: 'Acme Industries', hasLogo: false, logo: null, accentColor: '#ff6600', headingColor: '#112233',
  signatureName: 'People Team', replyTo: 'hr@acme.example',
  footer: { name: 'Acme Industries Pvt Ltd', address: '1 Main Road, Pune', phone: '', email: 'hr@acme.example', website: '', cin: '', note: '' },
};

describe('mail catalog', () => {
  it('has unique codes', () => {
    expect(new Set(CATALOG.map((t) => t.code)).size).toBe(CATALOG.length);
  });

  it.each(CATALOG.map((t) => [t.code, t] as const))('%s: its ready-made wording passes the save checks', (_code, t) => {
    expect(catalogProblems(t, t.defaults)).toEqual([]);
  });

  it('maps recruitment events to codes', () => {
    expect(recruitmentCodeForEvent('Interviewer Assignment')).toBe('REC_INTERVIEWER_ASSIGNED');
    expect(recruitmentCodeForEvent('Nope')).toBeNull();
  });

  it('refuses wording that drops or repeats a locked block, or uses an unknown field', () => {
    const t = catalogTrigger('VISITOR_QR_PASS')!;
    expect(catalogProblems(t, { ...t.defaults, body: 'Hello {{VisitorName}}' }).join(' ')).toMatch(/QR code block/);
    expect(catalogProblems(t, { ...t.defaults, body: t.defaults.body + '\n[[QR_CODE]]' }).join(' ')).toMatch(/only once/);
    expect(catalogProblems(t, { ...t.defaults, subject: 'Hi {{Salary}}' }).join(' ')).toMatch(/\{\{Salary\}\}/);
    expect(catalogProblems(t, { ...t.defaults, body: t.defaults.body + '\n[[BUTTON]]' }).join(' ')).toMatch(/not a block/);
  });

  it('groups notification events by module', () => {
    expect(notificationGroup('LEAVE_APPROVED', 'LEAV')).toBe('Leave');
    expect(notificationGroup('WF_ESCALATED', 'PLAT')).toBe('Approval Workflow');
    expect(notificationGroup('DOCUMENT_VERIFIED', 'PLAT')).toBe('Documents');
  });
});

describe('notification event registry', () => {
  it('has unique codes and covers the events the code raises', () => {
    expect(new Set(EVENT_REGISTRY.map((e) => e.code)).size).toBe(EVENT_REGISTRY.length);
    for (const code of ['PAYSLIP_PUBLISHED', 'SHIFT_CHANGE_UNMATCHED', 'FNF_ON_HOLD', 'FNF_REOPENED', 'PLAN_STATUS_CHANGED', 'EXTERNAL_STATUS_CHANGED', 'LEAVE_APPROVED', 'WF_PENDING_APPROVAL']) {
      expect(EVENT_REGISTRY.some((e) => e.code === code)).toBe(true);
    }
  });
  it('module codes fit the column', () => {
    for (const e of EVENT_REGISTRY) expect(e.moduleCode.length).toBeLessThanOrEqual(4);
  });
});

describe('CC / BCC employee ids', () => {
  it('stores and reads ids cleanly', () => {
    expect(joinIds([3, 3, 7, 0, -1])).toBe('3,7');
    expect(joinIds([])).toBeNull();
    expect(parseIds(' 3, x, 7,3 ')).toEqual([3, 7]);
    expect(parseIds(null)).toEqual([]);
  });
});

describe('rendering a template', () => {
  it('fills fields, draws locked blocks and uses the company signature', () => {
    const t = catalogTrigger('VISITOR_QR_PASS')!;
    const mail = renderWith(t.defaults, BRAND, { VisitorName: 'Meena', PassNo: 'VP/1' }, {
      qr: { src: 'cid:qr', text: 'TOKEN' },
      details: [{ label: 'Gate', value: 'Main' }, { label: 'Empty', value: '' }],
    });
    expect(mail.subject).toBe('Your visit is approved — VP/1');
    expect(mail.html).toContain('src="cid:qr"');
    expect(mail.html).toContain('Gate</td>');
    expect(mail.html).not.toContain('Empty</td>');
    expect(mail.html).toContain('People Team');
    expect(mail.html).not.toContain('[[');
    expect(mail.text).toContain('QR Code: TOKEN');
    expect(mail.replyTo).toBe('hr@acme.example');
  });

  it('a block with nothing to show leaves no gap or token', () => {
    const t = catalogTrigger('VISITOR_PASS_APPROVED')!;
    const mail = renderWith(t.defaults, BRAND, { Greeting: 'Dear Priya,' }, {});
    expect(mail.html).not.toContain('[[');
    expect(mail.text).not.toContain('[[');
  });

  it('a company’s own wording replaces the default, CC / BCC included', () => {
    const mail = renderWith({ subject: 'Hi {{VisitorName}}', heading: 'Welcome', body: 'Custom text', cc: 'a@x.com', bcc: 'b@x.com' }, BRAND, { VisitorName: 'Meena' }, {});
    expect(mail.subject).toBe('Hi Meena');
    expect(mail.html).toContain('Welcome');
    expect(mail.cc).toBe('a@x.com');
    expect(mail.bcc).toBe('b@x.com');
  });

  it('unknown fields come out empty, never as braces', () => {
    expect(fillPlaceholders('A {{Nope}} B', {})).toBe('A  B');
  });
});
