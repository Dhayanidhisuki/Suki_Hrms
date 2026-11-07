/**
 * Appointment Order [id] — GET, PATCH (status), DELETE.
 * BRD §6.1. Status flow: Draft → Sent → Accepted / Declined / Expired (→ Closed).
 *
 *   Sent      needs the PDF; emails it to the candidate (PDF attached) and only
 *             marks the order Sent if the mail went out — or `skipEmail` records
 *             an order handed over some other way. Candidate → APPOINTMENT_ISSUED.
 *   Accepted  candidate → APPOINTMENT_ACCEPTED.
 *   Declined  candidate returns to OFFER_ACCEPTED, but only while they are still
 *             at an appointment stage (never pulls back someone already joining).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/platform/workflow/http';
import { readDocumentBytes } from '@/lib/platform/document/service';
import { appointmentStatusSchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { APPOINTMENT_STAGES, transitionError } from '@/lib/recruitment/status-flow';
import { EVT, fmtDate, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { safeErrorMessage } from '@/lib/safeError';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, email: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
  offerLetter: { select: { id: true, offerNo: true, proposedSalary: true } },
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.appointmentOrder.findUnique({ where: { id: parseInt(id) }, include });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json();
  const parsed = appointmentStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.appointmentOrder.findUnique({
    where: { id: parseInt(id) },
    include: { candidate: { include: { currentStatus: { select: { statusCode: true } } } }, offerLetter: { select: { joiningDate: true } } },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const next = parsed.data.status;
  const moveError = transitionError('appointment', existing.status, next);
  if (moveError) return NextResponse.json({ error: moveError }, { status: 409 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  let message: string | undefined;

  if (next === 'Sent') {
    if (!existing.generatedPdfUrl && !parsed.data.skipEmail) {
      return NextResponse.json({ error: 'The joining letter has no PDF yet, so it cannot be emailed. Use Generate PDF on the row.', canSkipEmail: true }, { status: 409 });
    }
    if (!parsed.data.skipEmail) {
      let attachment: { filename: string; content: Buffer; contentType: string } | undefined;
      try {
        const docId = Number(existing.generatedPdfUrl?.match(/document\/(\d+)\/download/)?.[1]);
        const scope = getCompanyId(request);
        if (docId && !('error' in scope)) {
          const actor = await resolveActor(request);
          const { bytes } = await readDocumentBytes(scope.companyId, docId, actor);
          attachment = { filename: `${existing.apptNo.replace(/\//g, '-')}.pdf`, content: Buffer.from(bytes), contentType: 'application/pdf' };
        }
      } catch (e) {
        const msg = safeErrorMessage(e, 'Could not read the appointment order PDF');
        return NextResponse.json({ error: `The appointment order PDF could not be attached — ${msg}`, canSkipEmail: true }, { status: 502 });
      }
      if (!attachment) return NextResponse.json({ error: 'The appointment order PDF could not be found — generate it again.', canSkipEmail: true }, { status: 502 });

      const res = await sendRecruitmentEmail({
        candidateId: existing.candidateId,
        event: EVT.APPOINTMENT_ORDER,
        vars: { AppointmentNo: existing.apptNo, JoiningDate: fmtDate(existing.offerLetter?.joiningDate) },
        attachments: [attachment],
        triggeredBy: 'Manual',
        createdById: userId,
      });
      if (res.status === 'Skipped') {
        return NextResponse.json({ error: res.error ?? 'The candidate has no email address.', canSkipEmail: true }, { status: 409 });
      }
      if (res.status === 'Failed') {
        return NextResponse.json(
          { error: `The appointment email was not sent — ${res.error ?? 'unknown error'}. The order stays ${existing.status}; fix the mail setup and try again, or record it as sent manually.`, canSkipEmail: true },
          { status: 502 },
        );
      }
      message = 'Email sent with the appointment order attached.';
    }
  }

  const updateData: Record<string, unknown> = { status: next };
  if (next === 'Sent') updateData.sentAt = new Date();
  if (next === 'Accepted') updateData.acceptedAt = new Date();
  if (next === 'Declined') updateData.declinedAt = new Date();
  if (parsed.data.remarks) updateData.remarks = parsed.data.remarks;

  const record = await prisma.appointmentOrder.update({
    where: { id: existing.id },
    data: updateData,
    include,
  });

  const statusMap: Record<string, string> = {
    Sent: 'APPOINTMENT_ISSUED',
    Accepted: 'APPOINTMENT_ACCEPTED',
    Declined: 'OFFER_ACCEPTED', // back to the offer stage
  };
  const code = statusMap[next];
  if (code && existing.candidate) {
    const stage = existing.candidate.currentStatus?.statusCode ?? null;
    // Never move a candidate who is already past the appointment (joining, converted) or on another track.
    const ownsStage = stage != null && APPOINTMENT_STAGES.includes(stage);
    if (ownsStage || (next === 'Sent' && stage === 'OFFER_ACCEPTED')) {
      await setCandidateStatus(existing.candidate.id, code, {
        action: `Appointment ${next}${next === 'Sent' && parsed.data.skipEmail ? ' (recorded without email)' : ''} — ${existing.apptNo}`,
        remarks: parsed.data.remarks ?? null,
        performedById: userId,
      });
    } else {
      await prisma.candidateActivityLog.create({
        data: { candidateId: existing.candidate.id, action: `Appointment ${next} — ${existing.apptNo} (candidate stage unchanged)`, remarks: parsed.data.remarks ?? null, performedById: userId },
      });
    }
  }

  return NextResponse.json({ ...record, ...(message ? { message } : {}) });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const apptId = parseInt(id);
  const appt = await prisma.appointmentOrder.findUnique({
    where: { id: apptId },
    include: { candidate: { select: { id: true, currentStatus: { select: { statusCode: true } } } } },
  });
  if (!appt) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // An order that has gone out stays on record — decline or close it instead.
  if (appt.status !== 'Draft' && appt.status !== 'Generated') {
    return NextResponse.json({ error: `A ${appt.status} appointment order cannot be deleted — close it instead.` }, { status: 409 });
  }

  await prisma.appointmentOrder.delete({ where: { id: apptId } });

  // The candidate leaves the appointment stage only if no other order is still open.
  const stillOpen = await prisma.appointmentOrder.count({ where: { candidateId: appt.candidateId, status: { in: ['Draft', 'Generated', 'Sent', 'Accepted'] } } });
  const stage = appt.candidate?.currentStatus?.statusCode ?? null;
  if (!stillOpen && stage && APPOINTMENT_STAGES.includes(stage)) {
    await setCandidateStatus(appt.candidateId, 'OFFER_ACCEPTED', { action: `Appointment order deleted — ${appt.apptNo}` });
  }
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
