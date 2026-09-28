/**
 * Module Management — per-company module access control (superadmin only).
 * The toggle logic lives in CompanyModulePanel (shared with the inline
 * expander on the Companies table); this page just wraps it with the
 * company context and a back link.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useToast } from '@/components/ui';
import { CompanyModulePanel } from '@/components/superadmin/CompanyModulePanel';

interface Company {
  id: number;
  code: string;
  name: string;
}

export default function CompanyModulesPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [company, setCompany] = useState<Company | null>(null);

  useEffect(() => {
    fetch(`/api/superadmin/companies/${id}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not found'))))
      .then(setCompany)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load'));
  }, [id, toast]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href="/superadmin/companies"
          className="text-sm font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
        >
          ← Companies
        </Link>
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
            Module Management
          </h1>
          <p className="text-xs" style={{ color: 'var(--muted-foreground, #64748b)' }}>
            {company ? `${company.name} — per-company module access control` : 'Per-company module access control'}
          </p>
        </div>
      </div>

      <CompanyModulePanel companyId={Number(id)} companyName={company?.name} />
    </div>
  );
}
