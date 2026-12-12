/**
 * GET /api/learning-card?employeeId=N|self[&from&to][&format=pdf]
 * One employee's learning for the Learning card (Learning → Reports):
 * courses, classroom training, certificates, skill levels, test scores, open
 * needs and the learning KPI. `format=pdf` returns it as a letterhead PDF.
 * Who may see whom: learningSubject (HR-side, self, managers, reviewer).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth } from '@/lib/learning/shared';
import { learningSubject, learningSummaries, summaryPeriod } from '@/lib/learning/learningSummary';
import { generateLearningCardPdf } from '@/lib/learning/learningCardPdf';
import { empId } from '@/lib/employeeId';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const { companyId } = auth;
    const sp = request.nextUrl.searchParams;
    const subject = await learningSubject(request, companyId, auth.actor, sp.get('employeeId'));
    if ('error' in subject) return NextResponse.json({ error: subject.error }, { status: subject.status });
    const { from, to } = summaryPeriod(request);
    const [summary] = await learningSummaries(companyId, [subject.employee.id], from, to, { detail: true });
    const e = subject.employee;

    if (sp.get('format') === 'pdf') {
      const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
      const id = empId(e);
      const pdf = await generateLearningCardPdf({
        companyId,
        companyName: company?.name ?? '',
        employee: { name: [e.firstName, e.lastName].filter(Boolean).join(' '), empId: id, department: e.department, designation: e.designation },
        from, to, summary,
      });
      return new NextResponse(Buffer.from(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="Learning-Card-${id.replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
    return NextResponse.json({ employee: e, period: { from, to }, ...summary });
  } catch (err) {
    console.error('[learning-card] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the learning card') }, { status: 500 });
  }
}
