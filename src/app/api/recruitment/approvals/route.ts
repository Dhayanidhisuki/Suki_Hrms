/**
 * Approvals waiting on the signed-in user — GET /api/recruitment/approvals?type=Requisition|InterviewOverride|Selection
 *
 * Lists only steps that are the ACTIVE step of their chain (the lowest level
 * still Pending) and that this user is allowed to decide, so the queue never
 * shows something the user would be refused. See lib/recruitment/pending-approvals.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/recruitment/interview-rules';
import { listPendingApprovals } from '@/lib/recruitment/pending-approvals';

export async function GET(request: NextRequest) {
  const type = new URL(request.url).searchParams.get('type');
  const actor = await getActor(request);
  return NextResponse.json({ data: await listPendingApprovals(actor, type) });
}
