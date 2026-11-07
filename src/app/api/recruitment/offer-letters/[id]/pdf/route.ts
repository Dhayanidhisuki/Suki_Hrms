/**
 * POST /api/recruitment/offer-letters/:id/pdf — render (or re-render) the
 * offer letter PDF from the company's OFFER_LETTER document template and
 * file it against the candidate. Returns the download link.
 */

import { NextRequest, NextResponse } from 'next/server';
import { LetterPdfError, renderOfferLetterPdf } from '@/lib/recruitment/letter-pdf';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const rendered = await renderOfferLetterPdf(parseInt(id), _request);
    return NextResponse.json(rendered);
  } catch (err) {
    if (err instanceof LetterPdfError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: safeErrorMessage(err, 'PDF generation failed') }, { status: 500 });
  }
}
