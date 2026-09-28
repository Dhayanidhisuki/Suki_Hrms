/**
 * Administration > Salary Logic — hub for the payroll-calculation masters
 * (all already exist under Masters > Statutory): gross-split rules, rounding,
 * display, validation and run workflow.
 */

'use client';

import Link from 'next/link';
import { PageHeader, SectionCard } from '@/components/ui';

const LINKS = [
  { href: '/masters/gross-split-rules', label: 'Gross Split Rules', desc: 'How gross distributes into components (Basic/HRA/allowances).' },
  { href: '/masters/rounding-config', label: 'Rounding Config', desc: 'Paise rounding for computed components and net pay.' },
  { href: '/masters/payroll-display-config', label: 'Payroll Display Config', desc: 'Which components show on the payslip and in what order.' },
  { href: '/masters/payroll-validation-config', label: 'Payroll Validation Config', desc: 'Run-gate rules (mandatory masters, blockers) checked before payroll.' },
  { href: '/masters/payroll-workflow-config', label: 'Payroll Workflow Config', desc: 'Who approves a run and how many levels it needs.' },
];

export default function SalaryLogicPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Salary Logic"
        description="Payroll calculation behavior is configured in these masters — each opens its own page."
      />

      <SectionCard title="Salary & Payroll Configuration">
        <div className="grid gap-3 sm:grid-cols-2">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-xl border p-4 transition-colors hover:border-[var(--primary)]"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
            >
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{l.label}</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{l.desc}</div>
            </Link>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
