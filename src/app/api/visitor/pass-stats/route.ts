import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

const GATE_ROLES = new Set(['security', 'security-lead']);

function rangeFor(period: Period, date: Date): { from: Date; to: Date; label: string } {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (period === 'daily') {
    return { from: d, to: new Date(d.getTime() + 86400000), label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) };
  }
  if (period === 'weekly') {
    const day = (d.getDay() + 6) % 7; // Monday-start
    const from = new Date(d.getTime() - day * 86400000);
    const to = new Date(from.getTime() + 7 * 86400000);
    return { from, to, label: `${from.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${new Date(to.getTime() - 1).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` };
  }
  if (period === 'monthly') {
    const from = new Date(d.getFullYear(), d.getMonth(), 1);
    const to = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    return { from, to, label: from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
  }
  const from = new Date(d.getFullYear(), 0, 1);
  return { from, to: new Date(d.getFullYear() + 1, 0, 1), label: String(d.getFullYear()) };
}

function summarize(passes: { visitorTypeValue: string | null; partyName: string | null; foodRequired: boolean; noOfPersons: number }[]) {
  const byType: Record<string, number> = {};
  const byParty: Record<string, { passes: number; visitors: number; foodCoupons: number }> = {};
  let foodCoupons = 0;
  for (const p of passes) {
    const t = p.visitorTypeValue ?? 'UNKNOWN';
    byType[t] = (byType[t] ?? 0) + 1;
    if (p.foodRequired) foodCoupons += p.noOfPersons;
    if (p.partyName) {
      const e = (byParty[p.partyName] ??= { passes: 0, visitors: 0, foodCoupons: 0 });
      e.passes += 1;
      e.visitors += p.noOfPersons;
      if (p.foodRequired) e.foodCoupons += p.noOfPersons;
    }
  }
  return {
    total: passes.length,
    visitors: passes.reduce((s, p) => s + p.noOfPersons, 0),
    foodCoupons,
    byType,
    byParty,
  };
}

/**
 * GET /api/visitor/pass-stats?period=daily&date=YYYY-MM-DD
 *   Pass counts per visitor type + per party (Supplier/Customer lists), and
 *   food-coupon counts, for the selected period. Security sees this too.
 */
export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // Admin / HR overview only — gate logins use the Security Dashboard.
  if (GATE_ROLES.has(request.headers.get('x-role-code') ?? '')) {
    return NextResponse.json({ error: 'Forbidden — the overview is for admin and HR' }, { status: 403 });
  }
  const q = request.nextUrl.searchParams;
  const gateId = parseInt(q.get('gateId') ?? '') || null;
  const gateFilter = gateId ? { gateId } : {};
  const period = (q.get('period') ?? 'daily') as Period;
  const dateParam = q.get('date');
  const anchor = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(`${dateParam}T00:00:00`) : new Date();
  let { from, to, label } = rangeFor(period, anchor);

  // Weekly (or any range) can carry an explicit from→to pair.
  const pFrom = q.get('from');
  const pTo = q.get('to');
  if (pFrom && pTo && /^\d{4}-\d{2}-\d{2}$/.test(pFrom) && /^\d{4}-\d{2}-\d{2}$/.test(pTo)) {
    from = new Date(`${pFrom}T00:00:00`);
    to = new Date(`${pTo}T00:00:00`);
    to.setDate(to.getDate() + 1);
    label = `${pFrom} → ${pTo}`;
  }

  const spanMs = to.getTime() - from.getTime();
  const prevFrom = new Date(from.getTime() - spanMs);

  const [passes, prevCount, checkedIn] = await Promise.all([
    prisma.visitorGatePass.findMany({
      where: {
        companyId: scope.companyId,
        deletedAt: null,
        ...gateFilter,
        visitDate: { gte: from, lt: to },
        status: { notIn: ['REJECTED', 'CANCELLED', 'DRAFT'] },
      },
      select: { visitorTypeValue: true, partyName: true, foodRequired: true, noOfPersons: true },
    }),
    prisma.visitorGatePass.count({
      where: { companyId: scope.companyId, deletedAt: null, ...gateFilter, visitDate: { gte: prevFrom, lt: from }, status: { notIn: ['REJECTED', 'CANCELLED', 'DRAFT'] } },
    }),
    prisma.visitorGatePass.findMany({
      where: { companyId: scope.companyId, deletedAt: null, ...gateFilter, checkInTime: { gte: from, lt: to } },
      select: { checkInTime: true },
    }),
  ]);

  const byHour: Record<string, number> = {};
  for (const c of checkedIn) {
    const h = `${String(c.checkInTime!.getHours()).padStart(2, '0')}:00`;
    byHour[h] = (byHour[h] ?? 0) + 1;
  }

  const s = summarize(passes);
  const delta = prevCount === 0 ? null : Math.round(((s.total - prevCount) / prevCount) * 100);
  return NextResponse.json({ period, date: anchor.toISOString().slice(0, 10), label, ...s, byHour, prevTotal: prevCount, delta });
}

