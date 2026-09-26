/**
 * Employee Self Service — My Benefits. Self-service: always the logged-in
 * user's own benefit enrolments, resolved server-side. Read-only — HR owns
 * enrolment, and the company-wide view lives on /workforce/benefits.
 */

'use client';

import { useState, useEffect } from 'react';
import { KPICard, KPIGrid, PageHeader, Spinner, useToast } from '@/components/ui';

interface MyBenefit {
  id: number;
  code: string;
  name: string;
  amount: number;
  employeeType: string | null;
  salaryComponent: string | null;
  enrolledOn: string;
}

const money = (v: number) =>
  v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function EssBenefitsPage() {
  const [benefits, setBenefits] = useState<MyBenefit[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  useEffect(() => {
    const fetchBenefits = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/workforce/my-benefits');
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to load benefits');
        }
        const json: { data: MyBenefit[] } = await res.json();
        setBenefits(json.data ?? []);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load benefits');
      } finally {
        setLoading(false);
      }
    };
    fetchBenefits();
  }, [toast]);

  const total = benefits.reduce((sum, b) => sum + b.amount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Benefits"
        description="The benefit components you are currently enrolled in. Enrolment is managed by HR."
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : benefits.length === 0 ? (
        <div
          className="rounded-lg border p-6 text-center text-sm"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
        >
          You are not enrolled in any benefits yet. Contact HR if you think this is wrong.
        </div>
      ) : (
        <>
          <KPIGrid columns={2}>
            <KPICard label="Enrolled Benefits" value={benefits.length} tone="accent" />
            <KPICard label="Total Value" value={money(total)} tone="success" />
          </KPIGrid>

          <div className="grid gap-4">
            {benefits.map((b) => (
              <div
                key={b.id}
                className="rounded-lg border p-5"
                style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>{b.name}</h3>
                    <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>{b.code}</p>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-semibold" style={{ color: 'var(--primary)' }}>{money(b.amount)}</div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Applies To</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {b.employeeType ?? 'All employees'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Paid Via</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {b.salaryComponent ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Enrolled On</div>
                    <div className="mt-1 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {new Date(b.enrolledOn).toLocaleDateString('en-IN', { timeZone: 'UTC' })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
