/**
 * Every mail trigger a company has, in one list, for Masters → Mail Templates.
 *
 * Two kinds, edited the same way on the page:
 *   system  the catalog (src/lib/email/mail-catalog.ts) — recruitment,
 *           requisition approvals, visitor, password reset. A company's
 *           wording is a MailTemplate row.
 *   event   a platform notification event of the company (NotificationEvent:
 *           leave, attendance, approvals, documents, learning, F&F…). Its
 *           wording is the event's EMAIL NotificationTemplate; an edit after
 *           mails have gone out becomes a new version (sent mail keeps saying
 *           what it said). The heading lives in a MailTemplate row.
 */

import QRCode from 'qrcode';
import { prisma } from '@/lib/prisma';
import { buildRenderContext, renderForChannel } from '@/lib/platform/notification/service';
import { extractPlaceholders } from '@/lib/platform/notification/render';
import { selectTemplate } from '@/lib/platform/notification/templates';
import { createTemplateVersion, validateTemplatePlaceholders } from '@/lib/platform/notification/http';
import { legacyRecruitmentTemplate } from '@/lib/recruitment/mailer';
import { EVT } from '@/lib/recruitment/mail-defaults';
import { DOC_STAGES, applicableDocTypes, stageOfDoc } from '@/lib/recruitment/document-rules';
import { brandedMail, getMailBrand, previewBrand, type MailBrand } from './branding';
import {
  BLOCK_LABELS, BRAND_PLACEHOLDERS, CATALOG, CATALOG_EVENT_CODES, GROUP_ORDER, catalogProblems, catalogTrigger, notificationGroup, recruitmentCode,
  type CatalogTrigger, type LockedBlock,
} from './mail-catalog';
import { effectiveTemplate, renderWith, type BlockContent, type RenderedMail } from './mail-template';
import { eventHeading } from './smtpTransport';
import { copyEmployees, joinIds, parseIds, type CopyEmployee } from './copy-recipients';
import { ensureRegisteredEvents } from '@/lib/platform/notification/event-registry';

export type TriggerKind = 'system' | 'event';

export interface TriggerSummary {
  code: string;
  kind: TriggerKind;
  group: string;
  name: string;
  firesWhen: string;
  recipients: string;
  enabled: boolean;
  canToggle: boolean;
  customised: boolean;
  /** No email wording exists yet (an event that was never given an email template). */
  missingContent: boolean;
  updatedAt: string | null;
}

export interface TriggerDetail extends TriggerSummary {
  subject: string;
  heading: string;
  body: string;
  cc: string;
  bcc: string;
  ccEmployees: CopyEmployee[];
  bccEmployees: CopyEmployee[];
  ccAllowed: boolean;
  placeholders: { group: string; keys: string[] }[];
  /** Placeholder syntax: {{Name}} (system) or {{Namespace.Field}} (event). */
  syntax: 'simple' | 'dotted';
  locked: { key: LockedBlock; label: string }[];
  cycle: { code: string; name: string; recipients: string }[];
  history: { version: number; at: string; byUserId: number | null; current: boolean; note: string }[];
}

const EMAIL_TPL = (code: string) => `${code}_EMAIL`;

/* ------------------------------------------------------------------ recipients */

const RECIPIENT_LABELS: Record<string, string> = {
  SUBJECT_EMPLOYEE: 'Employee', REQUESTER: 'Requester', CURRENT_APPROVERS: 'Current approvers', SUBJECT_MANAGER_L1: 'Reporting manager',
  SUBJECT_MANAGER_L2: 'Manager’s manager', NEXT_APPROVERS: 'Next approvers', DELEGATE: 'Delegate',
};

