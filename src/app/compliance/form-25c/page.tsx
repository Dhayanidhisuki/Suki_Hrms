/**
 * Compliance > Form 25C — Identity Card. Printable ID card for an employee
 * (name, code, designation, department, DOB, photo if on file) over the
 * existing employee detail API.
 */

'use client';

import { useState, useEffect, useMemo } from 'react';
import { PageHeader, SearchableSelect, SectionCard, Spinner, useToast } from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';

interface EmployeeDetail {
  id: number;
  firstName: string;
  lastName: string;
  oldEmployeeCode: string | null;
  employeeCode: string;
  dateOfBirth: string | null;
  officeEmail: string | null;
  jobInfos: { department?: { name: string } | null; designation?: { name: string } | null; joinDate?: string }[];
}

export default function Form25CPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [empId, setEmpId] = useState<number | ''>('');
  const [detail, setDetail] = useState<EmployeeDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchEmployeeRefs().then(setEmployees);
  }, []);

  useEffect(() => {
    if (!empId) { setDetail(null); return; }
    setLoading(true);
    fetch(`/api/employees/${empId}`)
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load employee');
        }
        return r.json();
      })
      .then(setDetail)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [empId, toast]);

  const job = detail?.jobInfos?.[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 25C — Identity Card"
        description="Printable employee identity card (name, code, designation, department, date of birth)."
      />

      <SectionCard title="Employee" className="print:hidden">
        <div className="w-96">
          <SearchableSelect
            options={employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${e.employeeCode})`, value: e.id }))}
            value={empId}
            onChange={(v) => setEmpId(v === '' ? '' : Number(v))}
            placeholder="Select an employee…"
          />
        </div>
      </SectionCard>

      {empId && (
        <SectionCard title="Identity Card">
          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : !detail ? null : (
            <div className="mx-auto max-w-md rounded-xl border-2 p-6" style={{ borderColor: 'var(--border-main)' }}>
              <div className="mb-4 border-b pb-2 text-center text-xs font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
                Identity Card — Form 25C
              </div>
              <dl className="space-y-2 text-sm">
                {[
                  ['Name', `${detail.firstName} ${detail.lastName}`],
                  ['Employee Code', detail.oldEmployeeCode ?? detail.employeeCode],
                  ['Designation', job?.designation?.name ?? '—'],
                  ['Department', job?.department?.name ?? '—'],
                  ['Date of Birth', detail.dateOfBirth ? formatDate(detail.dateOfBirth) : '—'],
                  ['Joined', job?.joinDate ? formatDate(job.joinDate) : '—'],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt style={{ color: 'var(--text-muted)' }}>{k}</dt>
                    <dd className="font-medium" style={{ color: 'var(--text-primary)' }}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-6 flex justify-end">
                <button
                  className="rounded-lg border px-3 py-1 text-xs print:hidden"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
                  onClick={() => window.print()}
                >
                  Print Card
                </button>
              </div>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
