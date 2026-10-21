/**
 * Approvals → Payroll → Petrol Claim Approval. The HR decision queue for
 * multi-day petrol claims raised from ESS > My Benefits. Approved days are
 * paid through the PETROL salary component in that month's payroll run.
 * The same queue is also shown on Workforce > Benefits.
 */

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Fuel, Hourglass } from 'lucide-react';
import { KPICard, KPIGrid, PageHeader } from '@/components/ui';
import PetrolClaimsQueue from '@/components/benefits/PetrolClaimsQueue';

export default function PetrolClaimApprovalPage() {
  const [pending, setPending] = useState<number | null>(null);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals · Payroll"
        title="Petrol Claim Approval"
        description="Petrol expense claims employees raised from My Benefits. Open a claim, tick the days you accept, then approve or reject that selection — approved days are paid in that month's payroll."
        actions={
          <Link href="/workforce/benefits" className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            Open benefits overview →
          </Link>
        }
      />

      <KPIGrid columns={2}>
        <KPICard label="Awaiting decision" value={pending ?? '—'} tone="warning" icon={<Hourglass />} subtitle={pending === 0 ? 'Nothing in the queue' : 'Claims with at least one undecided day'} />
        <KPICard label="Paid via" value="PETROL" tone="info" icon={<Fuel />} subtitle="Approved days feed the PETROL earning" />
      </KPIGrid>

      <PetrolClaimsQueue onChanged={setPending} />
    </div>
  );
}