/**
 * POST /api/visitor/pass-stats { period, date }
 *   "Send to Finance" — mails the same counts as a CSV attachment to the
 *   finance emails configured in Visitor → Settings.
 */
export async function POST(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  if (GATE_ROLES.has(request.headers.get('x-role-code') ?? '')) {
    return NextResponse.json({ error: 'Forbidden — only admin and HR can send the breakup to Finance' }, { status: 403 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => ({}));
  const period = (['daily', 'weekly', 'monthly', 'yearly'].includes(body?.period) ? body.period : 'daily') as Period;
  const anchor = typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? new Date(`${body.date}T00:00:00`) : new Date();
  let { from, to, label } = rangeFor(period, anchor);
  if (typeof body?.from === 'string' && typeof body?.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.from) && /^\d{4}-\d{2}-\d{2}$/.test(body.to)) {
    from = new Date(`${body.from}T00:00:00`);
    to = new Date(`${body.to}T00:00:00`);
    to.setDate(to.getDate() + 1);
    label = `${body.from} → ${body.to}`;
  }

  const [config, passes] = await Promise.all([
    prisma.visitorGateConfig.findUnique({ where: { companyId: scope.companyId }, select: { financeEmails: true } }),
    prisma.visitorGatePass.findMany({
      where: {
        companyId: scope.companyId,
        deletedAt: null,
        visitDate: { gte: from, lt: to },
        status: { notIn: ['REJECTED', 'CANCELLED', 'DRAFT'] },
      },
      select: { visitorTypeValue: true, partyName: true, foodRequired: true, noOfPersons: true },
    }),
  ]);

  const emails = (config?.financeEmails ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
  if (emails.length === 0) {
    return NextResponse.json({ error: 'No finance emails configured — set them under Visitor → Settings' }, { status: 400 });
  }

  const s = summarize(passes);
  const lines = [
    'Party,Type,Passes,Visitors,Food Coupons',
    ...Object.entries(s.byParty).map(([party, e]) =>
      `"${party}","",${e.passes},${e.visitors},${e.foodCoupons}`),
    `"TOTAL","",${s.total},${s.visitors},${s.foodCoupons}`,
  ];
  const { sendEmail } = await import('@/lib/email/sendEmail');
  const { renderSystemMail } = await import('@/lib/email/mail-template');
  // The company's wording for this mail (Masters → Mail Templates); null = switched off.
  const mail = await renderSystemMail(scope.companyId, 'VISITOR_FOOD_SUMMARY', {
    Period: label, TotalPasses: String(s.total), Visitors: String(s.visitors), FoodCoupons: String(s.foodCoupons),
  });
  if (!mail) {
    return NextResponse.json({ error: 'The food-coupon summary mail is switched off in Masters → Mail Templates' }, { status: 400 });
  }
  const result = await sendEmail({
    to: emails.join(','),
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    ...(mail.cc ? { cc: mail.cc } : {}),
    ...(mail.bcc ? { bcc: mail.bcc } : {}),
    attachments: [{ filename: `visitor-food-${period}-${anchor.toISOString().slice(0, 10)}.csv`, content: Buffer.from(lines.join('\n'), 'utf8'), contentType: 'text/csv' }, ...mail.attachments],
  });
  if (!result.ok) {
    return NextResponse.json({ error: `Mail failed: ${result.error}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true, sentTo: emails });
}
