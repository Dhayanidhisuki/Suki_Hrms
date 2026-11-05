/**
 * The signed-in login's role in Recruitment, so screens can show the right
 * actions. Every action is still checked again on the server.
 *
 * GET /api/recruitment/my-access → { role, roleLabel, can, employeeId }
 */

import { NextRequest, NextResponse } from 'next/server';
import { recruitmentRole } from '@/lib/recruitment/access';
import { CAN, ROLE_LABEL } from '@/lib/recruitment/access-rules';
import { getActor } from '@/lib/recruitment/interview-rules';

export async function GET(request: NextRequest) {
  const [role, actor] = await Promise.all([recruitmentRole(request), getActor(request)]);
  return NextResponse.json({ role, roleLabel: ROLE_LABEL[role], can: CAN[role], employeeId: actor.employeeId });
}
