/**
 * Choosing a candidate inside a form or dialog: a searchable, clickable list rather than
 * a dropdown. Once one is picked it shrinks to their name with a Change link.
 */

'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { StatusBadge } from '@/components/ui';
import { flowStage, type CandidateFlow } from '@/lib/recruitment/flow';
import { inputClass, inputStyle } from './formStyles';

interface Row {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  mobile?: string | null;
  flow?: CandidateFlow | null;
}

const PAGE_SIZE = 8;

export default function CandidateChooser({ value, onChange }: { value: string; onChange: (candidateId: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Row | null>(null);

  // The list, only while it is on screen. A short wait so typing does not send a request per letter.
  useEffect(() => {
    if (value) return;
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({ flow: '1', page: String(page), limit: String(PAGE_SIZE) });
      if (search.trim()) params.set('search', search.trim());
      fetch(`/api/recruitment/candidates?${params}`)
        .then(async (r) => {
          const json = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(json.error ?? 'Could not load candidates');
          return json;
        })
        .then((json) => {
          if (!alive) return;
          setRows(json.data ?? []);
          setTotalPages(json.pagination?.totalPages || 1);
          setError(null);
        })
        .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load candidates'); })
        .finally(() => { if (alive) setLoading(false); });
    }, search ? 300 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [value, page, search]);

  // A candidate handed in from a link is not in the list yet: fetch their name.
  useEffect(() => {
    if (!value || (picked && String(picked.id) === value)) return;
    let alive = true;
    fetch(`/api/recruitment/candidates/${value}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => { if (alive && c) setPicked(c); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [value, picked]);

  if (value) {
    const shown = picked && String(picked.id) === value ? picked : null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{shown ? `${shown.firstName} ${shown.lastName}` : 'Loading...'}</p>
          {shown && <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{shown.applicationNo}{shown.mobile ? ` · ${shown.mobile}` : ''}</p>}
        </div>
        <button type="button" onClick={() => onChange('')} className="shrink-0 text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>Change</button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
        <input
          className={`${inputClass} pl-8`}
          style={inputStyle}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search application no, name, mobile, email..."
          aria-label="Search candidates"
        />
      </div>

      <div className="max-h-72 divide-y overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
        {error ? (
          <p className="p-3 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>
        ) : loading && rows.length === 0 ? (
          <p className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</p>
        ) : rows.length === 0 ? (
          <p className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>{search ? 'No candidates match your search.' : 'No candidates yet.'}</p>
        ) : (
          rows.map((c) => {
            const stage = c.flow ? flowStage(c.flow.stage) : null;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => { setPicked(c); onChange(String(c.id)); }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition hover:bg-[var(--primary-light)]"
                style={{ borderColor: 'var(--border-main)' }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{c.firstName} {c.lastName}</span>
                  <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{c.applicationNo}{c.mobile ? ` · ${c.mobile}` : ''}</span>
                </span>
                {stage && <StatusBadge size="xs" tone={stage.tone} dot>{stage.label}</StatusBadge>}
              </button>
            );
          })
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded p-1 disabled:opacity-40"><ChevronLeft size={14} /></button>
          <span>Page {page} of {totalPages}</span>
          <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="rounded p-1 disabled:opacity-40"><ChevronRight size={14} /></button>
        </div>
      )}
    </div>
  );
}
