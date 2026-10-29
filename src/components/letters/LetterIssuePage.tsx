'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, PageHeader } from '@/components/ui';
import type { LetterType } from '@/lib/letters/generate-letter';
import { downloadFile } from '@/lib/downloadUrl';
import { empId } from '@/lib/employeeId';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import LetterTemplateEditor, { type EditorField, type TemplateEdits } from './LetterTemplateEditor';

type LetterRow = {
  id: number;
  referenceNo: string;
  letterType: string;
  employeeId: number | null;
  applicantId: number | null;
  issuedDate: string;
  platformDocumentId: number | null;
  purpose: string | null;
};

const EXTRA: Record<string, Array<{ name: string; label: string; type?: string }>> = {
  OFFER_LETTER: [
    { name: 'ctcText', label: 'CTC text (e.g. Rs 6 Lakhs / Annum)' },
    { name: 'joinDate', label: 'Joining date', type: 'date' },
  ],
  APPOINTMENT_LETTER: [
    { name: 'ctcText', label: 'Gross / CTC text' },
    { name: 'effectiveDate', label: 'Effective date', type: 'date' },
  ],
  WARNING_LETTER: [
    { name: 'misconduct', label: 'Misconduct / remarks' },
    { name: 'absencePeriod', label: 'Dates / period' },
  ],
  SHOW_CAUSE: [
    { name: 'misconduct', label: 'Charge' },
    { name: 'absencePeriod', label: 'Particulars' },
    { name: 'explanationDeadline', label: 'Explanation deadline', type: 'date' },
  ],
  BONAFIDE: [{ name: 'purpose', label: 'Purpose (e.g. housing loan)' }],
  SERVICE_LETTER: [{ name: 'lastWorkingDay', label: 'Relieved on (blank if still serving)', type: 'date' }],
  COMPANY_RELIEVING: [{ name: 'lastWorkingDay', label: 'Last working day', type: 'date' }],
  CONFIRMATION: [{ name: 'effectiveDate', label: 'Confirmation effective date', type: 'date' }],
  PROMOTION: [
    { name: 'effectiveDate', label: 'Effective date', type: 'date' },
    { name: 'previousDesignation', label: 'Previous designation' },
    { name: 'ctcText', label: 'Revised compensation text' },
  ],
  DESIGNATION_CHANGE: [
    { name: 'effectiveDate', label: 'Effective date', type: 'date' },
    { name: 'previousDesignation', label: 'Previous designation' },
  ],
  INTERNAL_TRANSFER: [
    { name: 'effectiveDate', label: 'Effective date', type: 'date' },
    { name: 'transferLocation', label: 'Transfer to (location/unit)' },
    { name: 'previousDepartment', label: 'Previous department' },
  ],
  INTERNSHIP_ACCEPTANCE: [
    { name: 'joinDate', label: 'Proposed start date', type: 'date' },
    { name: 'internshipPeriod', label: 'Internship period (e.g. 3 months)' },
  ],
  INTERNSHIP_COMPLETION: [{ name: 'internshipPeriod', label: 'Internship period (e.g. Jan–Mar 2026)' }],
  INCREMENT_LETTER: [
    { name: 'effectiveDate', label: 'Effective date', type: 'date' },
    { name: 'previousCtcText', label: 'Previous compensation (e.g. Rs 6,00,000 / Annum)' },
    { name: 'ctcText', label: 'Revised compensation (e.g. Rs 6,60,000 / Annum)' },
    { name: 'incrementPercentText', label: 'Increment (e.g. 10%)' },
  ],
};

export default function LetterIssuePage(props: {
  letterType: LetterType;
  title: string;
  description: string;
  ownerKind: 'EMPLOYEE' | 'CANDIDATE';
}) {
  // useSearchParams requires a Suspense boundary during static generation;
  // kept internal so every call site stays a plain `<LetterIssuePage ... />`.
  return (
    <Suspense fallback={null}>
      <LetterIssuePageInner {...props} />
    </Suspense>
  );
}

