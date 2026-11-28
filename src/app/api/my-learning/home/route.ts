/**
 * GET /api/my-learning/home — the signed-in employee's learning home (Online
 * Learning BRD §6): next step, paths, courses, catalogue, weekly hours,
 * upcoming dates and Performance goals. Logic: src/lib/learning/learningHome.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { learningHome } from '@/lib/learning/learningHome';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const me = await callerEmployeeId(auth.companyId, auth.actor);
    if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    return NextResponse.json(await learningHome(auth.companyId, me));
  } catch (err) {
    console.error('[my-learning/home] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load your learning') }, { status: 500 });
  }
}
