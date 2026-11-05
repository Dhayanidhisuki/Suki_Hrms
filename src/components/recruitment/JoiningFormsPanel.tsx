/**
 * Joining Forms — the joining form, joining report, statutory forms and other
 * documents, picked from one strip rather than a long row of tabs.
 */

'use client';

import { useState } from 'react';
import CandidateGate from './CandidateGate';
import StatutoryForm from './StatutoryForm';
import OtherDocumentsTab from './OtherDocumentsTab';
import { JOINING_FORMS } from './tabDefs';

const FORM_TYPE: Record<string, 'joining-form' | 'joining-report' | 'gratuity' | 'pf' | 'esi' | 'insurance'> = {
  application: 'joining-form',
  'joining-report': 'joining-report',
  gratuity: 'gratuity',
  pf: 'pf',
  esi: 'esi',
  insurance: 'insurance',
};

export default function JoiningFormsPanel({ initialForm }: { initialForm?: string }) {
  return (
    <CandidateGate actionLabel="Open Forms">
      {(candidateId) => <JoiningFormsInner key={candidateId} candidateId={candidateId} initialForm={initialForm} />}
    </CandidateGate>
  );
}

function JoiningFormsInner({ candidateId, initialForm }: { candidateId: string; initialForm?: string }) {
  const [active, setActive] = useState(JOINING_FORMS.find((f) => f.key === initialForm)?.key ?? JOINING_FORMS[0].key);
  const type = FORM_TYPE[active];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Joining forms">
        {JOINING_FORMS.map((f) => {
          const on = f.key === active;
          return (
            <button
              key={f.key}
              role="tab"
              aria-selected={on}
              onClick={() => setActive(f.key)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium transition"
              style={{
                borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                backgroundColor: on ? 'var(--primary-light)' : 'transparent',
                color: on ? 'var(--primary)' : 'var(--text-muted)',
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>
      {type ? <StatutoryForm key={type} formType={type} candidateId={candidateId} /> : <OtherDocumentsTab candidateId={candidateId} />}
    </div>
  );
}
