'use client';

/**
 * Employee → Salary Details: the salary negotiated while this person was an
 * applicant (read-only). Hidden for employees who did not come through
 * recruitment negotiation.
 */

import { useEffect, useState } from 'react';
import { SectionCard } from '@/components/ui';
import { NegotiationHistory } from '@/components/recruitment/CandidateSalaryPanel';

export default function PreJoiningNegotiation({ employeeId }: { employeeId: string | number }) {
  const url = `/api/employees/${employeeId}/salary-negotiation-log`;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: unknown[] }) => alive && setCount(j.data?.length ?? 0))
      .catch(() => alive && setCount(0));
    return () => {
      alive = false;
    };
  }, [url]);
  if (!count) return null;
  return (
    <SectionCard title="Pre-joining negotiation history" description="Salary changes made while this employee was an applicant — read-only, kept for future discussions.">
      <NegotiationHistory url={url} />
    </SectionCard>
  );
}
