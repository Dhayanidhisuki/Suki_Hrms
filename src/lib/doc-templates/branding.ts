/**
 * Per-company document branding — what every generated document's letterhead,
 * signature block and footer print (Masters → Communication → Document
 * Templates → Branding).
 *
 * Source order for every value:
 *   1. DocumentBranding — what the company admin entered for documents;
 *   2. MailBranding — the same company's mail branding (logo, colour, footer);
 *   3. the Company record (name, address, phone, email, logo);
 *   4. nothing — the line is left out.
 * No company's details are written into the code: a company with no logo
 * anywhere prints its name, never another company's mark.
 */

import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { formatCompanyAddress } from '@/lib/company-profile';

export type ImageBytes = { bytes: Uint8Array; type: 'png' | 'jpg' };
export type Letterhead = { bytes: Uint8Array; type: 'pdf' | 'png' | 'jpg'; topPt: number; bottomPt: number };

export interface DocBrand {
  companyId: number | null;
  /** The company saved Document Branding (accent title, CIN / website footer only then). */
  configured: boolean;
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  cin: string;
  /** "#1D4ED8"-style hex; the letterhead rule and title colour. */
  accentColor: string;
  logo: ImageBytes | null;
  /** "Print the logo" — with letterhead artwork it also prints the company block over the design. */
  showLogo: boolean;
  signatoryName: string;
  signatoryTitle: string;
  signature: ImageBytes | null;
  seal: ImageBytes | null;
  footerNote: string;
  showFooter: boolean;
  /** Replaces the first segment of built-in letter reference prefixes; '' keeps them. */
  refPrefix: string;
  letterhead: Letterhead | null;
}

export const DEFAULT_DOC_ACCENT = '#1F3673';
export const DEFAULT_SIGNATORY_TITLE = 'Authorised Signatory';
export const DEFAULT_FOOTER_NOTE = 'This is a computer-generated document issued by the HR department.';
/** Body clearance used when a letterhead background is uploaded but no bands were set. */
export const DEFAULT_LETTERHEAD_TOP_PT = 140;
export const DEFAULT_LETTERHEAD_BOTTOM_PT = 90;

/** The admin-editable columns — the DocumentBranding row, or a draft of it for the preview. */
export type DocBrandingFields = {
  logoFilePath?: string | null; showLogo?: boolean | null; accentColor?: string | null;
  headerName?: string | null; headerAddress?: string | null; headerPhone?: string | null; headerEmail?: string | null;
  website?: string | null; cin?: string | null; signatoryName?: string | null; signatoryTitle?: string | null;
  signatureFilePath?: string | null; sealFilePath?: string | null; footerNote?: string | null; showFooter?: boolean | null;
  refPrefix?: string | null; letterheadFilePath?: string | null; letterheadTopPt?: number | null; letterheadBottomPt?: number | null;
};

type MailBrandingPart = {
  logoFilePath: string | null; showLogo: boolean; accentColor: string | null; footerName: string | null;
  footerAddress: string | null; footerPhone: string | null; footerEmail: string | null; footerWebsite: string | null; footerCin: string | null;
};

export type CompanyForDoc = {
  name: string; description: string | null; addressLine1: string | null; addressLine2: string | null; city: string | null;
  state: string | null; pincode: string | null; phone: string | null; email: string | null; logoFilePath: string | null;
};

const COMPANY_SELECT = {
  name: true, description: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true,
  phone: true, email: true, logoFilePath: true,
} as const;

const MAIL_SELECT = {
  logoFilePath: true, showLogo: true, accentColor: true, footerName: true, footerAddress: true, footerPhone: true,
  footerEmail: true, footerWebsite: true, footerCin: true,
} as const;

const clean = (v: string | null | undefined) => (v ?? '').trim();
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** PNG / JPEG by magic bytes — the only image formats a PDF can carry. */
export function imageKind(b: Uint8Array): 'png' | 'jpg' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

export function isPdf(b: Uint8Array): boolean {
  return b.length > 5 && String.fromCharCode(b[0], b[1], b[2], b[3], b[4]) === '%PDF-';
}

async function readImage(filePath: string | null | undefined): Promise<ImageBytes | null> {
  if (!filePath) return null;
  try {
    const bytes = new Uint8Array(await readStoredFile(filePath));
    const type = imageKind(bytes);
    return type ? { bytes, type } : null;
  } catch {
    // A missing or unreadable file must never stop a document being issued.
    return null;
  }
}

async function readLetterhead(b: DocBrandingFields | null): Promise<Letterhead | null> {
  if (!b?.letterheadFilePath) return null;
  try {
    const bytes = new Uint8Array(await readStoredFile(b.letterheadFilePath));
    const type = isPdf(bytes) ? 'pdf' : imageKind(bytes);
    if (!type) return null;
    return {
      bytes,
      type,
      topPt: b.letterheadTopPt ?? DEFAULT_LETTERHEAD_TOP_PT,
      bottomPt: b.letterheadBottomPt ?? DEFAULT_LETTERHEAD_BOTTOM_PT,
    };
  } catch {
    return null;
  }
}

/** What the mail branding and the Company record fill in for each empty field — shown as hints on the form. */
export function docBrandFallbacks(company: CompanyForDoc | null, mail: MailBrandingPart | null) {
  return {
    headerName: clean(mail?.footerName) || clean(company?.name),
    headerAddress: clean(mail?.footerAddress) || (company ? formatCompanyAddress({ ...company, description: null }) : ''),
    headerPhone: clean(mail?.footerPhone) || clean(company?.phone),
    headerEmail: clean(mail?.footerEmail) || clean(company?.email),
    website: clean(mail?.footerWebsite),
    cin: clean(mail?.footerCin),
    accentColor: mail?.accentColor && HEX.test(mail.accentColor) ? mail.accentColor : DEFAULT_DOC_ACCENT,
    signatoryTitle: DEFAULT_SIGNATORY_TITLE,
    footerNote: DEFAULT_FOOTER_NOTE,
  };
}

