'use client';

/**
 * The employee's announcement acknowledgements (2026-12-12), shown on the
 * profile's Documents tab: what they agreed to, when, how, and the PDF record.
 * Needs platform.announcement.view — without it the section stays hidden.
 */

import { useEffect, useState } from 'react';
import { Download, Headphones } from 'lucide-react';
import { SectionCard, StatusBadge } from '@/components/ui';

interface Row {
  id: number;
  acknowledgedAt: string;
  language: string;
  listenedInFull: boolean;
  listenSource: string | null;
  channel: string;
  assistedByName: string | null;
  witnessName: string | null;
  announcement: { id: number; title: string; category: string; ackMode: string; publishedAt: string | null };
}

const LANG: Record<string, string> = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
const CHANNEL: Record<string, string> = { DESKTOP: 'Desktop', MOBILE: 'Mobile', ASSISTED: 'In person' };
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function EmployeeAcknowledgements({ employeeId }: { employeeId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/platform/announcement-acknowledgements?employeeId=${encodeURIComponent(employeeId)}`)
      .then(async (res) => {
        if (!live) return;
        if (!res.ok) { setHidden(true); return; }
        const json = await res.json();
        setRows(json.data ?? []);
      })
      .catch(() => { if (live) setHidden(true); });
    return () => { live = false; };
  }, [employeeId]);

  if (hidden) return null;

  return (
    <SectionCard title="Acknowledgements" description="Policies and circulars this employee has agreed to">
      {rows === null ? (
        <p className="py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm" style={{ color: 'var(--text-muted)' }}>No acknowledgements yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
                {['Announcement', 'Acknowledged on', 'Language', 'Given from', 'Listened', ''].map((h) => <th key={h} className="px-2 py-2 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                  <td className="px-2 py-2">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.announcement.title}</span>
                    <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>{r.announcement.category}</span>
                  </td>
                  <td className="px-2 py-2">{when(r.acknowledgedAt)}</td>
                  <td className="px-2 py-2">{LANG[r.language] ?? r.language}</td>
                  <td className="px-2 py-2">
                    {r.channel === 'ASSISTED' ? (
                      <span title={[r.assistedByName && `Explained by ${r.assistedByName}`, r.witnessName && `Witness ${r.witnessName}`].filter(Boolean).join(' · ')}>
                        <StatusBadge tone="info">In person</StatusBadge>
                      </span>
                    ) : CHANNEL[r.channel] ?? r.channel}
                  </td>
                  <td className="px-2 py-2">
                    {r.listenedInFull
                      ? <span className="inline-flex items-center gap-1" style={{ color: 'var(--color-success-text)' }}><Headphones size={13} /> Yes</span>
                      : <span style={{ color: 'var(--text-muted)' }}>No</span>}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <a href={`/api/platform/announcement-acknowledgements/${r.id}/pdf`} className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                      <Download size={13} /> PDF
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
