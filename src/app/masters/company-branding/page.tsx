'use client';

/**
 * Masters → Communication → Company Branding.
 *
 * The one place a company keeps what is printed on everything it issues: its
 * logo, name, address and contact lines, the authorised signatory with the
 * signature and seal images, and the footer note.
 *
 *   Excel reports   header (logo, name, address) and the signatory line
 *   Documents       letters, certificates, payslip, F&F statement
 *   Mail            logo and footer, wherever Mail Templates sets none of its own
 *
 * The form is the existing Document Branding panel — the same saved record
 * (DocumentBranding), so nothing is entered twice. Settings that belong to one
 * channel only stay on that channel's page and are linked below.
 */

import Link from 'next/link';
import { PageHeader, SectionCard, StatusBadge } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import DocumentBrandingPanel from '@/components/masters/doc-templates/DocumentBrandingPanel';

const USED_IN = ['Excel reports', 'Letters and certificates', 'Payslip', 'F&F statement', 'Mail'];

const ONLY_THERE: { href: string; title: string; text: string }[] = [
  {
    href: '/masters/mail-templates',
    title: 'Mail Templates',
    text: 'Mail-only settings: colours, the "Regards" name, reply-to address and the wording of each mail.',
  },
  {
    href: '/masters/document-templates',
    title: 'Document Templates',
    text: 'The wording and layout of each letter and form, and uploaded PDF designs.',
  },
];

export default function CompanyBrandingPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Masters · Communication"
        title="Company Branding"
        description="Your logo, company details, authorised signatory, signature and seal — entered once and used on every report, document and mail."
      />

      <SectionCard
        title="Where this is used"
        description="Change it here and each of these picks it up. The Suki mark on Excel reports is added by the system and is not set here."
      >
        <div className="flex flex-wrap gap-2">
          {USED_IN.map((u) => (
            <StatusBadge key={u} tone="accent">{u}</StatusBadge>
          ))}
        </div>
        <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          Excel reports print the signatory name and title under a blank signature line, for a pen signature after printing. The signature and seal
          images are placed on PDF documents only.
        </p>
      </SectionCard>

      <DocumentBrandingPanel />

      <SectionCard title="Settings kept on their own page" description="These apply to one channel only, so they are not repeated here.">
        <div className="grid gap-3 md:grid-cols-2">
          {ONLY_THERE.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="group flex items-start gap-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary-light)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--primary)]">{l.title}</span>
                <span className="mt-1 block text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{l.text}</span>
              </span>
              <Icon name="chevron" size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--primary)' }} />
            </Link>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
