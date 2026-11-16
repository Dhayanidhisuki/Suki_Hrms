/**
 * GET /api/masters/document-templates/APPOINTMENT_LETTER/legacy — the old
 * Appointment Templates master converted into editable wording (the general
 * template as the default, the others as designation / department / type
 * variants). → { count, content } or { count: 0 }. Nothing is saved: the
 * editor opens it as a draft.
 *
 * Permission: masters.definition.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { legacyAppointmentContent } from '@/lib/doc-templates/legacy-masters';
import { scopedDocType } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ docType: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const s = await scopedDocType(request, params);
  if ('error' in s) return s.error;
  if (s.docType !== 'APPOINTMENT_LETTER') return NextResponse.json({ count: 0 });
  const res = await legacyAppointmentContent();
  return NextResponse.json(res ?? { count: 0 });
}
