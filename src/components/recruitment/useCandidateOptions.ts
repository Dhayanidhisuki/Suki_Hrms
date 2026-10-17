/**
 * Candidate picker options for the downstream recruitment tabs.
 *
 * Every tab used to fetch the first 50 candidates and show a blank picker.
 * The pipeline grid now deep-links with `?candidateId=`, and that candidate
 * may not be in the first page — so when a preselected id is given and the
 * list doesn't contain it, the single record is fetched and merged in, so
 * the picker shows a name instead of a bare id.
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';

export interface CandidateOption {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  mobile?: string;
}

export function useCandidateOptions(preselectId?: string, limit = 50) {
  const [candidates, setCandidates] = useState<CandidateOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list: CandidateOption[] = await fetch(`/api/recruitment/candidates?limit=${limit}`)
        .then((r) => r.json())
        .then((j) => j.data ?? [])
        .catch(() => []);
      if (preselectId && !list.some((c) => String(c.id) === preselectId)) {
        const one = await fetch(`/api/recruitment/candidates/${preselectId}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (one?.id) list.unshift(one);
      }
      if (!cancelled) setCandidates(list);
    })();
    return () => { cancelled = true; };
  }, [preselectId, limit]);

  const options = useMemo(
    () =>
      candidates.map((c) => ({
        label: `${c.applicationNo} — ${c.firstName} ${c.lastName}${c.mobile ? ` (${c.mobile})` : ''}`,
        value: c.id,
      })),
    [candidates],
  );

  return { candidates, options };
}

/** `?candidateId=` from the URL, or '' — the pipeline grid's hand-off. */
export function useCandidateIdParam(): string {
  const searchParams = useSearchParams();
  return searchParams.get('candidateId') ?? '';
}
