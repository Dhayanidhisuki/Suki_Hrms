/**
 * On the Mail Templates page: which documents this mail attaches (offer
 * letter, payslip …), set from Document Templates → a document → Used in mails.
 */

'use client';

import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { SectionCard, StatusBadge } from '@/components/ui';

type Doc = { docType: string; label: string; onFailure: 'BLOCK' | 'SEND' };

export default function MailAttachedDocuments({ triggerCode }: { triggerCode: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/masters/document-templates/mail-rules?trigger=${encodeURIComponent(triggerCode)}`)
      .then((r) => (r.ok ? r.json() : { documents: [] }))
      .then((j) => { if (live) setDocs(j.documents ?? []); })
      .catch(() => { if (live) setDocs([]); });
    return () => { live = false; };
  }, [triggerCode]);

  return (
    <SectionCard title="Attached documents" description="PDFs this mail carries — set under Masters → Communication → Document Templates → a document → Used in mails.">
      {docs === null ? (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading…</span>
      ) : docs.length === 0 ? (
        <span className="text-sm" style={{ color: 'var(--text-muted)' }}>This mail attaches no documents.</span>
      ) : (
        <div className="flex flex-wrap gap-2">
          {docs.map((d) => (
            <a
              key={d.docType}
              href={`/masters/document-templates?doc=${d.docType}`}
              className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs hover:opacity-80"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            >
              <FileText className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
              {d.label}
              <StatusBadge tone={d.onFailure === 'BLOCK' ? 'warning' : 'neutral'} size="xs">
                {d.onFailure === 'BLOCK' ? 'Waits for it' : 'Sends without it'}
              </StatusBadge>
            </a>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
