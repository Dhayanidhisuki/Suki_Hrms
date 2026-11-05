/**
 * POST /api/recruitment/candidates/:candidateId/documents/request
 * Emails the candidate the list of mandatory documents still outstanding
 * (not uploaded, or uploaded but rejected / awaiting re-upload) using the
 * "Document Request" template. Returns what was asked for and the email result.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DOC_STATUS, applicableDocTypes, stageOfDoc } from '@/lib/recruitment/document-rules';
import { getActor } from '@/lib/recruitment/interview-rules';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const cid = parseInt(candidateId);
  const candidate = await prisma.candidate.findFirst({ where: { id: cid, deletedAt: null }, select: { id: true, departmentId: true, designationId: true, experienceType: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // ?stage= asks only for what is due at that stage.
  const stage = new URL(request.url).searchParams.get('stage');
  const types = (await applicableDocTypes(candidate)).filter((t) => !stage || stageOfDoc(t) === stage);
  const docs = await prisma.candidateDocument.findMany({ where: { candidateId: cid }, select: { documentTypeId: true, status: true, verifierRemarks: true } });

  const wanted: string[] = [];
  for (const t of types.filter((x) => x.mandatory)) {
    const mine = docs.filter((d) => d.documentTypeId === t.id);
    if (mine.some((d) => d.status === DOC_STATUS.VERIFIED || d.status === DOC_STATUS.UPLOADED || d.status === DOC_STATUS.UNDER_VERIFICATION)) continue;
    const why = mine.find((d) => d.verifierRemarks)?.verifierRemarks;
    wanted.push(`• ${t.documentName}${why ? ` — ${why}` : ''}`);
  }
  if (wanted.length === 0) {
    return NextResponse.json({ error: 'No mandatory documents are outstanding for this candidate.' }, { status: 409 });
  }

  const actor = await getActor(request);
  const result = await sendRecruitmentEmail({
    candidateId: cid,
    event: EVT.DOCUMENT_REQUEST,
    vars: { DocumentList: wanted.join('\n') },
    triggeredBy: 'Manual',
    createdById: actor.userId,
  });
  await prisma.candidateActivityLog.create({
    data: { candidateId: cid, action: 'Documents requested from candidate', remarks: `${wanted.length} document(s) — email ${result.status}`, performedById: actor.userId },
  });
  return NextResponse.json({ requested: wanted, email: result }, { status: result.status === 'Failed' ? 502 : 200 });
}
