/**
 * Appointment Order API — list, create (auto KAPLHR/Appt/YYYY/NNNN).
 * BRD §6.1. Declined → revert candidate to Offer Accepted.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { appointmentOrderCreateSchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { renderAppointmentOrderPdf } from '@/lib/recruitment/letter-pdf';
import { documentGate, gateMessage } from '@/lib/recruitment/document-rules';
import { safeErrorMessage } from '@/lib/safeError';
import { getCompanyId } from '@/lib/companyScope';

const APPT_SEQ_KEY = 'appointment-order';

function formatApptNo(year: number, n: number): string {
  return `KAPLHR/Appt/${year}/${String(n).padStart(4, '0')}`;
}

async function allocateApptNo(): Promise<string> {
  const year = new Date().getFullYear();
  const seq = await prisma.employeeIdSequence.upsert({
    where: { counterKey: APPT_SEQ_KEY },
    create: { counterKey: APPT_SEQ_KEY, lastNumber: 0 },
    update: {},
  });
  let n = seq.lastNumber;
  for (let i = 0; i < 10000; i += 1) {
    n += 1;
    const apptNo = formatApptNo(year, n);
    const taken = await prisma.appointmentOrder.findFirst({ where: { apptNo }, select: { id: true } });
    if (!taken) {
      await prisma.employeeIdSequence.update({ where: { counterKey: APPT_SEQ_KEY }, data: { lastNumber: n } });
      return apptNo;
    }
  }
  throw new Error('Could not allocate appointment number');
}

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, email: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
  offerLetter: { select: { id: true, offerNo: true, proposedSalary: true } },
} as const;

function createOrder(candidateId: number, offerLetterId: number, apptNo: string, appointmentTemplateId: number | null) {
  return prisma.appointmentOrder.create({ data: { candidateId, apptNo, offerLetterId, appointmentTemplateId, status: 'Draft' }, include });
}

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');
  const where: Record<string, unknown> = { candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.appointmentOrder.findMany({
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
  const parsed = appointmentOrderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // An appointment order follows an accepted offer — and there is one live order per candidate.
  const offers = await prisma.offerLetter.findMany({ where: { candidateId: candidate.id }, orderBy: { createdAt: 'desc' } });
  // "Closed" is how an accepted offer is closed off to enable joining — it still counts if it was accepted.
  const accepted = (o: { status: string; acceptedAt: Date | null }) => o.status === 'Accepted' || (o.status === 'Closed' && o.acceptedAt != null);
  const offer = parsed.data.offerLetterId
    ? offers.find((o) => o.id === parsed.data.offerLetterId)
    : offers.find(accepted);
  if (parsed.data.offerLetterId && !offer) {
    return NextResponse.json({ error: 'That offer letter does not belong to this candidate.' }, { status: 409 });
  }
  if (!offer || !accepted(offer)) {
    return NextResponse.json(
      { error: offer ? `Offer ${offer.offerNo} is ${offer.status} — the candidate must accept the offer before a joining letter is issued.` : 'No accepted offer on file — generate, send and get the offer accepted first.' },
      { status: 409 },
    );
  }
  const live = await prisma.appointmentOrder.findFirst({
    where: { candidateId: candidate.id, status: { in: ['Draft', 'Generated', 'Sent', 'Accepted'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (live) {
    return NextResponse.json({ error: `${candidate.firstName} ${candidate.lastName} already has a joining letter (${live.apptNo}, ${live.status}). Decline or close it before issuing another.` }, { status: 409 });
  }

  // Documents due before the joining letter must be verified first.
  const gate = await documentGate(candidate, offer.employmentType, 'BEFORE_JOINING');
  const docProblem = gateMessage(gate);
  if (docProblem) return NextResponse.json({ error: docProblem }, { status: 409 });

  const appointmentTemplateId = parsed.data.appointmentTemplateId ?? null;
  if (appointmentTemplateId) {
    const tpl = await prisma.appointmentTemplate.findFirst({ where: { id: appointmentTemplateId, isActive: true, deletedAt: null }, select: { id: true } });
    if (!tpl) return NextResponse.json({ error: 'That appointment template is inactive or was removed — pick another.' }, { status: 409 });
  }

  // The number is allocated, then claimed by the unique apptNo — retry if two orders race for it.
  let record: Awaited<ReturnType<typeof createOrder>> | null = null;
  let apptNo = '';
  for (let attempt = 0; attempt < 5 && !record; attempt += 1) {
    apptNo = await allocateApptNo();
    try {
      record = await createOrder(candidate.id, offer.id, apptNo, appointmentTemplateId);
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
  }
  if (!record) return NextResponse.json({ error: 'Could not allocate an appointment number — try again.' }, { status: 503 });

  await setCandidateStatus(candidate.id, 'APPOINTMENT_DRAFT', {
    action: `Appointment order created — ${apptNo}`,
  });

  // Render from the company's APPOINTMENT_LETTER document template. A render
  // failure leaves the Draft in place; the tab offers "Generate PDF" to retry.
  let generatedPdfUrl: string | null = null;
  let pdfError: string | null = null;
  try {
    generatedPdfUrl = (await renderAppointmentOrderPdf(record.id, request)).pdfUrl;
  } catch (err) {
    pdfError = safeErrorMessage(err, 'PDF generation failed');
  }

  return NextResponse.json({ ...record, generatedPdfUrl, pdfError }, { status: 201 });
}
