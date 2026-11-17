/**
 * Per-company mail branding — resolves what src/lib/email/layout.ts draws.
 *
 * Source order for every value:
 *   1. MailBranding (Masters → Mail Templates), what the company admin entered;
 *   2. Company Branding (Masters → Company Branding, the DocumentBranding
 *      row): logo, name, address, phone and email entered once for everything;
 *   3. the Company record (name, address, phone, email, logo);
 *   4. nothing — the line is left out of the mail.
 * No company's details are written into the code.
 */

import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { formatCompanyAddress } from '@/lib/company-profile';
import {
  DEFAULT_ACCENT, DEFAULT_HEADING, LOGO_CID, brandShell, cleanEmailText, footerText, safeColor, textBodyHtml,
  type BrandView,
} from './layout';

export interface MailBrand extends BrandView {
  companyId: number | null;
  logo: { content: Buffer; contentType: string } | null;
  /** Name under "Regards," — "HR Team" unless the company set another. */
  signatureName: string;
  replyTo: string | null;
}

export type InlineAttachment = { filename: string; content: Buffer; contentType: string; cid: string };

const TTL_MS = 60_000;
const cache = new Map<number, { brand: MailBrand; at: number }>();

export function clearMailBrandCache(companyId?: number): void {
  if (companyId == null) cache.clear();
  else cache.delete(companyId);
}

/** PNG / JPEG by magic bytes — the only formats mail clients show reliably. */
export function imageTypeOf(b: Buffer): 'image/png' | 'image/jpeg' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function readLogo(filePath: string | null | undefined): Promise<MailBrand['logo']> {
  if (!filePath) return null;
  try {
    const content = await readStoredFile(filePath);
    const contentType = imageTypeOf(content);
    return contentType ? { content, contentType } : null;
  } catch {
    return null;
  }
}

const clean = (v: string | null | undefined) => (v ?? '').trim();

/**
 * The branding for a company's mail. With no company (a mail not tied to one),
 * the first active company is used — still data, never a constant.
 */
export async function getMailBrand(companyId?: number | null): Promise<MailBrand> {
  let id = companyId ?? null;
  if (id == null) {
    const first = await prisma.company.findFirst({ where: { isActive: true, deletedAt: null }, orderBy: { id: 'asc' }, select: { id: true } });
    id = first?.id ?? null;
  }
  if (id != null) {
    const hit = cache.get(id);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.brand;
  }

  const [company, b] = id == null
    ? [null, null]
    : await Promise.all([loadCompanyForMail(id), prisma.mailBranding.findUnique({ where: { companyId: id } })]);

  const brand = await composeMailBrand(id, company, b);
  if (id != null) cache.set(id, { brand, at: Date.now() });
  return brand;
}

export const COMPANY_MAIL_SELECT = {
  name: true, description: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true, phone: true, email: true, logoFilePath: true,
} as const;

export type CompanyForMail = {
  name: string; description: string | null; addressLine1: string | null; addressLine2: string | null; city: string | null;
  state: string | null; pincode: string | null; phone: string | null; email: string | null; logoFilePath: string | null;
};

/**
 * The company as mail sees it: the Company record, with whatever Company
 * Branding sets laid over it. A company that filled in Company Branding
 * therefore gets the same logo and details on its mail without entering them
 * again on Mail Templates; one that never did sees no change.
 */
export async function loadCompanyForMail(id: number): Promise<CompanyForMail | null> {
  const [company, doc] = await Promise.all([
    prisma.company.findUnique({ where: { id }, select: COMPANY_MAIL_SELECT }),
    prisma.documentBranding
      .findUnique({
        where: { companyId: id },
        select: { logoFilePath: true, showLogo: true, headerName: true, headerAddress: true, headerPhone: true, headerEmail: true },
      })
      .catch(() => null), // table not on this database yet: the Company record alone
  ]);
  if (!company || !doc) return company;
  const trimmed = (v: string | null | undefined) => (v ?? '').trim();
  const address = trimmed(doc.headerAddress);
  return {
    ...company,
    name: trimmed(doc.headerName) || company.name,
    // One free-text address replaces the structured lines as a whole.
    ...(address ? { addressLine1: address, addressLine2: null, city: null, state: null, pincode: null } : {}),
    phone: trimmed(doc.headerPhone) || company.phone,
    email: trimmed(doc.headerEmail) || company.email,
    logoFilePath: (doc.showLogo !== false && doc.logoFilePath) || company.logoFilePath,
  };
}

