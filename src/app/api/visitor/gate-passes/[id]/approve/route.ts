import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { notifyVisitorPass } from '@/lib/ess/notifyVisitorPass';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { findActiveGate } from '@/lib/visitor-gate';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: {
      personToMeet: { select: { firstName: true, lastName: true, user: { select: { email: true } } } },
      company: { select: { name: true } },
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // HR-only approvals: every pass approval requires the visitor.gate.approve
  // grant, which only HR-side roles hold. Host/assigned-approver bypass is
  // deliberately gone — the original pass always lands in HR's queue.
  const permErr = await checkVisitorPermission(request, 'approve');
  if (permErr) return permErr;
  if (pass.status !== 'PENDING_APPROVAL') {
    return NextResponse.json({ error: 'Only PENDING_APPROVAL requests can be approved' }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const userId = Number(request.headers.get('x-user-id')) || null;

  // HR may correct the gate while approving; the pass must end up with one,
  // because a gate login can only scan passes issued for its own gate.
  const gate = await findActiveGate(scope.companyId, Number(body?.gateId) || pass.gateId);
  if (!gate) {
    return NextResponse.json({ error: 'Select the gate this pass is valid at before approving' }, { status: 400 });
  }

  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: {
      status: 'APPROVED',
      gateId: gate.id,
      approvedBy: userId,
      approvedAt: new Date(),
      pendingApproverEmpId: null,
      approvalComments: body?.comments ? String(body.comments) : null,
      updatedBy: userId,
    },
  });

  const requester = pass.createdBy ? await prisma.user.findUnique({ where: { id: pass.createdBy }, select: { email: true } }) : null;

  notifyVisitorEvent({
    companyId: scope.companyId,
    event: 'VISITOR_APPROVED',
    recipients: [
      ...(requester?.email ? [{ channel: 'IN_APP' as const, address: requester.email }] : []),
      ...(pass.personToMeet?.user?.email && pass.personToMeet.user.email !== requester?.email ? [{ channel: 'IN_APP' as const, address: pass.personToMeet.user.email }] : []),
    ],
    subject: `Visitor request ${updated.gatePassNo} approved`,
    body: `Visitor ${updated.visitorName} has been approved. QR pass is valid from ${updated.validFrom.toLocaleString()} to ${updated.validTo.toLocaleString()}.`,
    visitorGatePassId: updated.id,
  });

  await notifyVisitorPass({
    companyId: scope.companyId,
    action: 'APPROVED',
    pass: updated,
    hostName: `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`,
    reason: undefined,
  });

  logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'APPROVED', userId, `Pass ${updated.gatePassNo} approved`);

  // The QR pass goes to the VISITOR's email directly via sendEmail — not the
  // notification engine's queued dispatcher. In dev the dispatcher's worker
  // context doesn't reliably see the mail envs, so queued mails could fall
  // back to console logging; this is the same proven path the mini-pass and
  // checkout-reminder mails already take. The mail carries the QR as an
  // inline image so the visitor can present it at the gate.
  // What happened to the visitor's mail, so the screen can say so instead of failing silently.
  let mailStatus: 'sent' | 'no_email' | 'not_configured' | 'failed' = updated.email ? 'sent' : 'no_email';
  if (updated.email) {
    try {
      const { isMailConfigured } = await import('@/lib/email/mailConfig');
      if (!(await isMailConfigured())) mailStatus = 'not_configured';
      const { sendEmail } = await import('@/lib/email/sendEmail');
      const QRCode = (await import('qrcode')).default;
      const qrPng = await QRCode.toBuffer(updated.qrToken, { width: 320, margin: 2 });
      const { visitorMailHtml, foodLine } = await import('@/lib/visitor-mail');
      const { brandAttachments, getMailBrand } = await import('@/lib/email/branding');
      const { footerText } = await import('@/lib/email/layout');
      const brand = await getMailBrand(updated.companyId);
      const companyName = brand.companyName;
      const host = `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`;
      const date = updated.visitDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const valid = `${updated.validFrom.toLocaleString('en-IN')} to ${updated.validTo.toLocaleString('en-IN')}`;
      const food = foodLine(updated.foodRequired, updated.foodCategory, updated.foodType);
      const details = [
        ['Visitor', updated.visitorName],
        ['Pass No', updated.gatePassNo],
        ['To meet', host],
        ['Date', date],
        ['Gate', gate.name],
        ['Purpose', updated.purposeValue ?? '—'],
        ['Food', food],
        ['Valid', valid],
      ];
      const result = await sendEmail({
        to: updated.email,
        subject: `Your visit is approved — ${updated.gatePassNo}`,
        ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
        text: `Dear ${updated.visitorName},\n\nYour visit has been approved. Present the attached QR pass at the gate.\n\n${details.map(([k, v]) => `${k.padEnd(8)}: ${v}`).join('\n')}\nQR Code : ${updated.qrToken}\n\nRegards,\n${companyName}${footerText(brand) ? `\n\n--\n${footerText(brand)}` : ''}`,
        html: visitorMailHtml(brand, {
          heading: 'Visit Approved',
          greeting: `Dear ${updated.visitorName},`,
          intro: 'your visit has been approved. Present the QR below at the gate — it allows one check-in and one check-out.',
          qrCid: 'qr',
          rows: details.map(([label, value]) => ({ label, value })),
          footer: 'Check out at the gate when you leave — the same QR closes the visit.',
        }),
        attachments: [{ filename: 'qr.png', content: qrPng, contentType: 'image/png', cid: 'qr' }, ...brandAttachments(brand)],
      });
      if (!result.ok) {
        mailStatus = 'failed';
        console.error('[visitor-qr] send failed for pass', updated.id, result.error);
      }
    } catch (err) {
      mailStatus = 'failed';
      console.error('[visitor-qr] send failed for pass', updated.id, err);
    }
  }

  return NextResponse.json({ ...updated, mailStatus });
}
