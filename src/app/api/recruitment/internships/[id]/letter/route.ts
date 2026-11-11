/**
 * POST /api/recruitment/internships/:id/letter  { kind: 'acceptance' | 'completion', sendEmail?: boolean }
 *
 * Issues the intern's acceptance letter or completion certificate from the
 * company's document template, files it against the candidate, and emails it
 * to them (unless sendEmail is false). The acceptance letter is what accepts
 * the intern: an Applied internship becomes Accepted. The certificate needs a
 * Completed internship. Re-issuing gives a fresh letter with a new number.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { requireRecruitment } from '@/lib/recruitment/access';
import { safeErrorMessage } from '@/lib/safeError';
import { LetterPdfError, renderInternshipLetterPdf } from '@/lib/recruitment/letter-pdf';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { longDate } from '@/lib/recruitment/letter-sources';

const bodySchema = z.object({
  kind: z.enum(['acceptance', 'completion']),
  sendEmail: z.boolean().optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireRecruitment(request, 'work', 'Only HR can issue internship letters.');
  if (denied) return denied;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'kind must be "acceptance" or "completion"' }, { status: 400 });
  const { kind } = parsed.data;

  const internship = await prisma.internship.findFirst({
    where: { id, candidate: { deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] } },
    include: { department: { select: { name: true } }, mentor: { select: { firstName: true, lastName: true } } },
  });
  if (!internship) return NextResponse.json({ error: 'Internship not found' }, { status: 404 });

  if (kind === 'acceptance' && !['Applied', 'Accepted', 'Active'].includes(internship.status)) {
    return NextResponse.json({ error: `An internship that is ${internship.status} cannot get an acceptance letter.` }, { status: 409 });
  }
  if (kind === 'completion' && !['Completed', 'Converted'].includes(internship.status)) {
    return NextResponse.json({ error: 'Mark the internship Completed before issuing the completion certificate.' }, { status: 409 });
  }

  let rendered;
  try {
    rendered = await renderInternshipLetterPdf(internship.id, kind, request);
  } catch (err) {
    if (err instanceof LetterPdfError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: safeErrorMessage(err, 'Letter generation failed') }, { status: 500 });
  }

  if (kind === 'acceptance' && internship.status === 'Applied') {
    await prisma.internship.update({ where: { id: internship.id }, data: { status: 'Accepted' } });
  }
  await prisma.candidateActivityLog.create({
    data: {
      candidateId: internship.candidateId,
      action: `${kind === 'acceptance' ? 'Internship acceptance letter' : 'Internship completion certificate'} issued — ${rendered.referenceNo}`,
      fromStatus: internship.status,
      toStatus: kind === 'acceptance' && internship.status === 'Applied' ? 'INTERNSHIP_ACCEPTED' : null,
    },
  });

  let email: { status: string; error?: string } = { status: 'Skipped' };
  if (parsed.data.sendEmail !== false) {
    email = await sendRecruitmentEmail({
      candidateId: internship.candidateId,
      event: kind === 'acceptance' ? EVT.INTERNSHIP_ACCEPTANCE : EVT.INTERNSHIP_COMPLETION,
      vars: {
        InternId: internship.internId,
        InternshipPeriod: `${longDate(internship.trainingStart)} to ${longDate(internship.trainingEnd)}`,
        MentorName: internship.mentor ? `${internship.mentor.firstName} ${internship.mentor.lastName}`.trim() : '',
        ...(internship.department?.name ? { Department: internship.department.name } : {}),
      },
      attachments: [{ filename: `${rendered.referenceNo.replace(/\//g, '-')}.pdf`, content: Buffer.from(rendered.pdf), contentType: 'application/pdf' }],
      triggeredBy: 'Manual',
      createdById: Number(request.headers.get('x-user-id')) || null,
    });
  }

  return NextResponse.json({
    pdfUrl: rendered.pdfUrl,
    referenceNo: rendered.referenceNo,
    status: kind === 'acceptance' && internship.status === 'Applied' ? 'Accepted' : internship.status,
    email,
  });
}