/** The values a company admin can set — the MailBranding row, or a draft of it. */
export type BrandingFields = {
  logoFilePath?: string | null; showLogo?: boolean | null; accentColor?: string | null; headingColor?: string | null;
  signatureName?: string | null; replyTo?: string | null; footerName?: string | null; footerAddress?: string | null;
  footerPhone?: string | null; footerEmail?: string | null; footerWebsite?: string | null; footerCin?: string | null;
  footerNote?: string | null; showFooter?: boolean | null;
};

/** What the company record supplies when a branding field is left empty. */
export function companyFallbacks(company: CompanyForMail | null) {
  return {
    footerName: clean(company?.name),
    footerAddress: company ? formatCompanyAddress({ ...company, description: null }) : '',
    footerPhone: clean(company?.phone),
    footerEmail: clean(company?.email),
    replyTo: clean(company?.email),
  };
}

/** Branding fields + company record → what the layout draws. */
export async function composeMailBrand(id: number | null, company: CompanyForMail | null, b: BrandingFields | null): Promise<MailBrand> {
  const companyName = clean(company?.name);
  const fb = companyFallbacks(company);
  const showLogo = b?.showLogo ?? true;
  const logo = showLogo ? (await readLogo(b?.logoFilePath)) ?? (await readLogo(company?.logoFilePath)) : null;
  const showFooter = b?.showFooter ?? true;

  return {
    companyId: id,
    companyName,
    hasLogo: Boolean(logo),
    logo,
    accentColor: safeColor(b?.accentColor, DEFAULT_ACCENT),
    headingColor: safeColor(b?.headingColor, DEFAULT_HEADING),
    signatureName: clean(b?.signatureName) || 'HR Team',
    replyTo: clean(b?.replyTo) || fb.replyTo || null,
    footer: showFooter
      ? {
          name: clean(b?.footerName) || fb.footerName,
          address: clean(b?.footerAddress) || fb.footerAddress,
          phone: clean(b?.footerPhone) || fb.footerPhone,
          email: clean(b?.footerEmail) || fb.footerEmail,
          website: clean(b?.footerWebsite),
          cin: clean(b?.footerCin),
          note: clean(b?.footerNote),
        }
      : null,
  };
}

/** The logo as an inline attachment the layout's cid: reference points at. */
export function brandAttachments(brand: MailBrand): InlineAttachment[] {
  if (!brand.logo) return [];
  return [{ filename: brand.logo.contentType === 'image/jpeg' ? 'logo.jpg' : 'logo.png', content: brand.logo.content, contentType: brand.logo.contentType, cid: LOGO_CID }];
}

/** For the preview screen: the logo inline as a data: URL instead of a cid. */
export function previewBrand(brand: MailBrand): BrandView {
  return brand.logo
    ? { ...brand, logoSrc: `data:${brand.logo.contentType};base64,${brand.logo.content.toString('base64')}` }
    : brand;
}

export interface BrandedMail {
  html: string;
  text: string;
  attachments: InlineAttachment[];
  replyTo?: string;
}

/**
 * A finished, branded mail for a company.
 *   - `body`: plain text, laid out by the layout rules (tables, signature);
 *   - `html`: ready-made inner HTML, with `text` as its plain-text part.
 */
export async function brandedMail(
  companyId: number | null | undefined,
  input: { heading: string; body: string } | { heading: string; html: string; text: string },
): Promise<BrandedMail> {
  const brand = await getMailBrand(companyId);
  const isText = 'body' in input;
  const inner = isText ? textBodyHtml(input.body, brand) : input.html;
  const text = [isText ? cleanEmailText(input.body) : input.text.trim(), footerText(brand)].filter(Boolean).join('\n\n--\n');
  return {
    html: brandShell(brand, input.heading, inner),
    text,
    attachments: brandAttachments(brand),
    ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
  };
}
