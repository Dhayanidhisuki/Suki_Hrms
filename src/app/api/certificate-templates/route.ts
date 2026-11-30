/**
 * Masters → Learning → Certificates.
 *   GET   templates, setup, and which template each course / program uses
 *   POST  a built-in design (JSON), or an uploaded PDF design (multipart:
 *         name, file, isDefault) with {{placeholders}} typed into it
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auditLearning, learningAuth } from '@/lib/learning/shared';
import { notCertificateAdmin, designSchema, makeDefault } from '@/lib/learning/certificateAdmin';
import { certificatePlaceholder } from '@/lib/learning/certificatePlaceholders';
import { readPlaceholders } from '@/lib/document-placeholders';
import { saveUploadedFile } from '@/lib/file-storage';
import { safeErrorMessage } from '@/lib/safeError';

const MAX_PDF = 5 * 1024 * 1024;

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId } = auth;
    const [templates, setting, assignments, courses, programs] = await Promise.all([
      prisma.certificateTemplate.findMany({ where: { companyId, deletedAt: null }, orderBy: { name: 'asc' } }),
      prisma.certificateSetting.findUnique({ where: { companyId } }),
      prisma.certificateTemplateAssignment.findMany({ where: { companyId } }),
      prisma.course.findMany({ where: { companyId, deletedAt: null }, select: { id: true, title: true, issueCertificate: true }, orderBy: { title: 'asc' } }),
      prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true, name: true, certificationRequired: true }, orderBy: { name: 'asc' } }),
    ]);
    return NextResponse.json({
      templates: templates.map(({ filePath, ...t }) => ({ ...t, hasFile: !!filePath })),
      setting: setting ? { ...setting, signaturePath: undefined, hasSignature: !!setting.signaturePath } : null,
      assignments,
      courses,
      programs,
    });
  } catch (err) {
    console.error('[certificate-templates] list failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load certificate templates') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId, actor } = auth;

    let created;
    let unknown: string[] = [];
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const form = await request.formData().catch(() => null);
      const file = form?.get('file');
      const name = String(form?.get('name') ?? '').trim();
      if (!name || !(file instanceof File)) return NextResponse.json({ error: 'Give a name and choose a PDF' }, { status: 400 });
      if (file.size > MAX_PDF) return NextResponse.json({ error: 'The PDF is larger than 5 MB' }, { status: 400 });
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return NextResponse.json({ error: 'Upload a PDF file' }, { status: 400 });
      const found = await readPlaceholders(new Uint8Array(bytes)).catch(() => null);
      if (!found) return NextResponse.json({ error: 'This PDF could not be read' }, { status: 400 });
      if (!found.some((p) => certificatePlaceholder(p.label) === 'employeeName')) {
        return NextResponse.json({ error: 'Type {{Employee Name}} into the design where the name should print, then upload it again' }, { status: 400 });
      }
      unknown = found.filter((p) => !certificatePlaceholder(p.label)).map((p) => p.label);
      const filePath = await saveUploadedFile(bytes, `certificate-templates/${companyId}`, 'template.pdf');
      created = await prisma.certificateTemplate.create({
        data: { companyId, name: name.slice(0, 100), kind: 'UPLOAD', filePath, fileName: file.name.slice(0, 200) },
      });
      if (form?.get('isDefault') === 'true') await makeDefault(companyId, created.id);
    } else {
      const parsed = designSchema.safeParse(await request.json().catch(() => ({})));
      if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the template' }, { status: 400 });
      const { isDefault, ...data } = parsed.data;
      created = await prisma.certificateTemplate.create({ data: { ...data, companyId, kind: 'DESIGN' } });
      if (isDefault) await makeDefault(companyId, created.id);
    }
    await auditLearning(companyId, actor, 'CertificateTemplate', created.id, 'CREATE', null, created);
    return NextResponse.json({ id: created.id, unknownPlaceholders: unknown }, { status: 201 });
  } catch (err) {
    console.error('[certificate-templates] create failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the template') }, { status: 500 });
  }
}
