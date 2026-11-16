/**
 * Masters → Communication → Document Templates: what the page lists, loads,
 * saves and publishes. Versions are never edited once published: there is at
 * most one Draft per (company, docType); publishing it archives the previous
 * published version (effectiveTo = now) so issued documents keep naming the
 * version they used.
 */

import { prisma } from '@/lib/prisma';
import { DOC_TEMPLATE_TYPES } from '@/lib/document-templates';
import {
  DOC_GROUPS, DOC_TYPE_INFO, defaultContent, isEditableDocType, parseContent,
  type DocContent, type FormDocType, type LetterDocType,
} from './content';

export type TemplateSummary = {
  docType: string;
  label: string;
  group: string;
  kind: 'LETTER' | 'FORM';
  /** What prints today: the editor template, an uploaded PDF, or the built-in layout. */
  source: 'TEMPLATE' | 'UPLOAD' | 'BUILT_IN';
  publishedVersion: number | null;
  publishedAt: Date | null;
  hasDraft: boolean;
  variantCount: number;
  uploadFileName: string | null;
  mailTriggers: string[];
};

export async function listTemplates(companyId: number): Promise<{ groups: string[]; types: TemplateSummary[] }> {
  const [rows, uploads, rules] = await Promise.all([
    prisma.documentTemplate.findMany({
      where: { companyId, status: { in: ['Draft', 'Published'] } },
      select: { docType: true, status: true, versionNo: true, publishedAt: true, contentJson: true },
    }),
    prisma.documentTemplateFile.findMany({
      where: { companyId, isActive: true },
      orderBy: { versionNo: 'desc' },
      select: { docType: true, fileName: true },
    }),
    prisma.mailAttachmentRule.findMany({ where: { companyId, isEnabled: true }, select: { triggerCode: true, docTypes: true } }),
  ]);
  const types: TemplateSummary[] = (Object.keys(DOC_TYPE_INFO) as (LetterDocType | FormDocType)[]).map((docType) => {
    const info = DOC_TYPE_INFO[docType];
    const published = rows.find((r) => r.docType === docType && r.status === 'Published');
    const draft = rows.find((r) => r.docType === docType && r.status === 'Draft');
    const upload = uploads.find((u) => u.docType === docType);
    const content = published ? parseContent(published.contentJson) : null;
    const variantCount = content?.kind === 'LETTER' ? content.sections.reduce((n, s) => n + s.variants.length, 0) : 0;
    // A published form template only adjusts settings; the upload (if any) still draws the form.
    const source: TemplateSummary['source'] = published && info.kind === 'LETTER' ? 'TEMPLATE' : upload ? 'UPLOAD' : published ? 'TEMPLATE' : 'BUILT_IN';
    return {
      docType,
      label: info.label,
      group: info.group,
      kind: info.kind,
      source,
      publishedVersion: published?.versionNo ?? null,
      publishedAt: published?.publishedAt ?? null,
      hasDraft: Boolean(draft),
      variantCount,
      uploadFileName: upload?.fileName ?? null,
      mailTriggers: rules.filter((r) => r.docTypes.split(',').includes(docType)).map((r) => r.triggerCode),
    };
  });
  return { groups: DOC_GROUPS, types };
}

export type TemplateDetail = {
  docType: string;
  label: string;
  kind: 'LETTER' | 'FORM';
  /** What the editor opens: the draft, else the published version, else the ready-made wording. */
  content: DocContent;
  editing: 'DRAFT' | 'PUBLISHED' | 'DEFAULT';
  draft: { versionNo: number; updatedAt: Date; sourceFileName: string | null } | null;
  published: { versionNo: number; publishedAt: Date | null } | null;
  history: { versionNo: number; status: string; publishedAt: Date | null; effectiveTo: Date | null; sourceFileName: string | null }[];
  upload: { id: number; fileName: string; versionNo: number } | null;
  /** Upload-only types (forms) keep the PDF upload; the page shows it under "Your own designed PDF". */
  uploadSupported: boolean;
};

export async function templateDetail(companyId: number, docType: string): Promise<TemplateDetail | null> {
  if (!isEditableDocType(docType)) return null;
  const info = DOC_TYPE_INFO[docType];
  const [versions, upload] = await Promise.all([
    prisma.documentTemplate.findMany({
      where: { companyId, docType },
      orderBy: { versionNo: 'desc' },
      select: { id: true, versionNo: true, status: true, contentJson: true, publishedAt: true, effectiveTo: true, updatedAt: true, sourceFileName: true },
    }),
    prisma.documentTemplateFile.findFirst({
      where: { companyId, docType, isActive: true },
      orderBy: { versionNo: 'desc' },
      select: { id: true, fileName: true, versionNo: true },
    }),
  ]);
  const draft = versions.find((v) => v.status === 'Draft') ?? null;
  const published = versions.find((v) => v.status === 'Published') ?? null;
  const open = draft ?? published;
  const content = (open && parseContent(open.contentJson)) || defaultContent(docType);
  return {
    docType,
    label: info.label,
    kind: info.kind,
    content,
    editing: draft ? 'DRAFT' : published ? 'PUBLISHED' : 'DEFAULT',
    draft: draft ? { versionNo: draft.versionNo, updatedAt: draft.updatedAt, sourceFileName: draft.sourceFileName } : null,
    published: published ? { versionNo: published.versionNo, publishedAt: published.publishedAt } : null,
    history: versions
      .filter((v) => v.status !== 'Draft')
      .map((v) => ({ versionNo: v.versionNo, status: v.status, publishedAt: v.publishedAt, effectiveTo: v.effectiveTo, sourceFileName: v.sourceFileName })),
    upload,
    uploadSupported: DOC_TEMPLATE_TYPES.some((t) => t.code === docType),
  };
}

