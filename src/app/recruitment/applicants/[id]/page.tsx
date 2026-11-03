'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Alert, Button, PageHeader, SearchableSelect, SectionCard, Spinner } from '@/components/ui';
import DocumentUploadModal from '@/components/documents/DocumentUploadModal';
import DocumentPreviewDrawer from '@/components/documents/DocumentPreviewDrawer';
import { type PlatformDocument } from '@/components/documents/types';
import DateInput from '@/components/ui/DateInput';

const PIPELINE = ['REGISTERED', 'SCREENING', 'INTERVIEW', 'DOC_VERIFICATION', 'SELECTED', 'OFFERED', 'JOINED', 'REJECTED'];

type Applicant = {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  status: string;
  employeeId: number | null;
  offerNo: string | null;
};

const labelClass = 'mb-1 block text-xs font-medium';

export default function Applicant360Page() {
  const params = useParams();
  const id = String(params.id);
  const [row, setRow] = useState<Applicant | null>(null);
  const [docs, setDocs] = useState<PlatformDocument[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<PlatformDocument | null>(null);
  const [status, setStatus] = useState('');
  const [convertOpen, setConvertOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [convert, setConvert] = useState({
    gender: 'Male',
    pan: '',
    aadhaar: '',
    offerNo: '',
    departmentCode: '',
    designationCode: '',
    gradeCode: '',
    employeeTypeCode: '',
    reportingManagerCode: '',
    dateOfJoining: '',
    annualCtc: '',
    permanentLine1: '',
    permanentCity: '',
    permanentState: '',
    permanentPincode: '',
    dateOfBirth: '',
  });

  const pushToEmployee = async () => {
    setError(null);
    const res = await fetch(`/api/recruitment/applicants/${id}/push-to-employee`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gender: convert.gender,
        pan: convert.pan,
        aadhaar: convert.aadhaar,
        offerNo: convert.offerNo || row?.offerNo,
        departmentCode: convert.departmentCode,
        designationCode: convert.designationCode,
        gradeCode: convert.gradeCode,
        employeeTypeCode: convert.employeeTypeCode,
        reportingManagerCode: convert.reportingManagerCode,
        dateOfJoining: convert.dateOfJoining,
        annualCtc: Number(convert.annualCtc),
        dateOfBirth: convert.dateOfBirth || undefined,
        permanentAddress: {
          line1: convert.permanentLine1,
          city: convert.permanentCity,
          state: convert.permanentState,
          pinCode: convert.permanentPincode,
        },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? 'Push failed');
      return;
    }
    setConvertOpen(false);
    await load();
  };

  const load = useCallback(async () => {
    const res = await fetch(`/api/recruitment/applicants/${id}`);
    if (!res.ok) {
      setError('Applicant not found');
      return;
    }
    const data = await res.json();
    setRow(data);
    setStatus(data.status);
    const dres = await fetch(`/api/platform/document?ownerEntityType=CANDIDATE&ownerEntityId=${id}`);
    if (dres.ok) setDocs((await dres.json()).data ?? []);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveStatus = async () => {
    const res = await fetch(`/api/recruitment/applicants/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Update failed');
    else await load();
  };

  if (!row) {
    return error ? (
      <Alert tone="danger">{error}</Alert>
    ) : (
      <div className="flex min-h-[240px] items-center justify-center">
        <Spinner label="Loading applicant" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Recruitment"
        title={`${row.firstName} ${row.lastName}`}
        description={`${row.applicationNo} · ${row.mobile} · ${row.email}`}
        actions={
          <Link href="/recruitment/applicants?tab=applicant-list" className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            Back to pipeline
          </Link>
        }
      />
      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard
        title="Pipeline stage"
        description="Move the candidate through the recruitment pipeline."
        actions={
          !row.employeeId ? (
            <Button type="button" variant="primary" onClick={() => setConvertOpen((v) => !v)}>
              Push to employee
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Stage
            </label>
            <SearchableSelect
              value={status}
              options={PIPELINE.map((s) => ({ label: s, value: s }))}
              onChange={(v) => {
                if (v !== '') setStatus(String(v));
              }}
              placeholder="Select stage"
            />
          </div>
          <Button type="button" variant="secondary" onClick={saveStatus}>
            Save stage
          </Button>
          {row.employeeId && (
            <Link
              href={`/employees/${row.employeeId}?tab=documents`}
              className="pb-2 text-sm font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Employee documents
            </Link>
          )}
        </div>
      </SectionCard>

      {convertOpen && !row.employeeId && (
        <SectionCard title="Push to employee" description="Create the employee record from this applicant and move the documents across.">
          <div className="grid grid-cols-2 gap-3 text-sm">
            {(
              [
                ['offerNo', 'Offer no'],
                ['dateOfBirth', 'DOB', 'date'],
                ['pan', 'PAN'],
                ['aadhaar', 'Aadhaar (12 digits)'],
                ['departmentCode', 'Department code'],
                ['designationCode', 'Designation code'],
                ['gradeCode', 'Grade code'],
                ['employeeTypeCode', 'Employee type code'],
                ['reportingManagerCode', 'Manager emp code'],
                ['dateOfJoining', 'DOJ', 'date'],
                ['annualCtc', 'Annual CTC'],
                ['permanentLine1', 'Address line 1'],
                ['permanentCity', 'City'],
                ['permanentState', 'State'],
                ['permanentPincode', 'Pincode'],
              ] as Array<[string, string, string?]>
            ).map(([key, label, type]) => (
              <div key={key}>
                <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  {label}
                </label>
                {type === 'date' ? (
                  <DateInput
                    value={(convert as Record<string, string>)[key]}
                    onChange={(e) => setConvert((c) => ({ ...c, [key]: e.target.value }))}
                  />
                ) : (
                  <input
                    type={type ?? 'text'}
                    className="form-control"
                    value={(convert as Record<string, string>)[key]}
                    onChange={(e) => setConvert((c) => ({ ...c, [key]: e.target.value }))}
                  />
                )}
              </div>
            ))}
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Gender
              </label>
              <SearchableSelect
                value={convert.gender}
                options={[
                  { label: 'Male', value: 'Male' },
                  { label: 'Female', value: 'Female' },
                  { label: 'Other', value: 'Other' },
                ]}
                onChange={(v) => {
                  if (v !== '') setConvert((c) => ({ ...c, gender: String(v) }));
                }}
                placeholder="Select gender"
              />
            </div>
            <div className="col-span-2 pt-1">
              <Button type="button" variant="primary" onClick={() => void pushToEmployee()}>
                Create employee and move documents
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Candidate documents"
        description="Verify here before offer. On push-to-employee these files stay in the same store under the new emp ID."
        actions={
          <Button type="button" variant="primary" onClick={() => setUploadOpen(true)}>
            Upload
          </Button>
        }
        flush
      >
        <table className="min-w-full text-sm">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <th className="px-4 py-3 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Type
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Status
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Ref
              </th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr
                key={d.id}
                className="cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderTop: '1px solid var(--border-main)' }}
                onClick={() => setPreview(d)}
              >
                <td className="px-4 py-3" style={{ color: 'var(--text-primary)' }}>
                  {d.documentTypeName ?? d.documentTypeCode}
                </td>
                <td className="px-4 py-3" style={{ color: 'var(--text-primary)' }}>
                  {d.verificationStatus}
                </td>
                <td className="px-4 py-3" style={{ color: 'var(--text-primary)' }}>
                  {d.documentRef}
                </td>
              </tr>
            ))}
            {docs.length === 0 && (
              <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                <td colSpan={3} className="px-4 py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                  No files yet. Upload Aadhaar, PAN, certificates, resume.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </SectionCard>

      <DocumentUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => void load()}
        businessCategory="RECRUITMENT"
        lockedOwner={{ ownerEntityType: 'CANDIDATE', ownerEntityId: Number(id), label: `${row.applicationNo} — ${row.firstName} ${row.lastName}` }}
      />
      <DocumentPreviewDrawer doc={preview} onClose={() => setPreview(null)} onChanged={() => void load()} onViewHistory={() => setPreview(null)} />
    </div>
  );
}
