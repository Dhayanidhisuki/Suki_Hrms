/**
 * Server side of the report Excel branding (src/lib/reportBranding.ts): the
 * company's brand as the Excel header needs it, read through the same
 * resolver the documents use, plus the Suki mark from /public.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDocBrand, type ImageBytes } from '@/lib/doc-templates/branding';
import { imageSize, type BrandImage, type ReportBrand } from '@/lib/reportBranding';

function toBrandImage(bytes: Uint8Array | null | undefined): BrandImage | null {
  if (!bytes) return null;
  const size = imageSize(bytes);
  if (!size || !size.width || !size.height) return null;
  return { base64: Buffer.from(bytes).toString('base64'), ...size };
}

let sukiLogo: Promise<BrandImage | null> | null = null;

/** The Suki mark every report file carries. Null if the asset can't be read (the browser then loads it itself). */
export function loadSukiLogo(): Promise<BrandImage | null> {
  sukiLogo ??= readFile(path.join(process.cwd(), 'public', 'suki-logo-email.png'))
    .then((b) => toBrandImage(new Uint8Array(b)))
    .catch(() => null);
  return sukiLogo;
}

export async function loadReportBrand(companyId: number, generatedBy = ''): Promise<ReportBrand> {
  const [doc, suki] = await Promise.all([getDocBrand(companyId), loadSukiLogo()]);
  const logo: ImageBytes | null = doc.logo;
  return {
    name: doc.name,
    address: doc.address,
    accentColor: doc.accentColor,
    logo: toBrandImage(logo?.bytes),
    sukiLogo: suki,
    signatoryName: doc.signatoryName,
    signatoryTitle: doc.signatoryTitle,
    generatedBy,
  };
}
