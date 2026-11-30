/** GET — a sample certificate printed with this template (id 0 = the built-in classic design). */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { notCertificateAdmin } from '@/lib/learning/certificateAdmin';
import { learningAuth } from '@/lib/learning/shared';
import { certificateSetting } from '@/lib/learning/certificateConfig';
import { generateCertificatePdf } from '@/lib/learning/certificatePdf';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId } = auth;
    const id = Number((await params).id);
    const template = id ? await prisma.certificateTemplate.findFirst({ where: { id, companyId, deletedAt: null } }) : null;
    if (id && !template) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    const [company, setup] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
      certificateSetting(companyId),
    ]);
    const today = new Date();
    const pdf = await generateCertificatePdf({
      companyId,
      companyName: company?.name ?? '',
      certificateNumber: 'SAMPLE-0001',
      employeeName: 'Sample Employee',
      employeeCode: 'EMP000',
      title: 'Sample Course Name',
      mode: 'CLASSROOM',
      completedOn: today,
      hours: 8,
      issueDate: today,
      expiryDate: new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()),
      template,
      setup,
    });
    return new NextResponse(Buffer.from(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="certificate-preview.pdf"', 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    console.error('[certificate-templates] preview failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not make the preview') }, { status: 500 });
  }
}
