/**
 * Page-level candidate choice, the same way Candidate 360° works: with no ?candidateId=
 * in the URL it lists every candidate; clicking one opens this page for them, with an
 * "All Candidates" button back. The URL decides who is open, so hand-off links and the
 * browser's back button keep working.
 */

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui';
import CandidatePicker from './CandidatePicker';

interface CandidateName { id: number; applicationNo: string; firstName: string; lastName: string; mobile?: string | null }

export default function CandidateGate({
  actionLabel,
  children,
}: {
  /** The words at the end of each row, such as "Open Documents". */
  actionLabel: string;
  children: (candidateId: string, backToList: () => void) => ReactNode;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const candidateId = searchParams.get('candidateId') ?? '';
  const [who, setWho] = useState<CandidateName | null>(null);

  const go = (id: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('candidateId', id);
    else params.delete('candidateId');
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const backToList = () => go('');

  useEffect(() => {
    if (!candidateId) return;
    let alive = true;
    fetch(`/api/recruitment/candidates/${candidateId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => { if (alive) setWho(c); })
      .catch(() => { if (alive) setWho(null); });
    return () => { alive = false; };
  }, [candidateId]);

  if (!candidateId) return <CandidatePicker actionLabel={actionLabel} onOpen={(id) => go(String(id))} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" leftIcon={<ArrowLeft size={14} />} onClick={backToList}>All Candidates</Button>
        {who && String(who.id) === candidateId && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{who.firstName} {who.lastName}</span>
            {' · '}{who.applicationNo}{who.mobile ? ` · ${who.mobile}` : ''}
          </p>
        )}
      </div>
      {children(candidateId, backToList)}
    </div>
  );
}