/** Save the editor's content as the draft (one draft per document type). */
export async function saveDraft(
  companyId: number,
  docType: string,
  raw: unknown,
  userId: number | null,
  sourceFileName?: string | null,
): Promise<{ ok: true; versionNo: number } | { error: string }> {
  if (!isEditableDocType(docType)) return { error: 'Unknown document type' };
  const content = parseContent(raw);
  if (!content) return { error: 'The template content is not valid' };
  if (content.kind !== DOC_TYPE_INFO[docType].kind) return { error: 'This document type takes different content' };
  if (content.kind === 'LETTER' && !content.sections.length) return { error: 'Add at least one section' };
  const title = (content.title || DOC_TYPE_INFO[docType].label).slice(0, 150);
  const json = JSON.stringify(content);

  const draft = await prisma.documentTemplate.findFirst({ where: { companyId, docType, status: 'Draft' }, select: { id: true, versionNo: true } });
  if (draft) {
    await prisma.documentTemplate.update({
      where: { id: draft.id },
      data: { title, contentJson: json, updatedByUserId: userId, ...(sourceFileName !== undefined ? { sourceFileName } : {}) },
    });
    return { ok: true, versionNo: draft.versionNo };
  }
  const last = await prisma.documentTemplate.findFirst({ where: { companyId, docType }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });
  const versionNo = (last?.versionNo ?? 0) + 1;
  try {
    await prisma.documentTemplate.create({
      data: { companyId, docType, versionNo, status: 'Draft', title, contentJson: json, sourceFileName: sourceFileName ?? null, updatedByUserId: userId },
    });
  } catch (e) {
    // Two saves raced to create the first draft (unique companyId + docType + versionNo):
    // the other one won, so this save goes into that draft.
    if ((e as { code?: string }).code !== 'P2002') throw e;
    const raced = await prisma.documentTemplate.findFirst({ where: { companyId, docType, status: 'Draft' }, select: { id: true, versionNo: true } });
    if (!raced) return { error: 'Someone else changed this template at the same time — reload and try again' };
    await prisma.documentTemplate.update({ where: { id: raced.id }, data: { title, contentJson: json, updatedByUserId: userId } });
    return { ok: true, versionNo: raced.versionNo };
  }
  return { ok: true, versionNo };
}

/** Publish the draft: it prints from now on; the previous version is archived. */
export async function publishDraft(companyId: number, docType: string, userId: number | null): Promise<{ ok: true; versionNo: number } | { error: string }> {
  const draft = await prisma.documentTemplate.findFirst({ where: { companyId, docType, status: 'Draft' } });
  if (!draft) return { error: 'There is no draft to publish — save your changes first' };
  const content = parseContent(draft.contentJson);
  if (!content) return { error: 'The draft is not valid — open it and save again' };
  const now = new Date();
  await prisma.$transaction([
    prisma.documentTemplate.updateMany({
      where: { companyId, docType, status: 'Published' },
      data: { status: 'Archived', effectiveTo: now },
    }),
    prisma.documentTemplate.update({
      where: { id: draft.id },
      data: { status: 'Published', effectiveFrom: now, publishedAt: now, publishedByUserId: userId },
    }),
  ]);
  return { ok: true, versionNo: draft.versionNo };
}

export async function discardDraft(companyId: number, docType: string): Promise<void> {
  await prisma.documentTemplate.deleteMany({ where: { companyId, docType, status: 'Draft' } });
}

/** Stop using the published template: the uploaded PDF (if any) or the built-in layout prints again. */
export async function stopUsing(companyId: number, docType: string): Promise<void> {
  await prisma.documentTemplate.updateMany({
    where: { companyId, docType, status: 'Published' },
    data: { status: 'Archived', effectiveTo: new Date() },
  });
}

/** Copy an older version into the draft, to edit or publish again. */
export async function restoreVersion(companyId: number, docType: string, versionNo: number, userId: number | null) {
  const row = await prisma.documentTemplate.findFirst({ where: { companyId, docType, versionNo }, select: { contentJson: true, sourceFileName: true } });
  if (!row) return { error: 'Version not found' };
  return saveDraft(companyId, docType, row.contentJson, userId, row.sourceFileName);
}

export type Lookup = { value: number; label: string };

/** The masters a variant rule can name. */
export async function variantLookups(companyId: number) {
  const active = { isActive: true, deletedAt: null };
  const [designations, grades, departments, employeeTypes, units] = await Promise.all([
    prisma.designation.findMany({ where: active, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.grade.findMany({ where: active, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.department.findMany({ where: active, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.employeeType.findMany({ where: active, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.unit.findMany({ where: { companyId, ...active }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  const map = (rows: { id: number; name: string }[]): Lookup[] => rows.map((r) => ({ value: r.id, label: r.name }));
  return {
    designations: map(designations),
    grades: map(grades),
    departments: map(departments),
    employeeTypes: map(employeeTypes),
    units: map(units),
    employmentTypes: ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'],
  };
}
