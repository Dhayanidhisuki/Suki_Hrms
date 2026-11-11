/**
 * Recruitment emails use the shared, per-company layout. Kept as a re-export so
 * existing imports keep working; the layout itself lives in src/lib/email/layout.ts
 * and the company's logo, colours and footer come from Masters → Mail Templates.
 */

export { LOGO_CID, cleanEmailText, renderEmailHtml, type BrandView } from '@/lib/email/layout';