export function recipientsLabel(expr: string | null | undefined): string {
  const parts = (expr ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return 'Set by the event';
  return parts
    .map((p) => {
      if (RECIPIENT_LABELS[p]) return RECIPIENT_LABELS[p];
      const role = p.match(/^ROLE:(.+)$/i);
      if (role) return `${role[1].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} role`;
      return p.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    })
    .join(', ');
}

/* ------------------------------------------------------------------ list */

type EventRow = { code: string; name: string; moduleCode: string; emailEnabled: boolean; isActive: boolean; defaultRecipients: string | null; contextSchemaJson: string | null };
type TemplateRow = Awaited<ReturnType<typeof prisma.notificationTemplate.findMany>>[number];

async function loadEvents(companyId: number) {
  const [events, templates] = await Promise.all([
    prisma.notificationEvent.findMany({
      where: { companyId },
      select: { code: true, name: true, moduleCode: true, emailEnabled: true, isActive: true, defaultRecipients: true, contextSchemaJson: true },
      orderBy: { code: 'asc' },
    }),
    prisma.notificationTemplate.findMany({ where: { companyId, channel: 'EMAIL' }, orderBy: { versionNo: 'desc' } }),
  ]);
  return { events, templates };
}

/** The EMAIL template in force now for an event. */
function currentTemplate(templates: TemplateRow[], eventCode: string): TemplateRow | null {
  return selectTemplate(templates.filter((t) => t.eventCode === eventCode), { eventCode, channel: 'EMAIL', recipient: null, at: new Date() });
}

export async function listTriggers(companyId: number): Promise<TriggerSummary[]> {
  // Every event the code can raise is listed, even if this company was never set up with it.
  await ensureRegisteredEvents(companyId).catch((err) => console.error('[mail-templates] could not register events', err));
  const [rows, { events, templates }] = await Promise.all([
    prisma.mailTemplate.findMany({ where: { companyId } }),
    loadEvents(companyId),
  ]);
  const own = new Map(rows.map((r) => [r.triggerCode, r]));
  const eventByCode = new Map(events.map((e) => [e.code, e]));

  const system: TriggerSummary[] = CATALOG.map((t) => {
    const row = own.get(t.code);
    const ev = t.toggleEvent ? eventByCode.get(t.code) : undefined;
    const enabled = t.alwaysOn ? true : t.toggleEvent ? (ev ? ev.emailEnabled && ev.isActive : true) : row?.isEnabled ?? true;
    return {
      code: t.code, kind: 'system', group: t.group, name: t.name, firesWhen: t.firesWhen, recipients: t.recipients,
      enabled, canToggle: !t.alwaysOn && (!t.toggleEvent || Boolean(ev)),
      // Saved wording is the company's own (see effectiveTemplate); an empty row only holds on/off and CC.
      customised: Boolean(row && row.body.trim()),
      missingContent: false,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });

  const evt: TriggerSummary[] = events
    .filter((e) => !CATALOG_EVENT_CODES.has(e.code))
    .map((e) => {
      const tpl = currentTemplate(templates, e.code);
      const heading = own.get(e.code);
      return {
        code: e.code, kind: 'event', group: notificationGroup(e.code, e.moduleCode), name: e.name,
        firesWhen: e.name, recipients: recipientsLabel(e.defaultRecipients),
        enabled: e.emailEnabled && e.isActive && Boolean(tpl), canToggle: Boolean(tpl),
        customised: Boolean((tpl && tpl.versionNo > 1) || heading?.heading),
        missingContent: !tpl,
        updatedAt: (tpl?.updatedAt ?? null)?.toISOString() ?? null,
      };
    });

  const order = (g: string) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };
  return [...system, ...evt].sort((a, b) => order(a.group) - order(b.group));
}

/* ------------------------------------------------------------------ detail */

const EVENT_COMMON = [
  { group: 'Recipient', keys: ['Recipient.FirstName', 'Recipient.FullName'] },
  { group: 'Employee', keys: ['Employee.FullName', 'Employee.FirstName', 'Employee.Code', 'Employee.Department', 'Employee.Designation'] },
  { group: 'Requester', keys: ['Requester.FullName'] },
  { group: 'Company', keys: ['Company.Name', 'Company.HRContact', 'System.SupportEmail', 'System.Today'] },
  { group: 'Link', keys: ['Link.RequestDetail'] },
];

function eventPlaceholders(ev: EventRow, tpl: { subject: string | null; bodyText: string } | null) {
  const extra = new Set<string>();
  try {
    const schema = ev.contextSchemaJson ? (JSON.parse(ev.contextSchemaJson) as { optional?: string[] }) : null;
    for (const k of schema?.optional ?? []) extra.add(k);
  } catch { /* bad schema: skip */ }
  for (const p of extractPlaceholders(`${tpl?.subject ?? ''}\n${tpl?.bodyText ?? ''}`)) extra.add(`${p.namespace}.${p.field}`);
  const common = new Set(EVENT_COMMON.flatMap((g) => g.keys));
  const own = [...extra].filter((k) => !common.has(k)).sort();
  return [...(own.length ? [{ group: 'This event', keys: own }] : []), ...EVENT_COMMON];
}

/** Strip the |default:… directives for editing? No — keep them; they are what the company sees and edits. */
function cycleFor(t: CatalogTrigger) {
  if (!t.cycle) return [];
  return CATALOG.filter((x) => x.cycle === t.cycle).map((x) => ({ code: x.code, name: x.name, recipients: x.recipients }));
}

const RECRUITMENT_EVENT = (code: string) => {
  const key = code.replace(/^REC_/, '') as keyof typeof EVT;
  return EVT[key] ?? null;
};

export async function getTrigger(companyId: number, code: string): Promise<TriggerDetail | null> {
  const list = await listTriggers(companyId);
  const summary = list.find((t) => t.code === code);
  if (!summary) return null;

  const t = catalogTrigger(code);
  if (t) {
    const eff = await effectiveTemplate(companyId, t);
    let content = { subject: eff.subject, heading: eff.heading, body: eff.body, cc: eff.cc ?? '', bcc: eff.bcc ?? '' };
    // Recruitment wording not yet saved here: what goes out today may be the older Email Template master's.
    const event = RECRUITMENT_EVENT(code);
    if (!eff.customised && event) {
      const legacy = await legacyRecruitmentTemplate(event);
      // The company's own CC / BCC (kept on a row without wording) still win over the old template's.
      if (legacy) content = { ...content, subject: legacy.subject, body: legacy.body, cc: eff.cc || legacy.cc || '', bcc: eff.bcc || legacy.bcc || '' };
    }
    const row = eff.customised ? await prisma.mailTemplate.findUnique({ where: { companyId_triggerCode: { companyId, triggerCode: code } } }) : null;
    const [ccEmployees, bccEmployees] = await Promise.all([
      copyEmployees(companyId, parseIds(eff.ccEmployeeIds)), copyEmployees(companyId, parseIds(eff.bccEmployeeIds)),
    ]);
    return {
      ...summary, ...content, ccEmployees, bccEmployees,
      ccAllowed: true,
      placeholders: [
        { group: 'This mail', keys: t.placeholders.filter((p) => !BRAND_PLACEHOLDERS.includes(p)) },
        { group: 'Company', keys: BRAND_PLACEHOLDERS },
      ],
      syntax: 'simple',
      locked: t.locked.map((k) => ({ key: k, label: BLOCK_LABELS[k] })),
      cycle: cycleFor(t),
      history: row
        ? [{ version: 2, at: row.updatedAt.toISOString(), byUserId: row.updatedByUserId, current: true, note: 'Company wording' }, { version: 1, at: '', byUserId: null, current: false, note: 'Ready-made wording' }]
        : [{ version: 1, at: '', byUserId: null, current: true, note: 'Ready-made wording' }],
    };
  }

  const { events, templates } = await loadEvents(companyId);
  const ev = events.find((e) => e.code === code);
  if (!ev) return null;
  const tpl = currentTemplate(templates, code);
  const headingRow = await prisma.mailTemplate.findUnique({ where: { companyId_triggerCode: { companyId, triggerCode: code } } });
  const versions = templates.filter((x) => x.eventCode === code);
  const [ccEmployees, bccEmployees] = await Promise.all([
    copyEmployees(companyId, parseIds(headingRow?.ccEmployeeIds)), copyEmployees(companyId, parseIds(headingRow?.bccEmployeeIds)),
  ]);
  return {
    ...summary,
    subject: tpl?.subject ?? '',
    heading: headingRow?.heading || eventHeading(code),
    body: tpl?.bodyText ?? '',
    cc: headingRow?.cc ?? '', bcc: headingRow?.bcc ?? '', ccEmployees, bccEmployees, ccAllowed: true,
    placeholders: eventPlaceholders(ev, tpl),
    syntax: 'dotted',
    locked: [],
    cycle: events
      .filter((e) => e.code !== code && e.code.split('_').slice(0, -1).join('_') === code.split('_').slice(0, -1).join('_'))
      .map((e) => ({ code: e.code, name: e.name, recipients: recipientsLabel(e.defaultRecipients) })),
    history: versions.map((v) => ({
      version: v.versionNo, at: v.createdAt.toISOString(), byUserId: v.createdByUserId, current: v.id === tpl?.id,
      note: v.versionNo === 1 ? 'Ready-made wording' : 'Company wording',
    })),
  };
}

/* ------------------------------------------------------------------ save / reset / switch */

export interface TriggerInput { subject: string; heading: string; body: string; cc?: string; bcc?: string; ccEmployeeIds?: number[]; bccEmployeeIds?: number[] }

/** Picked employees must belong to the company; returns the stored "1,2" form. */
async function checkedIds(companyId: number, ids: number[] | undefined): Promise<{ value: string | null; error?: string }> {
  const want = parseIds(joinIds(ids ?? []));
  if (want.length > 50) return { value: null, error: 'Too many employees copied in (max 50)' };
  const found = await copyEmployees(companyId, want);
  if (found.length !== want.length) return { value: null, error: 'An employee picked for CC / BCC was not found in this company' };
  return { value: joinIds(want) };
}

const EMAIL_LIST = /^\s*([^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+)(\s*,\s*[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+)*\s*$/;

function cleanList(v: string | undefined): { value: string | null; error?: string } {
  const s = (v ?? '').trim();
  if (!s) return { value: null };
  if (s.length > 500 || !EMAIL_LIST.test(s)) return { value: null, error: 'CC / BCC must be email addresses separated by commas' };
  return { value: s.split(',').map((x) => x.trim()).join(', ') };
}

export async function saveTrigger(companyId: number, code: string, input: TriggerInput, userId: number | null): Promise<{ ok: true } | { error: string; details?: string[] }> {
  const t = catalogTrigger(code);
  const v = { subject: (input.subject ?? '').trim(), heading: (input.heading ?? '').trim(), body: (input.body ?? '').replace(/\r\n/g, '\n').trim() };

  if (t) {
    const problems = catalogProblems(t, v);
    if (problems.length) return { error: 'Please fix the mail before saving', details: problems };
    const copy = await copyFields(companyId, input);
    if ('error' in copy) return copy;
    await prisma.mailTemplate.upsert({
      where: { companyId_triggerCode: { companyId, triggerCode: code } },
      create: { companyId, triggerCode: code, ...v, ...copy, updatedByUserId: userId },
      update: { ...v, ...copy, updatedByUserId: userId },
    });
    return { ok: true };
  }

  const ev = await prisma.notificationEvent.findFirst({ where: { companyId, code } });
  if (!ev) return { error: 'Unknown mail trigger' };
  if (!v.subject) return { error: 'Subject is required' };
  if (v.subject.length > 300) return { error: 'Subject is too long (max 300 characters)' };
  if (!v.body) return { error: 'Message is required' };
  if (v.heading.length > 120) return { error: 'Heading is too long (max 120 characters)' };
  const placeholderErrors = validateTemplatePlaceholders({ subject: v.subject, bodyText: v.body }, ev.contextSchemaJson);
  if (placeholderErrors.length) return { error: 'Please fix the placeholders', details: placeholderErrors };
  const copy = await copyFields(companyId, input);
  if ('error' in copy) return copy;

  await writeEventTemplate(companyId, ev, { subject: v.subject, bodyText: v.body }, userId);
  // The event's heading and CC / BCC live in a MailTemplate row (subject/body stay in its template).
  await prisma.mailTemplate.upsert({
    where: { companyId_triggerCode: { companyId, triggerCode: code } },
    create: { companyId, triggerCode: code, subject: '', heading: v.heading, body: '', ...copy, updatedByUserId: userId },
    update: { heading: v.heading, ...copy, updatedByUserId: userId },
  });
  return { ok: true };
}

type CopyFields = { cc: string | null; bcc: string | null; ccEmployeeIds: string | null; bccEmployeeIds: string | null };

async function copyFields(companyId: number, input: TriggerInput): Promise<CopyFields | { error: string }> {
  const cc = cleanList(input.cc);
  const bcc = cleanList(input.bcc);
  if (cc.error || bcc.error) return { error: (cc.error ?? bcc.error) as string };
  const ccIds = await checkedIds(companyId, input.ccEmployeeIds);
  const bccIds = await checkedIds(companyId, input.bccEmployeeIds);
  if (ccIds.error || bccIds.error) return { error: (ccIds.error ?? bccIds.error) as string };
  return { cc: cc.value, bcc: bcc.value, ccEmployeeIds: ccIds.value, bccEmployeeIds: bccIds.value };
}

/**
 * New content for an event's EMAIL template: in place while no mail has gone
 * out with the current version, else a new version from today.
 */
async function writeEventTemplate(companyId: number, ev: { code: string; name: string }, content: { subject: string; bodyText: string }, userId: number | null) {
  const all = await prisma.notificationTemplate.findMany({ where: { companyId, eventCode: ev.code, channel: 'EMAIL' }, orderBy: { versionNo: 'desc' } });
  const current = currentTemplate(all, ev.code);
  const latest = all[0] ?? null;
  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  if (current && current.id === latest?.id) {
    const sent = await prisma.notificationDelivery.count({ where: { templateId: current.id } });
    if (!sent) {
      await prisma.notificationTemplate.update({ where: { id: current.id }, data: { subject: content.subject, bodyText: content.bodyText, bodyHtml: null } });
      return;
    }
  }
  await createTemplateVersion({
    companyId,
    code: latest?.code ?? EMAIL_TPL(ev.code),
    name: latest?.name ?? `${ev.name} (email)`,
    eventCode: ev.code,
    channel: 'EMAIL',
    language: latest?.language ?? 'en-IN',
    effectiveFrom: todayUtc,
    subject: content.subject,
    bodyText: content.bodyText,
    bodyHtml: null,
    status: 'Active',
    createdByUserId: userId,
  });
}

export async function resetTrigger(companyId: number, code: string, userId: number | null): Promise<{ ok: true } | { error: string }> {
  const t = catalogTrigger(code);
  if (t) {
    const row = await prisma.mailTemplate.findUnique({ where: { companyId_triggerCode: { companyId, triggerCode: code } } });
    if (!row) return { ok: true };
    // Only the wording goes back; the on/off choice and CC / BCC are kept.
    const keepsSettings = !row.isEnabled || row.cc || row.bcc || row.ccEmployeeIds || row.bccEmployeeIds;
    // Empty wording = the ready-made text (the row stays only for on/off and CC / BCC).
    if (keepsSettings) await prisma.mailTemplate.update({ where: { id: row.id }, data: { subject: '', heading: '', body: '', updatedByUserId: userId } });
    else await prisma.mailTemplate.delete({ where: { id: row.id } });
    return { ok: true };
  }
  const ev = await prisma.notificationEvent.findFirst({ where: { companyId, code } });
  if (!ev) return { error: 'Unknown mail trigger' };
  const first = await prisma.notificationTemplate.findFirst({ where: { companyId, eventCode: code, channel: 'EMAIL' }, orderBy: { versionNo: 'asc' } });
  if (!first) return { error: 'This mail has no ready-made wording to go back to' };
  await writeEventTemplate(companyId, ev, { subject: first.subject ?? ev.name, bodyText: first.bodyText }, userId);
  // The heading goes back too; CC / BCC are kept.
  await prisma.mailTemplate.updateMany({ where: { companyId, triggerCode: code }, data: { heading: '', updatedByUserId: userId } });
  return { ok: true };
}

export async function setTriggerEnabled(companyId: number, code: string, enabled: boolean, userId: number | null): Promise<{ ok: true } | { error: string }> {
  const t = catalogTrigger(code);
  if (t?.alwaysOn) return { error: 'This mail cannot be switched off' };
  if (!t || t.toggleEvent) {
    const ev = await prisma.notificationEvent.findFirst({ where: { companyId, code } });
    if (!ev) return { error: 'Unknown mail trigger' };
    if (enabled && !t) {
      const tpl = await prisma.notificationTemplate.findFirst({ where: { companyId, eventCode: code, channel: 'EMAIL', status: 'Active' } });
      if (!tpl) return { error: 'Write and save the mail first — it has no wording yet' };
    }
    await prisma.notificationEvent.update({ where: { id: ev.id }, data: { emailEnabled: enabled } });
    return { ok: true };
  }
  await prisma.mailTemplate.upsert({
    where: { companyId_triggerCode: { companyId, triggerCode: code } },
    // No wording of its own yet — switching it on/off doesn't make the ready-made text "customised".
    create: { companyId, triggerCode: code, subject: '', heading: '', body: '', isEnabled: enabled, updatedByUserId: userId },
    update: { isEnabled: enabled, updatedByUserId: userId },
  });
  return { ok: true };
}

/* ------------------------------------------------------------------ preview / test */

const BUTTON_LABELS: Record<string, string> = {
  AUTH_PASSWORD_RESET: 'Reset your password',
  VISITOR_PASS_SUBMITTED: 'Review request',
};

async function sampleBlocks(t: CatalogTrigger, forInbox: boolean): Promise<{ blocks: BlockContent; qrPng?: Buffer }> {
  const blocks: BlockContent = {};
  let qrPng: Buffer | undefined;
  if (t.sampleRows) blocks.details = t.sampleRows;
  if (t.locked.includes('QR_CODE')) {
    if (forInbox) {
      qrPng = await QRCode.toBuffer('SAMPLE-QR-PASS', { width: 320, margin: 2 });
      blocks.qr = { src: 'cid:qr', text: 'SAMPLE-QR-PASS' };
    } else {
      blocks.qr = { src: await QRCode.toDataURL('SAMPLE-QR-PASS', { width: 320, margin: 2 }), text: 'SAMPLE-QR-PASS' };
    }
  }
  // Initials stand in for photos in the preview (the real mail attaches each person's photo).
  if (t.locked.includes('PHOTOS')) blocks.photos = [{ src: null, name: 'Priya Ramesh', caption: 'Software Engineer · Product Engineering' }];
  if (t.locked.includes('BUTTON')) blocks.button = { label: BUTTON_LABELS[t.code] ?? 'View my visitors', url: 'https://example.com' };
  if (t.locked.includes('STATUS')) {
    const action = t.code.replace('VISITOR_PASS_', '');
    blocks.status = action === 'APPROVED' ? { text: 'Approved', tone: 'success' } : action === 'REJECTED' ? { text: 'Rejected', tone: 'danger' } : action === 'CANCELLED' ? { text: 'Cancelled', tone: 'neutral' } : { text: 'Pending approval', tone: 'warning' };
  }
  return { blocks, qrPng };
}

const DOC_REUPLOAD_CODE = recruitmentCode('DOCUMENT_REUPLOAD');
const NO_DOCS_SAMPLE = '• (No required documents yet — choose them in Masters → Document Types → Stage-wise)';

/**
 * The document list as the candidate would get it, read from the Stage-wise
 * Documents master: the documents required for everyone at the first stage
 * that has any (Before Offer Letter, else Before Joining Letter). A re-upload
 * mail names one of them with a sample reason.
 */
async function sampleDocumentList(reupload: boolean): Promise<string> {
  const types = await applicableDocTypes({ departmentId: null, designationId: null, experienceType: null });
  const required = types.filter((t) => t.mandatory);
  const due = DOC_STAGES.map((s) => required.filter((t) => stageOfDoc(t) === s)).find((l) => l.length > 0) ?? [];
  if (reupload) {
    const one = due[0] ?? types[0];
    return one ? `• ${one.documentName} — the scan is not clear, please upload a sharper copy` : NO_DOCS_SAMPLE;
  }
  return due.length ? due.map((t) => `• ${t.documentName}`).join('\n') : NO_DOCS_SAMPLE;
}

/**
 * Sample values for a catalog trigger's preview. Brand values (company name,
 * signature, HR contact) are left out so the company's own branding fills
 * them, and values a master owns are read from that master.
 */
async function liveSample(t: CatalogTrigger, draftText: string): Promise<Record<string, string>> {
  const sample = Object.fromEntries(Object.entries(t.sample).filter(([k]) => !BRAND_PLACEHOLDERS.includes(k)));
  if ('DocumentList' in sample && /\{\{\s*DocumentList\s*\}\}/.test(draftText)) {
    sample.DocumentList = await sampleDocumentList(t.code === DOC_REUPLOAD_CODE);
  }
  return sample;
}

const SAMPLE_PERSON = { FullName: 'Arun Kumar', FirstName: 'Arun', Code: 'EMP-0042', Department: 'Production', Designation: 'Senior Engineer' };

async function renderEventSample(companyId: number, brand: MailBrand, draft: TriggerInput) {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true, code: true, name: true } });
  // Every placeholder the draft uses gets a value: a realistic sample for the
  // common ones, [Namespace.Field] for the rest so the admin sees where it lands.
  const data: Record<string, Record<string, unknown>> = {
    Employee: { ...SAMPLE_PERSON }, Recipient: { FullName: 'Priya R', FirstName: 'Priya' }, Requester: { ...SAMPLE_PERSON },
    Request: { Id: 'LV-2026-0418', Period: '14 Nov 2026 – 15 Nov 2026', Reason: 'Family function', Status: 'Approved' },
    Link: { RequestDetail: 'https://hrms.yourcompany.com/ess' },
  };
  for (const p of extractPlaceholders(`${draft.subject}\n${draft.body}`)) {
    if (['Company', 'System'].includes(p.namespace)) continue;
    data[p.namespace] = data[p.namespace] ?? {};
    if (data[p.namespace][p.field] === undefined) data[p.namespace][p.field] = `[${p.namespace}.${p.field}]`;
  }
  const ctx = buildRenderContext({ company, subject: null, requester: null, recipient: null, ctx: { data }, supportEmail: brand.replyTo });
  const out = renderForChannel({ subject: draft.subject, bodyText: draft.body, bodyHtml: null, smsText: null }, 'EMAIL', ctx);
  return out;
}

