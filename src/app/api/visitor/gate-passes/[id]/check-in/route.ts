import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { gateMismatch, gateNameMap, getGateScope } from '@/lib/visitor-gate';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const body = await request.json().catch(() => ({}));

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: {
      company: { select: { name: true } },
      personToMeet: { select: { firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true, user: { select: { email: true } } } },
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (pass.status !== 'APPROVED') return NextResponse.json({ error: 'Pass is not approved' }, { status: 400 });

  const gateScope = await getGateScope(request, scope.companyId);
  const gateNames = await gateNameMap(scope.companyId);
  const wrongGate = gateMismatch(gateScope, pass, gateNames);
  if (wrongGate) return NextResponse.json({ error: wrongGate }, { status: 403 });
  // The gate recorded on the movement: the login's own gate, else the pass's.
  const gateLabel = gateScope.kind === 'gate' ? gateScope.gateName : (pass.gateId ? gateNames.get(pass.gateId) : null) ?? (body?.gate ? String(body.gate) : null);

  const { loadVisitorGateConfig } = await import('@/lib/visitorConfig');
  const cfg = await loadVisitorGateConfig(scope.companyId);

  // Compared with the pass window on the same (Indian wall-clock) footing — see istWallNow.
  const { istWallNow } = await import('@/lib/istClock');
  const now = istWallNow();
  // Early check-in grace: security can let a visitor in up to
  // cfg.earlyCheckInGraceMinutes before the approved window opens.
  const earliestIn = new Date(pass.validFrom.getTime() - cfg.earlyCheckInGraceMinutes * 60 * 1000);
  if (now < earliestIn || now > pass.validTo) {
    return NextResponse.json({ error: 'Pass is outside the valid visit window' }, { status: 400 });
  }

  // "Photo required at check-in" is a company setting. When on, inward cannot
  // proceed without the gate photo (the mini pass is built from it); when off
  // the badge simply carries no photo.
  if (cfg.photoRequiredOnCheckIn && !pass.photoUrl) {
    return NextResponse.json({ error: 'Visitor photo is required before check-in' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: {
      status: 'CHECKED_IN',
      checkInBy: userId,
      checkInTime: now,
      checkInGate: gateLabel,
      updatedBy: userId,
    },
  });

  notifyVisitorEvent({
    companyId: scope.companyId,
    event: 'VISITOR_CHECKED_IN',
    recipients: [
      ...(pass.personToMeet?.user?.email ? [{ channel: 'IN_APP' as const, address: pass.personToMeet.user.email }] : []),
    ],
    subject: `Visitor ${updated.visitorName} checked in`,
    body: `Visitor ${updated.visitorName} has checked in at ${updated.checkInTime?.toLocaleString()} (${updated.checkInGate ?? 'main gate'}).`,
    visitorGatePassId: updated.id,
  });

  logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'CHECKED_IN', userId, `In at ${updated.checkInGate ?? 'gate'}`);

  // Mini pass → the visitor's mailbox. Generated after the photo lands on the
  // pass so the badge carries the live gate photo.
  if (updated.email) {
    try {
      const { generateVisitorMiniPassPdf } = await import('@/lib/visitor-pdf');
      const { sendEmail } = await import('@/lib/email/sendEmail');
      const pdf = await generateVisitorMiniPassPdf({ ...updated, company: pass.company, personToMeet: pass.personToMeet });
      const { visitorMailHtml, foodLine } = await import('@/lib/visitor-mail');
      const { brandAttachments, getMailBrand } = await import('@/lib/email/branding');
      const { footerText } = await import('@/lib/email/layout');
      const brand = await getMailBrand(updated.companyId);
      const companyName = brand.companyName;
      const food = foodLine(updated.foodRequired, updated.foodCategory, updated.foodType);
      const rows = [
        { label: 'Pass', value: updated.gatePassNo },
        { label: 'Valid till', value: updated.validTo.toLocaleString('en-IN') },
        { label: 'Food', value: food },
      ];
      await sendEmail({
        to: updated.email,
        subject: `Your visitor pass — ${updated.gatePassNo}`,
        ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
        text: `Dear ${updated.visitorName},\n\nYou have been checked in. Your visitor pass is attached — show it at reception. Remember to check out at the gate when you leave.\n\nPass: ${updated.gatePassNo}\nValid till: ${updated.validTo.toLocaleString('en-IN')}\nFood: ${food}\n\nRegards,\n${companyName}${footerText(brand) ? `\n\n--\n${footerText(brand)}` : ''}`,
        html: visitorMailHtml(brand, {
          heading: 'You are checked in',
          greeting: `Dear ${updated.visitorName},`,
          intro: 'welcome — your visitor pass is attached as a PDF badge. Show it at reception and remember to check out at the gate when you leave.',
          rows,
          footer: 'Your pass badge is attached. The QR from your approval mail closes the visit at check-out.',
        }),
        attachments: [{ filename: `visitor-pass-${updated.gatePassNo.replace(/\//g, '-')}.pdf`, content: Buffer.from(pdf), contentType: 'application/pdf' }, ...brandAttachments(brand)],
      });
      logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'PASS_EMAILED', userId, `Mini pass mailed to ${updated.email}`);
    } catch (err) {
      console.error('[visitor-mini-pass] email failed for pass', updated.id, err);
    }
  }

  return NextResponse.json(updated);
}