/** Branding fields + mail branding + company record → what the documents print. */
export async function composeDocBrand(
  companyId: number | null,
  company: CompanyForDoc | null,
  mail: MailBrandingPart | null,
  b: DocBrandingFields | null,
): Promise<DocBrand> {
  const fb = docBrandFallbacks(company, mail);
  const showLogo = b?.showLogo ?? true;
  let logo: ImageBytes | null = null;
  if (showLogo) {
    logo = (await readImage(b?.logoFilePath))
      ?? (mail?.showLogo !== false ? await readImage(mail?.logoFilePath) : null)
      ?? (await readImage(company?.logoFilePath));
  }
  const accent = clean(b?.accentColor);
  return {
    companyId,
    configured: Boolean(b),
    name: clean(b?.headerName) || fb.headerName,
    address: clean(b?.headerAddress) || fb.headerAddress,
    phone: clean(b?.headerPhone) || fb.headerPhone,
    email: clean(b?.headerEmail) || fb.headerEmail,
    website: clean(b?.website) || fb.website,
    cin: clean(b?.cin) || fb.cin,
    accentColor: HEX.test(accent) ? accent : fb.accentColor,
    logo,
    showLogo,
    signatoryName: clean(b?.signatoryName),
    signatoryTitle: clean(b?.signatoryTitle) || DEFAULT_SIGNATORY_TITLE,
    signature: await readImage(b?.signatureFilePath),
    seal: await readImage(b?.sealFilePath),
    footerNote: clean(b?.footerNote) || DEFAULT_FOOTER_NOTE,
    showFooter: b?.showFooter ?? true,
    refPrefix: clean(b?.refPrefix),
    letterhead: await readLetterhead(b),
  };
}

export function loadCompanyForDoc(companyId: number): Promise<CompanyForDoc | null> {
  return prisma.company.findUnique({ where: { id: companyId }, select: COMPANY_SELECT });
}

export function loadMailBrandingPart(companyId: number): Promise<MailBrandingPart | null> {
  return prisma.mailBranding.findUnique({ where: { companyId }, select: MAIL_SELECT });
}

const TTL_MS = 60_000;
const cache = new Map<number, { brand: DocBrand; at: number }>();

export function clearDocBrandCache(companyId?: number): void {
  if (companyId == null) cache.clear();
  else cache.delete(companyId);
}

/**
 * The branding for a company's documents. Cached for a minute (a payslip run
 * renders hundreds of PDFs); saving the branding clears it.
 */
export async function getDocBrand(companyId: number): Promise<DocBrand> {
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.brand;
  const [company, mail, row] = await Promise.all([
    loadCompanyForDoc(companyId),
    loadMailBrandingPart(companyId),
    prisma.documentBranding.findUnique({ where: { companyId } }).catch(() => null),
  ]);
  const brand = await composeDocBrand(companyId, company, mail, row);
  cache.set(companyId, { brand, at: Date.now() });
  return brand;
}

/**
 * The company's logo for showing on screen (e.g. the acknowledgement envelope):
 * the same files a document's logo comes from — document branding, then mail
 * branding, then the Company record — but regardless of the "Print the logo"
 * switch, which only decides whether PDFs print it over a letterhead design.
 */
export async function companyLogoImage(companyId: number): Promise<ImageBytes | null> {
  const [company, mail, row] = await Promise.all([
    loadCompanyForDoc(companyId),
    loadMailBrandingPart(companyId),
    prisma.documentBranding.findUnique({ where: { companyId }, select: { logoFilePath: true } }).catch(() => null),
  ]);
  return (await readImage(row?.logoFilePath))
    ?? (mail?.showLogo !== false ? await readImage(mail?.logoFilePath) : null)
    ?? (await readImage(company?.logoFilePath));
}

/**
 * A built-in reference prefix with the company's own first segment:
 * ("KAPLHR/Appt", "SUKI/HR") → "SUKI/HR/Appt". An empty company prefix keeps
 * the built-in one, so companies that never set it see no change.
 */
export function applyRefPrefix(builtIn: string, companyPrefix: string | null | undefined): string {
  const p = clean(companyPrefix).replace(/\/+$/, '');
  if (!p) return builtIn;
  const slash = builtIn.indexOf('/');
  const rest = slash >= 0 ? builtIn.slice(slash + 1) : builtIn;
  return rest ? `${p}/${rest}` : p;
}

/** The company's CIN and website for {{placeholders}} — Document Branding, else Mail Branding. Text only (no images read). */
export async function brandTextValues(companyId: number): Promise<{ 'company.cin': string; 'company.website': string }> {
  // Never lets a letter fail: a database without the branding tables gives empty values.
  const [doc, mail] = await Promise.all([
    Promise.resolve().then(() => prisma.documentBranding.findUnique({ where: { companyId }, select: { cin: true, website: true } })).catch(() => null),
    Promise.resolve().then(() => prisma.mailBranding.findUnique({ where: { companyId }, select: { footerCin: true, footerWebsite: true } })).catch(() => null),
  ]);
  return {
    'company.cin': clean(doc?.cin) || clean(mail?.footerCin),
    'company.website': clean(doc?.website) || clean(mail?.footerWebsite),
  };
}
