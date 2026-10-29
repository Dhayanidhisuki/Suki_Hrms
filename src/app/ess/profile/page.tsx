/**
 * Employee Self Service — Profile. View own basic/personal/bank/KYC (masked,
 * view-only) and self-edit address/contact + emergency contacts (applies
 * immediately, no HR approval).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Alert, Button, Checkbox, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, statusTone, useToast } from '@/components/ui';
import EmployeeAvatarUpload from '@/components/employees/EmployeeAvatarUpload';
import { STATE_OPTIONS, districtOptions, districtsOf } from '@/lib/indiaRegions';
import { empId, EMP_ID_LABEL, REFERENCE_ID_LABEL } from '@/lib/employeeId';

interface ContactDetails {
  permanentAddressLine1: string;
  permanentAddressLine2: string | null;
  permanentCity: string;
  permanentState: string;
  permanentPincode: string;
  permanentMobile: string;
  sameAsPermanent: boolean;
  presentAddressLine1: string | null;
  presentAddressLine2: string | null;
  presentCity: string | null;
  presentState: string | null;
  presentPincode: string | null;
  presentMobile: string | null;
}

interface EmergencyContact {
  id: number;
  contactName: string;
  relationship: string;
  mobile: string | null;
  isPrimary: boolean;
}

interface Profile {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  profilePhotoPath: string | null;
  firstName: string;
  middleName: string | null;
  fatherName: string | null;
  lastName: string;
  status: string;
  companyName: string | null;
  joinDate: string | null;
  department: string | null;
  designation: string | null;
  personalDetails: Record<string, unknown> | null;
  contactDetails: ContactDetails | null;
  emergencyContacts: EmergencyContact[];
  bank: { bankName: string; accountNumber: string; ifscCode: string } | null;
  pan: string | null;
  aadhaar: string | null;
}

const EMPTY_CONTACT: ContactDetails = {
  permanentAddressLine1: '',
  permanentAddressLine2: '',
  permanentCity: '',
  permanentState: '',
  permanentPincode: '',
  permanentMobile: '',
  sameAsPermanent: false,
  presentAddressLine1: '',
  presentAddressLine2: '',
  presentCity: '',
  presentState: '',
  presentPincode: '',
  presentMobile: '',
};

const EMPTY_EMERGENCY = { contactName: '', relationship: '', mobile: '', isPrimary: false };

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{value || '—'}</div>
    </div>
  );
}

export default function EssProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 403 means the login has no linked Employee row — an expected state for
  // admin accounts, not a failure, so it renders as info, not an error.
  const [noEmployeeLink, setNoEmployeeLink] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteContact, setDeleteContact] = useState<EmergencyContact | null>(null);
  const toast = useToast();

  const [contactForm, setContactForm] = useState<ContactDetails>(EMPTY_CONTACT);
  const [newContact, setNewContact] = useState(EMPTY_EMERGENCY);
  // id of the contact being edited; null = the form adds a new one.
  const [editingId, setEditingId] = useState<number | null>(null);

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/workforce/my-profile');
      if (res.status === 403) {
        setNoEmployeeLink(true);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load profile');
      }
      const json: Profile = await res.json();
      setProfile(json);
      setContactForm(json.contactDetails ?? EMPTY_CONTACT);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load profile';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Initial load — the loader flips `loading` itself, which is the point.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchProfile();
  }, [fetchProfile]);

  async function saveContact(e: React.FormEvent) {
    e.preventDefault();
    // State / District are dropdowns, not native inputs, so the browser's
    // `required` check doesn't cover them.
    if (!contactForm.permanentState || !contactForm.permanentCity) {
      toast.warning('Pick the permanent address State and District');
      return;
    }
    if (!contactForm.sameAsPermanent && contactForm.presentState && !contactForm.presentCity) {
      toast.warning('Pick the present address District');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/workforce/my-profile/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactForm),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to save');
      }
      toast.success('Address/contact updated.');
      await fetchProfile();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function saveEmergencyContact(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(
        editingId ? `/api/workforce/my-profile/emergency-contacts?id=${editingId}` : '/api/workforce/my-profile/emergency-contacts',
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newContact),
        },
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to save contact');
      }
      setNewContact(EMPTY_EMERGENCY);
      setEditingId(null);
      toast.success(editingId ? 'Emergency contact updated.' : 'Emergency contact added.');
      await fetchProfile();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save contact');
    } finally {
      setSaving(false);
    }
  }

  async function deleteEmergencyContact(id: number) {
    setSaving(true);
    try {
      const res = await fetch(`/api/workforce/my-profile/emergency-contacts?id=${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to delete contact');
      }
      toast.success('Emergency contact removed.');
      await fetchProfile();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete contact');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Profile"
        description="Your record as held by HR — address, contact and emergency contacts can be updated here."
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : noEmployeeLink ? (
        <Alert tone="info">
          Your login isn&apos;t linked to an employee record, so there is no self-service profile to show.
          You can still <Link href="/profile" className="font-semibold underline">manage your account</Link>, or
          contact HR if you need ESS access.
        </Alert>
      ) : loadError || !profile ? (
        <Alert tone="danger">{loadError ?? 'Could not load your profile.'}</Alert>
      ) : (
        <>
          {/* Identity header — photo is self-service editable; everything else
              in the card is HR-owned and view-only. */}
          <SectionCard>
            <div className="flex flex-wrap items-center gap-5">
              <EmployeeAvatarUpload
                employeeId={profile.id}
                endpoint="/api/workforce/my-profile/photo"
                firstName={profile.firstName}
                lastName={profile.lastName}
                photoPath={profile.profilePhotoPath}
                size={88}
                onChanged={(profilePhotoPath) => setProfile((p) => (p ? { ...p, profilePhotoPath } : p))}
              />
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    {profile.firstName} {profile.lastName}
                  </h2>
                  <StatusBadge tone={statusTone(profile.status)}>
                    {profile.status.charAt(0).toUpperCase() + profile.status.slice(1)}
                  </StatusBadge>
                </div>
                <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
                  {empId(profile)}
                  {profile.designation ? ` · ${profile.designation}` : ''}
                  {profile.department ? ` · ${profile.department}` : ''}
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Basic Details">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label={EMP_ID_LABEL} value={empId(profile)} />
              <Field label={REFERENCE_ID_LABEL} value={profile.employeeCode} />
              <Field label="Name" value={[profile.firstName, profile.lastName].filter(Boolean).join(' ')} />
              <Field label="Father's Name" value={profile.fatherName} />
              <Field label="Status" value={profile.status} />
              <Field label="Company" value={profile.companyName} />
              <Field label="Department" value={profile.department} />
              <Field label="Designation" value={profile.designation} />
              <Field label="Join Date" value={profile.joinDate ? new Date(profile.joinDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : null} />
            </div>
          </SectionCard>

          <SectionCard title="Bank &amp; Statutory" description="View only — contact HR to change these.">
            {!profile.bank && !profile.pan && !profile.aadhaar ? (
              // All five fields rendering as "—" reads like a failed load. Say
              // plainly that nothing is on record, and who can add it.
              <Alert tone="info">
                No bank or statutory details are on record for you yet. Contact HR to have them added — they cannot be entered from Self Service.
              </Alert>
            ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Bank Name" value={profile.bank?.bankName} />
              <Field label="Account Number" value={profile.bank?.accountNumber} />
              <Field label="IFSC" value={profile.bank?.ifscCode} />
              <Field label="PAN" value={profile.pan} />
              <Field label="Aadhaar" value={profile.aadhaar} />
            </div>
            )}
          </SectionCard>

          <SectionCard title="Personal Details" description="View only — contact HR to change these.">
            {(() => {
              const pd = profile.personalDetails;
              const date = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : null);
              const yn = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : null);
              const str = (v: unknown) => (v != null && String(v).trim() !== '' ? String(v) : null);
              const rows: [string, string | null][] = [
                ['Date of Birth', date(pd?.dateOfBirth)],
                ['Gender', str(pd?.gender)],
                ['Blood Group', str(pd?.bloodGroup)],
                ['Marital Status', str(pd?.maritalStatus)],
                ['Marriage Date', date(pd?.marriageDate)],
                ['Children', pd?.numberOfChildren != null ? String(pd.numberOfChildren) : null],
                ['Nationality', str(pd?.nationality)],
                ['Religion', str(pd?.religion)],
                ['Category', str(pd?.category)],
                ['Physically Challenged', yn(pd?.physicallyChallenged)],
                ['International Worker', yn(pd?.internationalWorker)],
              ];
              const anyValue = rows.some(([, v]) => v !== null);
              return !anyValue ? (
                <Alert tone="info">
                  No personal details are on record for you yet. Contact HR to have them added — they cannot be entered from Self Service.
                </Alert>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {rows.map(([label, value]) => (
                    <Field key={label} label={label} value={value} />
                  ))}
                </div>
              );
            })()}
          </SectionCard>

          <SectionCard title="Address &amp; Contact">
            <form onSubmit={saveContact}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Permanent Address</div>
                <input className="form-control" placeholder="Address line 1" value={contactForm.permanentAddressLine1 ?? ''} onChange={(e) => setContactForm({ ...contactForm, permanentAddressLine1: e.target.value })} required />
                <input className="form-control" placeholder="Address line 2" value={contactForm.permanentAddressLine2 ?? ''} onChange={(e) => setContactForm({ ...contactForm, permanentAddressLine2: e.target.value })} />
                {/* State first, then District — the district list depends on the state. A
                    district saved before the dropdowns (free-typed city) stays selectable. */}
                <SearchableSelect
                  value={contactForm.permanentState ?? ''}
                  options={STATE_OPTIONS}
                  placeholder="State"
                  onChange={(v) => {
                    const state = String(v ?? '');
                    const keep = districtsOf(state).some((d) => d.toLowerCase() === (contactForm.permanentCity ?? '').toLowerCase());
                    setContactForm({ ...contactForm, permanentState: state, permanentCity: keep ? contactForm.permanentCity : '' });
                  }}
                />
                <SearchableSelect
                  value={contactForm.permanentCity ?? ''}
                  options={districtOptions(contactForm.permanentState, contactForm.permanentCity)}
                  placeholder={contactForm.permanentState ? 'District' : 'District — pick a state first'}
                  disabled={!contactForm.permanentState}
                  onChange={(v) => setContactForm({ ...contactForm, permanentCity: String(v ?? '') })}
                />
                <input className="form-control" placeholder="Pincode" value={contactForm.permanentPincode ?? ''} onChange={(e) => setContactForm({ ...contactForm, permanentPincode: e.target.value })} required />
                <input className="form-control" placeholder="Mobile" value={contactForm.permanentMobile ?? ''} onChange={(e) => setContactForm({ ...contactForm, permanentMobile: e.target.value })} required />

                <Checkbox
                  className="sm:col-span-2"
                  checked={contactForm.sameAsPermanent}
                  onChange={(c) => setContactForm({ ...contactForm, sameAsPermanent: c })}
                  label="Present address same as permanent"
                />

                {!contactForm.sameAsPermanent && (
                  <>
                    <div className="sm:col-span-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Present Address</div>
                    <input className="form-control" placeholder="Address line 1" value={contactForm.presentAddressLine1 ?? ''} onChange={(e) => setContactForm({ ...contactForm, presentAddressLine1: e.target.value })} />
                    <input className="form-control" placeholder="Address line 2" value={contactForm.presentAddressLine2 ?? ''} onChange={(e) => setContactForm({ ...contactForm, presentAddressLine2: e.target.value })} />
                    <SearchableSelect
                      value={contactForm.presentState ?? ''}
                      options={STATE_OPTIONS}
                      placeholder="State"
                      onChange={(v) => {
                        const state = String(v ?? '');
                        const keep = districtsOf(state).some((d) => d.toLowerCase() === (contactForm.presentCity ?? '').toLowerCase());
                        setContactForm({ ...contactForm, presentState: state, presentCity: keep ? contactForm.presentCity : '' });
                      }}
                    />
                    <SearchableSelect
                      value={contactForm.presentCity ?? ''}
                      options={districtOptions(contactForm.presentState, contactForm.presentCity)}
                      placeholder={contactForm.presentState ? 'District' : 'District — pick a state first'}
                      disabled={!contactForm.presentState}
                      onChange={(v) => setContactForm({ ...contactForm, presentCity: String(v ?? '') })}
                    />
                    <input className="form-control" placeholder="Pincode" value={contactForm.presentPincode ?? ''} onChange={(e) => setContactForm({ ...contactForm, presentPincode: e.target.value })} />
                    <input className="form-control" placeholder="Mobile" value={contactForm.presentMobile ?? ''} onChange={(e) => setContactForm({ ...contactForm, presentMobile: e.target.value })} />
                  </>
                )}
              </div>
              <div className="mt-4">
                <Button type="submit" variant="primary" loading={saving}>
                  {saving ? 'Saving…' : 'Save Address'}
                </Button>
              </div>
            </form>
          </SectionCard>

          <SectionCard title="Emergency Contacts" count={profile.emergencyContacts.length}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Relationship</th>
                    <th className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Phone</th>
                    <th className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Primary</th>
                    <th className="px-3 py-2.5 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }} />
                  </tr>
                </thead>
                <tbody>
                  {profile.emergencyContacts.length === 0 && (
                    <tr><td colSpan={5} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No emergency contacts added.</td></tr>
                  )}
                  {profile.emergencyContacts.map((c, i) => (
                    <tr key={c.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                      <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{c.contactName}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>{c.relationship}</td>
                      <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{c.mobile ?? '—'}</td>
                      <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>{c.isPrimary ? 'Yes' : ''}</td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setEditingId(c.id);
                            setNewContact({ contactName: c.contactName, relationship: c.relationship, mobile: c.mobile ?? '', isPrimary: c.isPrimary });
                          }}
                          disabled={saving}
                        >
                          Edit
                        </Button>
                        <Button variant="ghost" size="xs" onClick={() => setDeleteContact(c)} disabled={saving} style={{ color: 'var(--color-danger)' }}>
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form onSubmit={saveEmergencyContact} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-5 sm:items-end">
              <input className="form-control" placeholder="Name" value={newContact.contactName} onChange={(e) => setNewContact({ ...newContact, contactName: e.target.value })} required />
              <input className="form-control" placeholder="Relationship" value={newContact.relationship} onChange={(e) => setNewContact({ ...newContact, relationship: e.target.value })} required />
              <input className="form-control" placeholder="Mobile" value={newContact.mobile} onChange={(e) => setNewContact({ ...newContact, mobile: e.target.value })} required />
              <Checkbox
                checked={newContact.isPrimary}
                onChange={(c) => setNewContact({ ...newContact, isPrimary: c })}
                label="Primary"
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" loading={saving}>
                  {editingId ? 'Save Contact' : 'Add Contact'}
                </Button>
                {editingId !== null && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setEditingId(null);
                      setNewContact(EMPTY_EMERGENCY);
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </SectionCard>
        </>
      )}

      <ConfirmDialog
        isOpen={deleteContact !== null}
        title="Remove Emergency Contact"
        message={deleteContact ? `Remove ${deleteContact.contactName} (${deleteContact.relationship}) from your emergency contacts?` : ''}
        confirmLabel="Remove"
        onConfirm={() => { if (deleteContact) deleteEmergencyContact(deleteContact.id); }}
        onClose={() => setDeleteContact(null)}
      />
    </div>
  );
}
