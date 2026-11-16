/**
 * Variants tab: every section's "different wording for" rules in one table,
 * and "Check for a person" — pick an employee or candidate to see which
 * wording each section gives them and which placeholders have no value.
 */

'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Alert, Button, StatusBadge } from '@/components/ui';
import type { LetterContent } from '@/lib/doc-templates/content';
import { rulesSummary, type Lookups } from './DocContentEditor';
import { inputCls, inputStyle } from './shared';

export type Person = { kind: 'employee' | 'candidate'; id: number; name: string; code: string; designation: string };

/** Search employees and candidates (name, code, application no.). */
export function PersonSearch({ onPick, placeholder }: { onPick: (p: Person) => void; placeholder?: string }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/masters/document-templates/people?q=${encodeURIComponent(q.trim())}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return;
      setResults([
        ...(j.employees ?? []).map((e: Omit<Person, 'kind'>) => ({ ...e, kind: 'employee' as const })),
        ...(j.candidates ?? []).map((c: Omit<Person, 'kind'>) => ({ ...c, kind: 'candidate' as const })),
      ]);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4" style={{ color: 'var(--text-muted)' }} />
      <input value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setResults([]); }} placeholder={placeholder ?? 'Search an employee or candidate…'} className={`${inputCls} pl-8`} style={inputStyle} />
      {results.length > 0 && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-10 z-20 max-h-72 overflow-y-auto rounded-lg border p-1 shadow-lg" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
          {results.map((p) => (
            <button
              key={`${p.kind}-${p.id}`} type="button"
              onClick={() => { onPick(p); setQ(''); setResults([]); }}
              className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs hover:opacity-80" style={{ color: 'var(--text-primary)' }}
            >
              <span className="min-w-0 truncate"><span className="font-medium">{p.name}</span> · {p.code}{p.designation ? ` · ${p.designation}` : ''}</span>
              <StatusBadge tone={p.kind === 'employee' ? 'info' : 'accent'} size="xs">{p.kind === 'employee' ? 'Employee' : 'Candidate'}</StatusBadge>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type CheckResult = { person: { name: string; code: string; designation: string; department: string }; sections: { id: string; heading: string; variant: string | null }[]; missing: string[] };

export default function DocVariantsTab({ docType, content, lookups, onPreviewPerson }: {
  docType: string;
  content: LetterContent;
  lookups: Lookups | null;
  onPreviewPerson: (p: Person) => void;
}) {
  const [person, setPerson] = useState<Person | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (p: Person) => {
    setPerson(p);
    setError(null);
    setCheck(null);
    const res = await fetch(`/api/masters/document-templates/${docType}/check`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, ...(p.kind === 'employee' ? { employeeId: p.id } : { candidateId: p.id }) }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setError(j.error ?? 'Check failed');
    setCheck(j as CheckResult);
  };

  const rows = content.sections.flatMap((s) => s.variants.map((v) => ({ section: s.heading, label: v.label, rules: rulesSummary(v.rules, lookups) })));

  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Who gets which wording</h3>
        {rows.length === 0 ? (
          <div className="rounded-lg border px-3 py-6 text-center text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
            Every section has one wording for everyone. Use “Different wording for…” on a section to add one for a designation.
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-xs">
              <thead style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                <tr><th className="px-3 py-2 text-left font-medium">Section</th><th className="px-3 py-2 text-left font-medium">Wording</th><th className="px-3 py-2 text-left font-medium">Used for</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <td className="px-3 py-2">{r.section}</td><td className="px-3 py-2 font-medium">{r.label}</td><td className="px-3 py-2" style={{ color: 'var(--text-secondary, var(--text-primary))' }}>{r.rules}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>When more than one wording matches, the most specific wins: designation, then grade, department, employee type, unit.</p>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Check for a person</h3>
        <PersonSearch onPick={(p) => void run(p)} />
        {error && <div className="mt-2"><Alert tone="danger">{error}</Alert></div>}
        {person && check && (
          <div className="mt-3 rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
              <div className="text-sm" style={{ color: 'var(--text-primary)' }}>
                <span className="font-medium">{check.person.name}</span> · {check.person.code} · {check.person.designation || 'no designation'}{check.person.department ? `, ${check.person.department}` : ''}
              </div>
              <Button size="xs" variant="secondary" onClick={() => onPreviewPerson(person)}>Preview their letter</Button>
            </div>
            <div className="divide-y text-xs" style={{ borderColor: 'var(--border-main)' }}>
              {check.sections.map((s) => (
                <div key={s.id} className="flex items-center justify-between px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>
                  <span>{s.heading}</span>
                  {s.variant ? <StatusBadge tone="info" size="xs">{s.variant}</StatusBadge> : <span style={{ color: 'var(--text-muted)' }}>Everyone else</span>}
                </div>
              ))}
            </div>
            <div className="border-t px-3 py-2 text-xs" style={{ borderColor: 'var(--border-main)' }}>
              {check.missing.length ? (
                <span className="flex flex-wrap items-center gap-1" style={{ color: 'var(--text-primary)' }}>
                  No value for them yet:{check.missing.map((m) => <StatusBadge key={m} tone="warning" size="xs">{`{{${m}}}`}</StatusBadge>)}
                  <span style={{ color: 'var(--text-muted)' }}>— fill it in their record, or HR types it when issuing.</span>
                </span>
              ) : (
                <span style={{ color: 'var(--color-success)' }}>Every placeholder has a value for this person.</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
