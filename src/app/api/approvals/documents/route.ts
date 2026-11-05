/**
 * GET /api/approvals/documents — Approvals › Document Verification queue.
 *   tab=pending|verified|rejected|reupload · q (employee name / code) ·
 *   documentTypeId · page · limit
 *   view=employees → one row per employee with their documents in the tab, paged by employee
 *   employeeId=…   → that employee's documents in every state (the review popup); other params ignored
 *
 * Only documents employees uploaded for themselves. Gated on
 * platform.document.verify — the HR / Admin grant the Documents module's
 * Verify button uses. See src/lib/platform/document/verificationQueue.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { documentErrorResponse, openDocumentRequest } from '@/lib/platform/document/http';
import {
  employeeVerificationDocuments,
  listVerificationQueue,
  listVerificationQueueByEmployee,
  QUEUE_TABS,
} from '@/lib/platform/document/verificationQueue';

const querySchema = z.object({
  tab: z.enum(QUEUE_TABS).default('pending'),
  q: z.string().max(100).optional(),
  documentTypeId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  view: z.enum(['documents', 'employees']).default('documents'),
  employeeId: z.coerce.number().int().positive().optional(),
});

export async function GET(request: NextRequest) {
  const opened = await openDocumentRequest(request, 'platform.document.verify');
  if ('error' in opened) return opened.error;

  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    tab: sp.get('tab') || undefined,
    q: sp.get('q') || undefined,
    documentTypeId: sp.get('documentTypeId') || undefined,
    page: sp.get('page') || undefined,
    limit: sp.get('limit') || undefined,
    view: sp.get('view') || undefined,
    employeeId: sp.get('employeeId') || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const { companyId } = opened.ctx;
    if (parsed.data.employeeId) return NextResponse.json(await employeeVerificationDocuments(companyId, parsed.data.employeeId));
    if (parsed.data.view === 'employees') return NextResponse.json(await listVerificationQueueByEmployee(companyId, parsed.data));
    return NextResponse.json(await listVerificationQueue(companyId, parsed.data));
  } catch (err) {
    return documentErrorResponse(err);
  }
}
