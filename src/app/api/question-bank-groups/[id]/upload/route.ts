/**
 * POST /api/question-bank-groups/[id]/upload — multipart { file, mode? }
 * Uploads a question sheet into one Question Bank group (Online Learning BRD
 * FR-3, FR-4, FR-41). Every row is checked first; when any row has a mistake
 * nothing is saved and the rows are listed back ({ errors: [{ row, message }] }).
 *   mode=APPEND (default) adds the questions; mode=REPLACE retires the group's
 *   current questions first (soft delete — past test attempts still read them).
 * HR / L&D only.
 */

import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { parseQuestionSheet, sheetQuestionToBank } from '@/lib/learning/courseTest';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 2000;

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const groupId = Number((await params).id);
    const group = await prisma.questionBankGroup.findFirst({ where: { id: groupId, companyId: auth.companyId, deletedAt: null }, select: { id: true, name: true } });
    if (!group) return NextResponse.json({ error: 'Question group not found' }, { status: 404 });

    const form = await request.formData();
    const file = form.get('file');
    const mode = String(form.get('mode') ?? 'APPEND').toUpperCase() === 'REPLACE' ? 'REPLACE' : 'APPEND';
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose the question sheet (.xlsx or .csv)' }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The sheet is larger than 5 MB' }, { status: 400 });

    let rows: unknown[][];
    try {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('empty');
      rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, blankrows: false });
    } catch {
      return NextResponse.json({ error: 'Could not read the file — upload the .xlsx template or a .csv' }, { status: 400 });
    }
    if (rows.length - 1 > MAX_ROWS) return NextResponse.json({ error: `At most ${MAX_ROWS} questions per sheet` }, { status: 400 });

    const { questions, errors } = parseQuestionSheet(rows);
    // Also catch a question already in the group (APPEND only — REPLACE clears them).
    if (mode === 'APPEND' && questions.length) {
      const existing = await prisma.questionBank.findMany({ where: { companyId: auth.companyId, groupId, deletedAt: null }, select: { question: true } });
      const have = new Set(existing.map((e) => e.question.trim().toLowerCase()));
      for (const q of questions) if (have.has(q.question.toLowerCase())) errors.push({ row: q.row, message: 'This question is already in the group' });
    }
    if (errors.length) {
      errors.sort((a, b) => a.row - b.row);
      return NextResponse.json({ error: `${errors.length} row${errors.length === 1 ? ' has' : 's have'} mistakes — nothing was saved`, errors }, { status: 422 });
    }

    const result = await prisma.$transaction(async (tx) => {
      let retired = 0;
      if (mode === 'REPLACE') {
        retired = (await tx.questionBank.updateMany({ where: { companyId: auth.companyId, groupId, deletedAt: null }, data: { deletedAt: new Date(), isActive: false } })).count;
      }
      const created = await tx.questionBank.createMany({
        data: questions.map((q) => ({ ...sheetQuestionToBank(q), companyId: auth.companyId, groupId })),
      });
      return { created: created.count, retired };
    });
    await auditLearning(auth.companyId, auth.actor, 'QuestionBankGroup', groupId, 'UPLOAD_QUESTIONS', null, { mode, ...result }, file.name);
    return NextResponse.json({ ...result, mode }, { status: 201 });
  } catch (err) {
    console.error('[question-bank-groups/upload] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Upload failed') }, { status: 500 });
  }
}
