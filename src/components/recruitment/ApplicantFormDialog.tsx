/**
 * Add or edit an applicant. Opens over the Overview and Candidate 360° screens,
 * so adding someone never leaves the pipeline.
 *
 * Mobile takes exactly 10 digits; Aadhaar takes exactly 12 and groups itself
 * 4 4 4 while typing; every applicant is marked Fresher or Experienced. A likely
 * duplicate (same mobile, email or Aadhaar) is a warning the user can override.
 */

'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, OverlayModal, useToast } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useDepartmentDesignations } from './useDepartmentDesignations';
import { errorStyle, formatAadhaar, hintStyle, inputClass, inputStyle, labelClass, labelStyle } from './formStyles';

export interface ApplicantInitial {
  id: number;
  title?: string | null;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  dateOfBirth?: string | null;
  aadhaar?: string | null;
  experienceType?: string | null;
  experienceYears?: number | string | null;
  previousCompany?: string | null;
  departmentId?: number | null;
  designationId?: number | null;
  jobPostingId?: number | null;
  sourceChannelId?: number | null;
  referenceComments?: string | null;
}

interface Option { id: number; name?: string; code?: string; title?: string; channelName?: string }

const EMPTY = {
  title: '', firstName: '', lastName: '', mobile: '', email: '', dateOfBirth: '', aadhaar: '',
  experienceType: '', experienceYears: '', previousCompany: '',
  departmentId: '', designationId: '', jobPostingId: '', sourceChannelId: '', referenceComments: '',
};

const fromInitial = (a: ApplicantInitial): typeof EMPTY => ({
  title: a.title ?? '',
  firstName: a.firstName,
  lastName: a.lastName,
  mobile: a.mobile,
  email: a.email,
  dateOfBirth: a.dateOfBirth ? String(a.dateOfBirth).slice(0, 10) : '',
  aadhaar: formatAadhaar(a.aadhaar ?? ''),
  experienceType: a.experienceType ?? '',
  experienceYears: a.experienceYears != null ? String(a.experienceYears) : '',
  previousCompany: a.previousCompany ?? '',
  departmentId: a.departmentId ? String(a.departmentId) : '',
  designationId: a.designationId ? String(a.designationId) : '',
  jobPostingId: a.jobPostingId ? String(a.jobPostingId) : '',
  sourceChannelId: a.sourceChannelId ? String(a.sourceChannelId) : '',
  referenceComments: a.referenceComments ?? '',
});

