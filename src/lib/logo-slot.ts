/**
 * The logo box of a company's active document templates (Admin > Document
 * Templates) — what an uploaded company logo has to fit. Server-only.
 */

import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { scanTemplate } from '@/lib/document-placeholders';
import { LOGO_SOURCE, parseTemplateFields } from '@/lib/document-placeholder-sources';
import type { LogoSlot } from '@/lib/logo-spec';

/** First active template with a logo field decides the box; null when none has one. */
export async function companyLogoSlot(companyId: number): Promise<LogoSlot | null> {
  const rows = await prisma.documentTemplateFile.findMany({
    where: { companyId, isActive: true, fieldsJson: { not: null } },
    select: { filePath: true, fieldsJson: true },
    orderBy: { docType: 'asc' },
  });
  for (const row of rows) {
    const logo = parseTemplateFields(row.fieldsJson)?.fields.find((f) => f.source === LOGO_SOURCE && f.imageId);
    if (!logo) continue;
    try {
      const scan = await scanTemplate(new Uint8Array(await readStoredFile(row.filePath)));
      const box = scan.images.find((i) => i.id === logo.imageId);
      if (box) return { width: box.w, height: box.h };
    } catch {
      // unreadable upload — try the next template
    }
  }
  return null;
}
