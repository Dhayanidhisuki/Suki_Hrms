/**
 * Offer Letter API — list, generate (BRD §5.15).
 *
 * Lifecycle of one OfferLetter row per selection:
 *   Draft (final-selection proposal) → Pending Offer (approved via the
 *   Recruitment Approval Matrix) → Generated (this POST) → Sent → Accepted /
 *   Rejected / Expired.
 *
 * POST upgrades the candidate's approved proposal ('Pending Offer') to
 * 'Generated' — it does not create a second offer row — and refuses while
 * the proposal is still awaiting approval or was never made. The candidate
 * moves to OFFER_GENERATED; "Sent" is a separate step (the [id] PATCH).
 *
 * GET  /api/recruitment/offer-letters?candidateId=
 * POST /api/recruitment/offer-letters
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { offerLetterCreateSchema } from '@/lib/validations/recruitment';
import { allocateOfferNo } from '@/lib/recruitment/offer-sequence';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { renderOfferLetterPdf } from '@/lib/recruitment/letter-pdf';
import { employeeTypeProblem } from '@/lib/recruitment/employee-types';
import { safeErrorMessage } from '@/lib/safeError';
import { getCompanyId } from '@/lib/companyScope';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, email: true, mobile: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
  offerTemplate: { select: { id: true, templateName: true, templateCode: true } },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');
  const where: Record<string, unknown> = { candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.offerLetter.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include,
  });
  return NextResponse.json({ data: records });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = offerLetterCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: { currentStatus: { select: { statusCode: true, statusName: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // Approval gate — the latest proposal decides.
  const latest = await prisma.offerLetter.findFirst({
    where: { candidateId: candidate.id },
    orderBy: { createdAt: 'desc' },
  });
  if (!latest) {
    return NextResponse.json(
      { error: 'No final selection on file — propose the selection (Selection & Joining → Final Selection) and get it approved before generating the offer.' },
      { status: 409 },
    );
  }
  if (latest.status === 'Draft') {
    return NextResponse.json(
      { error: `Final selection ${latest.offerNo} is awaiting approval (Approvals → Final Selection). The offer can be generated once it is approved.` },
      { status: 409 },
    );
  }
  if (latest.status === 'Negotiating') {
    return NextResponse.json(
      { error: `Offer ${latest.offerNo} is being negotiated — change the applicant's salary, then use "Re-offer" so the new version is approved and generated.` },
      { status: 409 },
    );
  }
  if (['Sent', 'Accepted', 'Closed'].includes(latest.status)) {
    return NextResponse.json(
      { error: `Offer ${latest.offerNo} is already ${latest.status}. Track it on the Offer Letter tab.` },
      { status: 409 },
    );
  }

  // The proposal's own type stays valid even if it predates the master list.
  if (parsed.data.employmentType !== latest.employmentType) {
    const typeProblem = await employeeTypeProblem(parsed.data.employmentType);
    if (typeProblem) return NextResponse.json({ error: typeProblem }, { status: 400 });
  }

  // Pending Offer (approved), Generated (re-generate), Rejected / Expired
  // (revise) all upgrade the same row. A declined/expired offer gets a fresh
  // offer number so the letter history stays distinct.
  const reissue = latest.status === 'Rejected' || latest.status === 'Expired';
  const offerNo = reissue ? await allocateOfferNo() : latest.offerNo;
  // The applicant's own draft salary (negotiated) is the offer's CTC when there is one.
  const draft = await prisma.candidateSalaryDraft.findUnique({ where: { candidateId: candidate.id }, select: { annualCtc: true } });
  const offeredCtc = draft ? Number(draft.annualCtc) : parsed.data.proposedSalary;

  const record = await prisma.offerLetter.update({
    where: { id: latest.id },
    data: {
      offerNo,
      offerTemplateId: parsed.data.offerTemplateId ?? latest.offerTemplateId,
      status: 'Generated',
      proposedSalary: offeredCtc,
      ctc: offeredCtc,
      ...(reissue ? { version: { increment: 1 } } : {}),
      joiningDate: parsed.data.joiningDate,
      employmentType: parsed.data.employmentType,
      reportingManagerId: parsed.data.reportingManagerId ?? latest.reportingManagerId,
      locationId: parsed.data.locationId ?? latest.locationId,
      probationMonths: parsed.data.probationMonths,
      remarks: parsed.data.remarks ?? latest.remarks,
      validUntil: null, // a new letter gets a new validity period when it is rendered
      sentAt: null,
      acceptedAt: null,
      expiredAt: null,
    },
    include,
  });

  await setCandidateStatus(candidate.id, 'OFFER_GENERATED', {
    action: `${reissue ? 'Revised offer' : 'Offer letter'} generated — ${offerNo}`,
    remarks: parsed.data.remarks ?? null,
  });

  // Render the letter from the company's OFFER_LETTER document template and
  // file it against the candidate. A render failure must not undo the offer:
  // the row stays Generated and the tab offers "Generate PDF" to retry.
  let generatedPdfUrl: string | null = null;
  let pdfError: string | null = null;
  try {
    generatedPdfUrl = (await renderOfferLetterPdf(record.id, request)).pdfUrl;
  } catch (err) {
    pdfError = safeErrorMessage(err, 'PDF generation failed');
  }

  return NextResponse.json({ ...record, generatedPdfUrl, pdfError }, { status: 201 });
}