export default function ApplicantFormDialog({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Set to edit that applicant; leave out to add a new one. */
  initial?: ApplicantInitial | null;
  onClose: () => void;
  onSaved: (saved: { id: number; applicationNo: string }) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [postings, setPostings] = useState<Option[]>([]);
  const [sources, setSources] = useState<Option[]>([]);

  const desig = useDepartmentDesignations(form.departmentId);

  useEffect(() => {
    if (!open) return;
    setForm(initial ? fromInitial(initial) : EMPTY);
    setErrors({});
    setDuplicate(null);
    void Promise.all([
      fetch('/api/org-options?table=Department').then((r) => r.json()),
      fetch('/api/recruitment/job-postings?limit=100').then((r) => r.json()),
      fetch('/api/masters/sourcing-channels?limit=100').then((r) => r.json()),
    ]).then(([d, p, s]) => {
      setDepartments(Array.isArray(d) ? d : []);
      setPostings(p?.data ?? []);
      setSources(s?.data ?? []);
    });
  }, [open, initial]);

  const set = (field: keyof typeof EMPTY, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: '' }));
    setDuplicate(null);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.firstName.trim()) e.firstName = 'First name is required';
    if (!form.lastName.trim()) e.lastName = 'Last name is required';
    if (!/^\d{10}$/.test(form.mobile)) e.mobile = 'Mobile number must be exactly 10 digits';
    if (!form.email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email';
    if (form.aadhaar && form.aadhaar.replace(/\s/g, '').length !== 12) e.aadhaar = 'Aadhaar must be exactly 12 digits';
    if (!form.experienceType) e.experienceType = 'Choose Fresher or Experienced';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async (acknowledgeDuplicate = false) => {
    if (!validate()) return;
    setSaving(true);
    try {
      const fresher = form.experienceType === 'Fresher';
      const payload: Record<string, unknown> = {
        title: form.title || null,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        mobile: form.mobile,
        email: form.email.trim(),
        dateOfBirth: form.dateOfBirth || null,
        aadhaar: form.aadhaar || null,
        experienceType: form.experienceType,
        experienceYears: fresher ? null : form.experienceYears || null,
        previousCompany: fresher ? null : form.previousCompany.trim() || null,
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        designationId: form.designationId ? Number(form.designationId) : null,
        jobPostingId: form.jobPostingId ? Number(form.jobPostingId) : null,
        sourceChannelId: form.sourceChannelId ? Number(form.sourceChannelId) : null,
        referenceComments: form.referenceComments.trim() || null,
      };
      if (acknowledgeDuplicate) payload.acknowledgeDuplicate = true;

      const res = await fetch(initial ? `/api/recruitment/candidates/${initial.id}` : '/api/recruitment/candidates', {
        method: initial ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.duplicateWarning) {
        setDuplicate(json.message);
        return;
      }
      if (!res.ok) throw new Error(json.error ?? 'Could not save the applicant');
      toast.success(initial ? 'Applicant updated' : `Applicant ${json.applicationNo} added`);
      onSaved({ id: json.id, applicationNo: json.applicationNo });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the applicant');
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (k: string) => errors[k] && <p className="mt-1 text-xs" style={errorStyle}>{errors[k]}</p>;
  const deptOptions = departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id }));
  const postingOptions = postings.map((p) => ({ label: p.title ?? '', value: p.id }));
  const sourceOptions = sources.map((s) => ({ label: s.channelName ?? '', value: s.id }));

  return (
    <OverlayModal
      open={open}
      title={initial ? 'Edit Applicant' : 'Add Applicant'}
      subtitle={initial ? undefined : 'Fields marked * are required. The application number is given automatically.'}
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save(false)} loading={saving}>{initial ? 'Save Changes' : 'Add Applicant'}</Button>
        </div>
      }
    >
      <div className="space-y-5">
        {duplicate && (
          <Alert tone="warning">
            {duplicate}{' '}
            <button type="button" onClick={() => void save(true)} className="font-semibold underline">Add anyway</button>
          </Alert>
        )}

        <div className="space-y-3">
          <h3 className="text-sm font-semibold" style={labelStyle}>Personal Details</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[110px_1fr_1fr]">
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-title">Title</label>
              <select id="app-title" className={inputClass} style={inputStyle} value={form.title} onChange={(e) => set('title', e.target.value)}>
                <option value="">—</option>
                {['Mr', 'Mrs', 'Ms', 'Dr'].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-first">First Name *</label>
              <input id="app-first" className={inputClass} style={inputStyle} value={form.firstName} onChange={(e) => set('firstName', e.target.value)} />
              {fieldError('firstName')}
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-last">Last Name *</label>
              <input id="app-last" className={inputClass} style={inputStyle} value={form.lastName} onChange={(e) => set('lastName', e.target.value)} />
              {fieldError('lastName')}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-mobile">Mobile *</label>
              <input
                id="app-mobile"
                className={inputClass}
                style={inputStyle}
                inputMode="numeric"
                autoComplete="off"
                value={form.mobile}
                onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10 digits"
              />
              {fieldError('mobile')}
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-email">Email *</label>
              <input id="app-email" type="email" className={inputClass} style={inputStyle} value={form.email} onChange={(e) => set('email', e.target.value)} />
              {fieldError('email')}
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Date of Birth</label>
              <DateInput className={inputClass} style={inputStyle} value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} />
            </div>
            <div>
              <label className={labelClass} style={labelStyle} htmlFor="app-aadhaar">Aadhaar</label>
              <input
                id="app-aadhaar"
                className={inputClass}
                style={inputStyle}
                inputMode="numeric"
                autoComplete="off"
                value={form.aadhaar}
                onChange={(e) => set('aadhaar', formatAadhaar(e.target.value))}
                placeholder="0000 0000 0000"
              />
              {fieldError('aadhaar')}
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold" style={labelStyle}>Experience</h3>
          <div>
            <span className={labelClass} style={labelStyle}>Fresher or Experienced? *</span>
            <div className="flex gap-2" role="radiogroup" aria-label="Fresher or Experienced">
              {['Fresher', 'Experienced'].map((t) => {
                const on = form.experienceType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set('experienceType', t)}
                    className="rounded-lg border px-4 py-2 text-sm font-medium transition"
                    style={{
                      borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                      backgroundColor: on ? 'var(--primary-light)' : 'transparent',
                      color: on ? 'var(--primary)' : 'var(--text-primary)',
                    }}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            {fieldError('experienceType')}
          </div>
          {form.experienceType === 'Experienced' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} style={labelStyle} htmlFor="app-years">Total Experience (Years)</label>
                <input id="app-years" type="number" min={0} max={60} step={0.5} className={inputClass} style={inputStyle} value={form.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} />
              </div>
              <div>
                <label className={labelClass} style={labelStyle} htmlFor="app-company">Previous Company</label>
                <input id="app-company" className={inputClass} style={inputStyle} value={form.previousCompany} onChange={(e) => set('previousCompany', e.target.value)} />
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold" style={labelStyle}>Position &amp; Source</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} style={labelStyle}>Department</label>
              <SearchableSelect value={form.departmentId} options={deptOptions} onChange={(v) => setForm((f) => ({ ...f, departmentId: String(v), designationId: '' }))} placeholder="Select department" />
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Designation</label>
              <SearchableSelect value={form.designationId} options={desig.options} onChange={(v) => set('designationId', String(v))} placeholder="Select designation" />
              {desig.narrowed && (
                <button type="button" onClick={() => desig.setShowAll(true)} className="mt-1 text-xs hover:underline" style={{ color: 'var(--primary)' }}>
                  Showing this department’s designations — show all {desig.count.all}
                </button>
              )}
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Job Opening</label>
              <SearchableSelect value={form.jobPostingId} options={postingOptions} onChange={(v) => set('jobPostingId', String(v))} placeholder="Select job opening" />
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>Source</label>
              <SearchableSelect value={form.sourceChannelId} options={sourceOptions} onChange={(v) => set('sourceChannelId', String(v))} placeholder="How did they reach us?" />
            </div>
          </div>
          <div>
            <label className={labelClass} style={labelStyle} htmlFor="app-comments">Reference / Comments</label>
            <textarea id="app-comments" className={inputClass} style={inputStyle} rows={2} maxLength={500} value={form.referenceComments} onChange={(e) => set('referenceComments', e.target.value)} />
            <p className="mt-1 text-xs" style={hintStyle}>Who referred them, or anything HR should know.</p>
          </div>
        </div>
      </div>
    </OverlayModal>
  );
}
