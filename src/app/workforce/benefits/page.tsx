'use client';

import { useState, useEffect, useCallback } from 'react';
import { Users, Layers, ListChecks } from 'lucide-react';
import { KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, EmptyState, OverlayModal, useToast } from '@/components/ui';

interface BenefitEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
}

interface BenefitSummary {
  id: number;
  code: string;
  name: string;
  employeeType: string;
  amount: number;
  employeeCount: number;
  employees: BenefitEmployee[];
}

interface OverviewResponse {
  totalEmployees: number;
  totalBenefits: number;
  totalAssignments: number;
  benefits: BenefitSummary[];
}

export default function BenefitsOverviewPage() {
  const toast = useToast();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedBenefit, setSelectedBenefit] = useState<BenefitSummary | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/benefits/overview');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: OverviewResponse = await res.json();
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredBenefits = (data?.benefits ?? []).filter((b) => {
    if (!search) return true;
    const term = search.toLowerCase();
    return b.name.toLowerCase().includes(term) || b.code.toLowerCase().includes(term) || b.employeeType.toLowerCase().includes(term);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Benefits"
        title="Benefits Overview"
        description="Counts of employees enrolled per benefit component. Click a benefit card to view enrolled employees."
      />

      {data && (
        <KPIGrid columns={3}>
          <KPICard label="Total Employees" value={data.totalEmployees} tone="info" icon={<Users />} />
          <KPICard label="Benefit Components" value={data.totalBenefits} tone="success" icon={<Layers />} />
          <KPICard label="Total Assignments" value={data.totalAssignments} tone="warning" icon={<ListChecks />} />
        </KPIGrid>
      )}

      <SectionCard
        title="Benefit Components"
        count={loading ? undefined : filteredBenefits.length}
        actions={
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search benefit name, code, or employee type…"
            className="w-full max-w-md rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
        }
      >
        {loading ? (
          <div className="py-8 text-center" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
        ) : filteredBenefits.length === 0 ? (
          <EmptyState title="No benefit components found" description={search ? 'Try a different search term.' : undefined} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredBenefits.map((b) => (
              <button
                key={b.id}
                onClick={() => setSelectedBenefit(b)}
                className="text-left rounded-lg border p-4 transition hover:opacity-80"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: selectedBenefit?.id === b.id ? 'var(--primary)' : 'var(--border-main)' }}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{b.name}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{b.code} · {b.employeeType}</div>
                  </div>
                  <StatusBadge tone="accent">
                    {b.employeeCount} {b.employeeCount === 1 ? 'employee' : 'employees'}
                  </StatusBadge>
                </div>
                <div className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  ₹{b.amount.toFixed(2)}/mo per eligible employee
                </div>
              </button>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Employee detail dialog */}
      {selectedBenefit && (
        <OverlayModal
          open
          onClose={() => setSelectedBenefit(null)}
          title={`${selectedBenefit.name} — Enrolled Employees`}
          subtitle={`${selectedBenefit.code} · ${selectedBenefit.employeeType} · ₹${selectedBenefit.amount.toFixed(2)}/mo`}
          size="lg"
        >
          <div className="pb-4">
            {selectedBenefit.employees.length === 0 ? (
              <EmptyState compact title="No employees enrolled" description="No one is currently enrolled in this benefit." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Employee Code</th>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Ref Code</th>
                    <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedBenefit.employees.map((e, i) => (
                    <tr key={e.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{e.oldEmployeeCode ?? e.employeeCode}</td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-secondary)' }}>{e.employeeCode}</td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </OverlayModal>
      )}
    </div>
  );
}
