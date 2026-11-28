import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { questionBankGroupSchema } from '@/lib/validations/learning';
import { learningAuth, auditLearning } from '@/lib/learning/shared';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId } = auth;

  const groups = await prisma.questionBankGroup.findMany({
    where: { companyId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { questions: { where: { deletedAt: null } } } } },
  });
  // Online course lessons that take their test from each group ("Used in" on the Question Bank page).
  const uses = groups.length
    ? await prisma.courseModule.findMany({
        where: { testGroupId: { in: groups.map((g) => g.id) }, course: { companyId, deletedAt: null } },
        orderBy: [{ courseId: 'asc' }, { sortOrder: 'asc' }],
        select: { testGroupId: true, title: true, contentType: true, course: { select: { id: true, title: true } } },
      })
    : [];
  const data = groups.map((g) => ({
    ...g,
    usedIn: uses.filter((u) => u.testGroupId === g.id).map((u) => ({ courseId: u.course.id, course: u.course.title, lesson: u.title, isFinal: u.contentType === 'FINAL_TEST' })),
  }));

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;

  const body = await request.json();
  const parsed = questionBankGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.questionBankGroup.create({
    data: { ...parsed.data, companyId },
  });

  await auditLearning(companyId, actor, 'QuestionBankGroup', record.id, 'CREATE', null, record);
  return NextResponse.json(record, { status: 201 });
}
