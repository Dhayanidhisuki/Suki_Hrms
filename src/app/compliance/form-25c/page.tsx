/**
 * Compliance > Form 25C — Photo Identity Card (Rule 103-C, TN Factories
 * Rules). KUN layout: company/factory header, photo box, employee fields
 * (name, code, dept, designation, DOJ, blood group, DOB, contact, address,
 * father, emergency contact), signature row, company footer. Printable.
 * GET /api/compliance/form-25c?employeeId=
 */

'use client';

import { useState, useEffect } from 'react';
import { PageHeader, SearchableSelect, SectionCard, Spinner, useToast } from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';
import { empId as displayEmpId, EMP_ID_LABEL } from '@/lib/employeeId';

interface CardEmployee {
  id: number;
  name: string;
  employeeCode: string;
  department: string | null;
  designation: string | null;
  joinDate: string | null;
  bloodGroup: string | null;
  dateOfBirth: string | null;
  contactNo: string | null;
  address: string | null;
  fatherName: string | null;
  emergencyContact: string | null;
  photoUrl: string | null;
}
interface CardFactory { companyName: string | null; address: string | null; registrationNo: string | null; phone: string | null }

export default function Form25CPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [empId, setEmpId] = useState<number | ''>('');
  const [card, setCard] = useState<{ employee: CardEmployee; factory: CardFactory } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchEmployeeRefs().then(setEmployees);
  }, []);

  useEffect(() => {
    if (!empId) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setLoading(true); });
    fetch(`/api/compliance/form-25c?employeeId=${empId}`)
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load employee');
        }
        return r.json();
      })
      .then(setCard)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load'))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [empId, toast]);

  const e = card?.employee;
  const f = card?.factory;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 25C — Photo Identity Card"
        description="Statutory photo identity card (Rule 103-C) — employee identity, contact and photo over the factory letterhead."
      />

      <SectionCard title="Employee" className="print:hidden">
        <div className="w-96">
          <SearchableSelect
            options={employees.map((x) => ({ label: `${x.firstName} ${x.lastName} (${displayEmpId(x)})`, value: x.id }))}
            value={empId}
            onChange={(v) => {
              const next = v === '' ? '' : Number(v);
              if (next === '') setCard(null);
              setEmpId(next);
            }}
            placeholder="Select an employee…"
          />
        </div>
      </SectionCard>

      {empId && (
        <SectionCard title="Identity Card">
          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : !e ? null : (
            <div className="mx-auto max-w-md rounded-xl border-2 p-5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              {/* Factory header */}
              <div className="border-b pb-2 text-center" style={{ borderColor: 'var(--border-main)' }}>
                <div className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>{f?.companyName ?? ''}</div>
                {f?.address && <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>{f.address}</div>}
                <div className="mt-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Form-25C, Photo Identity Card <span className="font-normal">(Prescribed under Rule 103-C)</span>
                </div>
                {f?.registrationNo && (
                  <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Factory Registration No. {f.registrationNo}</div>
                )}
              </div>

              {/* Photo + fields */}
              <div className="mt-3 flex gap-4">
                <dl className="flex-1 space-y-1.5 text-xs">
                  {([
                    ['Employee Name', e.name],
                    [EMP_ID_LABEL, e.employeeCode],
                    ['Department', e.department],
                    ['Designation', e.designation],
                    ['DOJ', e.joinDate ? formatDate(e.joinDate) : null],
                    ['Blood Group', e.bloodGroup],
                    ['DOB', e.dateOfBirth ? formatDate(e.dateOfBirth) : null],
                    ['Contact No.', e.contactNo],
                    ['Father Name', e.fatherName],
                    ['Emergency Cont No.', e.emergencyContact],
                  ] as const).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <dt className="w-32 shrink-0" style={{ color: 'var(--text-muted)' }}>{k}</dt>
                      <dd className="font-medium" style={{ color: 'var(--text-primary)' }}>{v ?? '—'}</dd>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <dt className="w-32 shrink-0 pt-0.5" style={{ color: 'var(--text-muted)' }}>Address</dt>
                    <dd className="font-medium" style={{ color: 'var(--text-primary)' }}>{e.address ?? '—'}</dd>
                  </div>
                </dl>
                <div className="flex h-32 w-28 shrink-0 items-center justify-center overflow-hidden rounded border text-[10px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                  {e.photoUrl
                    // eslint-disable-next-line @next/next/no-img-element -- uploaded employee photo, arbitrary extension
                    ? <img src={e.photoUrl} alt={e.name} className="h-full w-full object-cover" />
                    : 'Photo'}
                </div>
              </div>

              {/* Signatures */}
              <div className="mt-6 flex justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                <div className="w-32 border-t pt-1 text-center" style={{ borderColor: 'var(--border-main)' }}>Signature of Employee</div>
                <div className="w-32 border-t pt-1 text-center" style={{ borderColor: 'var(--border-main)' }}>Signature of Manager</div>
              </div>
              <div className="mt-3 text-right text-[10px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                For {f?.companyName ?? ''}
              </div>
            </div>
          )}
          <div className="mt-4 flex justify-end print:hidden">
            <button
              className="rounded-lg border px-3 py-1 text-xs"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              onClick={() => window.print()}
            >
              Print Card
            </button>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
