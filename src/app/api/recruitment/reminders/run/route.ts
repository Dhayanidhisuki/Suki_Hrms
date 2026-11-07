/**
 * POST /api/recruitment/reminders/run — runs the reminder / offer-expiry pass now
 * (the scheduler does the same every hour). Safe to call repeatedly: each
 * reminder is claimed once. Returns how many of each kind were sent.
 */

import { NextResponse } from 'next/server';
import { runRecruitmentReminders } from '@/lib/recruitment/reminders';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST() {
  try {
    return NextResponse.json(await runRecruitmentReminders());
  } catch (e) {
    return NextResponse.json({ error: safeErrorMessage(e, 'Reminder run failed') }, { status: 500 });
  }
}
