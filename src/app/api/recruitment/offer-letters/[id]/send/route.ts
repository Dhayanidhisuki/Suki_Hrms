/**
 * POST /api/recruitment/offer-letters/:id/send  { skipEmail?: boolean, validUntil?: 'yyyy-mm-dd' }
 *
 * Emails the generated offer letter (PDF attached) to the candidate with the
 * "Offer Letter" template and, only if the mail provider accepted it, marks the
 * offer Sent (candidate → OFFER_SENT) and starts its validity period. When the
 * email cannot be sent the offer stays Generated and the reason is returned, so
 * HR can fix the mail setup and retry — or pass skipEmail to record an offer
 * that was handed over some other way.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/platform/workflow/http';
import { readDocumentBytes } from '@/lib/platform/document/service';
import { LetterPdfError, defaultOfferValidUntil, renderOfferLetterPdf } from '@/lib/recruitment/letter-pdf';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { EVT, fmtDate, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { skipEmail?: boolean; validUntil?: string };

  const offer = await prisma.offerLetter.findUnique({ where: { id: parseInt(id) }, include: { candidate: true } });
  if (!offer) return NextResponse.json({ error: 'Offer not found' }, { status: 404 });
  if (offer.status !== 'Generated' && offer.status !== 'Sent') {
    return NextResponse.json({ error: `This offer is ${offer.status.toLowerCase()}, so it cannot be sent — generate the offer first.` }, { status: 409 });
  }

  // Keep the date printed on the letter, unless it has already passed or a new one was asked for.
  const stored = offer.validUntil && offer.validUntil.getTime() >= Date.now() - 86_400_000 ? offer.validUntil : null;
  const validUntil = body.validUntil ? new Date(body.validUntil) : stored ?? defaultOfferValidUntil();
  if (Number.isNaN(validUntil.getTime()) || validUntil.getTime() < Date.now() - 86_400_000) {
    return NextResponse.json({ error: 'The offer validity date must be today or later.' }, { status: 400 });
  }

  let emailNote: string | null = null;
  if (!body.skipEmail) {
    // The letter: render it if it was never generated, then read the filed PDF.
    // A changed date means the letter must be made again, so that it prints the right one.
    const dateChanged = offer.validUntil?.getTime() !== validUntil.getTime();
    if (dateChanged) await prisma.offerLetter.update({ where: { id: offer.id }, data: { validUntil } });
    let pdfUrl = dateChanged ? null : offer.generatedPdfUrl;
    let attachment: { filename: string; content: Buffer; contentType: string } | undefined;
    try {
      if (!pdfUrl) pdfUrl = (await renderOfferLetterPdf(offer.id, request)).pdfUrl;
      const docId = Number(pdfUrl?.match(/document\/(\d+)\/download/)?.[1]);
      const scope = getCompanyId(request);
      if (docId && !('error' in scope)) {
        const actor = await resolveActor(request);
        const { bytes } = await readDocumentBytes(scope.companyId, docId, actor);
        attachment = { filename: `${offer.offerNo.replace(/\//g, '-')}.pdf`, content: Buffer.from(bytes), contentType: 'application/pdf' };
      }
    } catch (e) {
      const msg = e instanceof LetterPdfError ? e.message : safeErrorMessage(e, 'Could not prepare the offer letter PDF');
      return NextResponse.json({ error: `The offer letter PDF could not be attached — ${msg}`, canSkipEmail: true }, { status: 502 });
    }
    if (!attachment) return NextResponse.json({ error: 'The offer letter PDF could not be found — generate it again.', canSkipEmail: true }, { status: 502 });

    const res = await sendRecruitmentEmail({
      candidateId: offer.candidateId,
      event: EVT.OFFER_LETTER,
      vars: { OfferNo: offer.offerNo, JoiningDate: fmtDate(offer.joiningDate), OfferValidUntil: fmtDate(validUntil) },
      attachments: [attachment],
      triggeredBy: 'Manual',
      createdById: Number(request.headers.get('x-user-id')) || null,
    });
    if (res.status === 'Skipped') {
      return NextResponse.json({ error: res.error ?? 'The candidate has no email address.' }, { status: 409 });
    }
    if (res.status === 'Failed') {
      return NextResponse.json(
        { error: `The offer email was not sent — ${res.error ?? 'unknown error'}. The offer stays Generated; fix the mail setup and try again, or record it as sent manually.`, canSkipEmail: true },
        { status: 502 },
      );
    }
    emailNote = 'Email sent with the offer letter attached.';
  }

  const alreadySent = offer.status === 'Sent';
  const record = await prisma.offerLetter.update({
    where: { id: offer.id },
    data: { status: 'Sent', sentAt: alreadySent ? offer.sentAt : new Date(), validUntil },
  });
  if (!alreadySent) {
    await setCandidateStatus(offer.candidateId, 'OFFER_SENT', {
      action: `Offer Sent — ${offer.offerNo}${body.skipEmail ? ' (recorded without email)' : ''}`,
      remarks: `Valid until ${fmtDate(validUntil)}`,
      performedById: Number(request.headers.get('x-user-id')) || null,
    });
  }
  return NextResponse.json({ ...record, message: emailNote ?? 'Offer recorded as sent.' });
}