function LetterIssuePageInner({
  letterType,
  title,
  description,
  ownerKind,
}: {
  letterType: LetterType;
  title: string;
  description: string;
  ownerKind: 'EMPLOYEE' | 'CANDIDATE';
}) {
  const searchParams = useSearchParams();
  const prefillId = ownerKind === 'EMPLOYEE' ? searchParams.get('employeeId') : searchParams.get('applicantId');

  const [rows, setRows] = useState<LetterRow[]>([]);
  const [ownerId, setOwnerId] = useState('');
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<Array<{ id: number; label: string }>>([]);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The company's own template for this letter (Admin > Document Templates), when it has fields.
  const [template, setTemplate] = useState<{ fields: EditorField[]; hasCompanyLogo: boolean; fileName: string } | null>(null);
  const edits = useRef<TemplateEdits>({ values: {}, logoDataUrl: null });
  const onEdits = useCallback((e: TemplateEdits) => {
    edits.current = e;
  }, []);

  // Issued-letter log filters. Every letter on this page is one type, so only Month plus (for
  // employee letters) the employee's current Department / Designation are worth slicing on.
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<LetterRow>[]>(() => {
    const defs: FilterDef<LetterRow>[] = [{ key: 'month', label: 'Months', get: (r) => monthKey(r.issuedDate), format: formatMonthKey, sort: 'desc' }];
    if (ownerKind === 'EMPLOYEE' && dir.byId.size > 0) {
      const org = (r: LetterRow) => (r.employeeId != null ? dir.byId.get(r.employeeId) : undefined);
      defs.push(
        { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
        { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
      );
    }
    return defs;
  }, [dir, ownerKind]);
  const f = useTableFilters(rows, filterDefs);

  // A link into this page (e.g. from the Increment list) can preselect the
  // person by id — fetched on its own since the debounced search below only
  // covers the default/typed list, which this id may not be part of.
  useEffect(() => {
    if (!prefillId) return;
    const url = ownerKind === 'EMPLOYEE' ? `/api/employees/${prefillId}` : `/api/recruitment/applicants/${prefillId}`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((person) => {
        if (!person) return;
        const label = ownerKind === 'EMPLOYEE'
          ? `${empId(person)} — ${person.firstName} ${person.lastName}`
          : `${person.applicationNo} — ${person.firstName} ${person.lastName}`;
        setOptions((prev) => (prev.some((o) => o.id === person.id) ? prev : [{ id: person.id, label }, ...prev]));
        setOwnerId(String(person.id));
      })
      .catch(() => {});
  }, [prefillId, ownerKind]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/letters?letterType=${letterType}`);
    if (res.ok) setRows((await res.json()).data ?? []);
  }, [letterType]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => {
      const q = query.trim();
      if (ownerKind === 'EMPLOYEE') {
        const url = q ? `/api/employees?search=${encodeURIComponent(q)}&limit=15` : '/api/employees?limit=15';
        fetch(url)
          .then(async (r) => {
            const json = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(json.error ?? `Failed to search employees (${r.status})`);
            return json;
          })
          .then((json) =>
            setOptions(
              (json.data ?? []).map((e: { id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string }) => ({
                id: e.id,
                label: `${empId(e)} — ${e.firstName} ${e.lastName}`,
              })),
            ),
          )
          .catch((err) => {
            setOptions([]);
            setError(err instanceof Error ? err.message : 'Failed to search employees');
          });
      } else {
        const url = q ? `/api/recruitment/applicants?search=${encodeURIComponent(q)}` : '/api/recruitment/applicants';
        fetch(url)
          .then(async (r) => {
            const json = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(json.error ?? `Failed to search applicants (${r.status})`);
            return json;
          })
          .then((json) =>
            setOptions(
              (json.data ?? []).map((a: { id: number; applicationNo: string; firstName: string; lastName: string }) => ({
                id: a.id,
                label: `${a.applicationNo} — ${a.firstName} ${a.lastName}`,
              })),
            ),
          )
          .catch((err) => {
            setOptions([]);
            setError(err instanceof Error ? err.message : 'Failed to search applicants');
          });
      }
    }, 200);
    return () => clearTimeout(t);
  }, [query, ownerKind]);

  const baseBody = useMemo(() => {
    if (!ownerId) return null;
    const body: Record<string, unknown> = { letterType, ...extra };
    if (ownerKind === 'EMPLOYEE') body.employeeId = Number(ownerId);
    else body.applicantId = Number(ownerId);
    return body;
  }, [letterType, extra, ownerId, ownerKind]);

  // Load the template's fields, prefilled for the chosen person.
  useEffect(() => {
    if (!baseBody) {
      setTemplate(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/letters/template', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(baseBody),
          signal: ctl.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? 'Could not load the letter template');
        setTemplate(json.template ?? null);
      } catch (err) {
        if (!ctl.signal.aborted) setError(err instanceof Error ? err.message : 'Could not load the letter template');
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [baseBody]);

  const issue = async () => {
    setError(null);
    if (!ownerId) {
      setError('Select a person');
      return;
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = { ...baseBody };
      if (template) {
        body.values = edits.current.values;
        body.logoDataUrl = edits.current.logoDataUrl;
      }
      const res = await fetch('/api/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Issue failed');
      await load();
      if (json.platformDocumentId) {
        try {
          await downloadFile(`/api/platform/document/${json.platformDocumentId}/download`);
        } catch (err) {
          // The letter is already issued and archived; only the download failed.
          setError(`Letter ${json.referenceNo} was issued, but the download failed: ${err instanceof Error ? err.message : 'unknown error'}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Issue failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title={title} description={description} eyebrow="Letters" />
      <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border-main)' }}>
        <input
          className="w-full rounded-lg border px-3 py-2 text-sm"
          placeholder={ownerKind === 'EMPLOYEE' ? 'Search employee' : 'Search applicant'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="w-full rounded-lg border px-3 py-2 text-sm" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Select {ownerKind === 'EMPLOYEE' ? 'employee' : 'applicant'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        {(EXTRA[letterType] ?? []).map((f) => (
          <label key={f.name} className="block text-sm">
            <span style={{ color: 'var(--text-muted)' }}>{f.label}</span>
            <input
              type={f.type ?? 'text'}
              className="mt-1 w-full rounded-lg border px-3 py-2"
              value={extra[f.name] ?? ''}
              onChange={(e) => setExtra((x) => ({ ...x, [f.name]: e.target.value }))}
            />
          </label>
        ))}
        {template && baseBody && (
          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Using your company template <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{template.fileName}</span> — edit any field; the preview updates as you type.
            </div>
            <LetterTemplateEditor
              key={`${ownerKind}-${ownerId}`}
              fields={template.fields}
              baseBody={baseBody}
              hasCompanyLogo={template.hasCompanyLogo}
              onChange={onEdits}
            />
          </div>
        )}
        {error && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>}
        <Button type="button" variant="primary" loading={busy} onClick={issue}>
          {template ? 'Generate, archive and download' : 'Generate and archive'}
        </Button>
      </div>
      {rows.length > 1 && <div className="flex flex-wrap items-center gap-2">{f.controls}</div>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
            <th className="py-2">Reference</th>
            <th>Issued</th>
            <th>Purpose</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {f.filtered.map((r) => (
            <tr key={r.id}>
              <td className="py-2 font-medium">{r.referenceNo}</td>
              <td>{String(r.issuedDate).slice(0, 10)}</td>
              <td>{r.purpose ?? '—'}</td>
              <td>
                {r.platformDocumentId ? (
                  <button
                    type="button"
                    className="text-sm"
                    style={{ color: 'var(--primary)' }}
                    onClick={() => {
                      setError(null);
                      downloadFile(`/api/platform/document/${r.platformDocumentId}/download`).catch((err) =>
                        setError(err instanceof Error ? err.message : 'Download failed'),
                      );
                    }}
                  >
                    Download
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