/** The mail as it will look, from the draft on screen (saved or not). */
export async function previewTrigger(companyId: number, code: string, draft: TriggerInput, opts: { forInbox?: boolean } = {}): Promise<(RenderedMail & { qrPng?: Buffer }) | { error: string }> {
  const brand = await getMailBrand(companyId);
  const view = opts.forInbox ? brand : ({ ...brand, ...previewBrand(brand) } as MailBrand);
  const t = catalogTrigger(code);
  if (t) {
    const [{ blocks, qrPng }, sample] = await Promise.all([sampleBlocks(t, Boolean(opts.forInbox)), liveSample(t, `${draft.subject}\n${draft.heading ?? ''}\n${draft.body}`)]);
    const mail = renderWith({ subject: draft.subject, heading: draft.heading || t.defaults.heading, body: draft.body, cc: draft.cc, bcc: draft.bcc }, view, sample, blocks);
    return { ...mail, ...(qrPng ? { qrPng } : {}) };
  }
  const ev = await prisma.notificationEvent.findFirst({ where: { companyId, code }, select: { code: true } });
  if (!ev) return { error: 'Unknown mail trigger' };
  const out = await renderEventSample(companyId, brand, draft);
  const heading = draft.heading?.trim() || eventHeading(code);
  const mail = await brandedMail(companyId, { heading, body: out.body });
  const html = opts.forInbox ? mail.html : mail.html.replace(/cid:company-logo/g, (view as { logoSrc?: string }).logoSrc ?? 'cid:company-logo');
  return { subject: out.subject ?? '', html, text: mail.text, attachments: mail.attachments, ...(mail.replyTo ? { replyTo: mail.replyTo } : {}) };
}
