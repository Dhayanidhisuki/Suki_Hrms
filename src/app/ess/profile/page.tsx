/**
 * Employee Self Service — Profile. Tabbed. When HR has turned self-editing on
 * (Company.essSelfEditEnabled) the employee edits personal, bank, ID/KYC,
 * education, experience, family and skills here and each save lands in
 * Employee Master at once; otherwise those tabs are read-only. Address/contact,
 * emergency contacts and the photo stay self-editable regardless (older flow).
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Checkbox, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, Tabs, statusTone, useToast, type TabDef, RowIconButton } from '@/components/ui';
import EmployeeAvatarUpload from '@/components/employees/EmployeeAvatarUpload';
import { FormSection, RecordsSection, essSend, type FieldSpec } from '@/components/ess/SelfEditForm';
import ProfileDocumentsPanel from '@/components/ess/ProfileDocumentsPanel';
import { AADHAAR_RE, IFSC_RE, PAN_RE } from '@/lib/essSelfEditFields';
import { STATE_OPTIONS, districtOptions, districtsOf } from '@/lib/indiaRegions';
import {
  AssetsTab, BenefitsTab, EmergencyExtras, JobEmploymentTab, KraTab, MoreGate, PersonalHrFlags, ProjectsTab, SalaryTab, TrainingTab, useMoreProfile,
} from '@/components/ess/ProfileReadOnlyTabs';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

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

/** What GET /api/ess/my-profile returns (sections edited through the new tabs). */
interface ExtraProfile {
  selfEditEnabled: boolean;
  /** False when the company hides salary details from ESS (Masters > Payroll Display Config). */
  salaryVisible?: boolean;
  names: Record<string, unknown>;
  personal: Record<string, unknown> | null;
  bank: Record<string, unknown> | null;
  kyc: Record<string, unknown>;
  passport: Record<string, unknown> | null;
  education: Record<string, unknown>[];
  experience: Record<string, unknown>[];
  dependents: Record<string, unknown>[];
  skills: Record<string, unknown>[];
}

type TabKey =
  | 'overview' | 'job' | 'personal' | 'contact' | 'bank' | 'kyc' | 'education' | 'experience' | 'family' | 'skills' | 'emergency' | 'documents'
  | 'salary' | 'benefits' | 'assets' | 'projects' | 'training' | 'kra';

const TABS: TabDef<TabKey>[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'job', label: 'Job & Employment' },
  { key: 'personal', label: 'Personal' },
  { key: 'contact', label: 'Contact & Address' },
  { key: 'bank', label: 'Bank' },
  { key: 'kyc', label: 'ID & KYC' },
  { key: 'education', label: 'Education' },
  { key: 'experience', label: 'Experience' },
  { key: 'family', label: 'Family' },
  { key: 'skills', label: 'Skills' },
  { key: 'emergency', label: 'Emergency' },
  { key: 'documents', label: 'Documents' },
  { key: 'salary', label: 'Salary' },
  { key: 'benefits', label: 'Benefits' },
  { key: 'assets', label: 'Assets' },
  { key: 'projects', label: 'Projects' },
  { key: 'training', label: 'Training' },
  { key: 'kra', label: 'KPI / KRA' },
];
const EXTRA_TABS: TabKey[] = ['personal', 'bank', 'kyc', 'education', 'experience', 'family', 'skills'];
// Tabs (and tab sections) fed by GET /api/ess/my-profile/more, loaded on first use.
const MORE_TABS: TabKey[] = ['job', 'personal', 'emergency', 'salary', 'benefits', 'assets', 'projects', 'training', 'kra'];

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const dateStr = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '');

const PERSONAL_FIELDS: FieldSpec[] = [
  { name: 'firstName', label: 'First Name', required: true, maxLength: 100 },
  { name: 'middleName', label: 'Middle Name', maxLength: 100 },
  { name: 'lastName', label: 'Last Name', maxLength: 100 },
  { name: 'fatherName', label: "Father's Name", maxLength: 100 },
  { name: 'dateOfBirth', label: 'Date of Birth', type: 'date' },
  { name: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other'] },
  { name: 'bloodGroup', label: 'Blood Group', type: 'select', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
  { name: 'maritalStatus', label: 'Marital Status', type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'] },
  { name: 'marriageDate', label: 'Marriage Date', type: 'date' },
  { name: 'numberOfChildren', label: 'Children', type: 'number', validate: (v) => (/^\d+$/.test(v) ? null : 'Enter a whole number') },
  { name: 'nationality', label: 'Nationality', maxLength: 50 },
  { name: 'religion', label: 'Religion', maxLength: 50 },
  { name: 'category', label: 'Category', maxLength: 50 },
  { name: 'personalEmail', label: 'Personal Email', type: 'email', maxLength: 100 },
  { name: 'heightCm', label: 'Height (cm)', type: 'number', validate: (v) => (+v > 0 && +v <= 300 ? null : 'Enter a height up to 300') },
  { name: 'weightKg', label: 'Weight (kg)', type: 'number', validate: (v) => (+v > 0 && +v <= 500 ? null : 'Enter a weight up to 500') },
  { name: 'shirtSize', label: 'Shirt Size', maxLength: 10 },
  { name: 'pantSize', label: 'Pant Size', maxLength: 10 },
  { name: 'shoeSize', label: 'Shoe Size', maxLength: 10 },
  { name: 'physicallyChallenged', label: 'Physically challenged', type: 'checkbox' },
  { name: 'physicallyChallengedCategory', label: 'Physically Challenged Category', maxLength: 50 },
  { name: 'internationalWorker', label: 'International worker', type: 'checkbox' },
];

const BANK_FIELDS: FieldSpec[] = [
  { name: 'bankName', label: 'Bank Name', maxLength: 100 },
  { name: 'branchName', label: 'Branch', maxLength: 100 },
  { name: 'accountNumber', label: 'Account Number', maskedFrom: 'accountNumberMasked', maxLength: 30, validate: (v) => (/^[0-9A-Za-z]{6,30}$/.test(v) ? null : 'Enter a valid account number') },
  { name: 'ifscCode', label: 'IFSC', upper: true, maxLength: 11, validate: (v) => (IFSC_RE.test(v) ? null : 'Invalid IFSC (e.g. SBIN0001234)') },
  { name: 'accountType', label: 'Account Type', type: 'select', options: ['savings', 'current', 'salary'] },
];

const KYC_FIELDS: FieldSpec[] = [
  { name: 'panNumber', label: 'PAN', maskedFrom: 'panNumberMasked', upper: true, maxLength: 10, validate: (v) => (PAN_RE.test(v) ? null : 'Invalid PAN (e.g. ABCDE1234F)') },
  { name: 'aadhaarNumber', label: 'Aadhaar', maskedFrom: 'aadhaarNumberMasked', maxLength: 12, validate: (v) => (AADHAAR_RE.test(v) ? null : 'Aadhaar must be 12 digits') },
  { name: 'uanNumber', label: 'UAN', maxLength: 20 },
  { name: 'pfNumber', label: 'PF Number', maxLength: 30 },
  { name: 'esiNumber', label: 'ESI Number', maxLength: 20 },
  { name: 'drivingLicenceNumber', label: 'Driving Licence No.', maxLength: 30 },
  { name: 'drivingLicenceExpiry', label: 'Driving Licence Expiry', type: 'date' },
  { name: 'electionCardNumber', label: 'Election Card No.', maxLength: 30 },
  { name: 'rationCardNumber', label: 'Ration Card No.', maxLength: 30 },
];

const PASSPORT_FIELDS: FieldSpec[] = [
  { name: 'passportNumber', label: 'Passport Number', maxLength: 30 },
  { name: 'placeOfIssue', label: 'Place of Issue', maxLength: 100 },
  { name: 'countryOfIssue', label: 'Country of Issue', maxLength: 50 },
  { name: 'issueDate', label: 'Issue Date', type: 'date' },
  { name: 'expiryDate', label: 'Expiry Date', type: 'date' },
];

const EDUCATION_FIELDS: FieldSpec[] = [
  { name: 'qualification', label: 'Qualification', required: true, maxLength: 100 },
  { name: 'institution', label: 'Institution', maxLength: 200 },
  { name: 'university', label: 'University / Board', maxLength: 200 },
  { name: 'yearOfPassing', label: 'Year of Passing', type: 'number', validate: (v) => (/^\d{4}$/.test(v) && +v >= 1900 && +v <= 2100 ? null : 'Enter a 4-digit year') },
  { name: 'percentage', label: 'Percentage', type: 'number', validate: (v) => (+v >= 0 && +v <= 100 ? null : 'Must be 0-100') },
];

const EXPERIENCE_FIELDS: FieldSpec[] = [
  { name: 'companyName', label: 'Company', required: true, maxLength: 100 },
  { name: 'designation', label: 'Designation', required: true, maxLength: 100 },
  { name: 'fromDate', label: 'From', type: 'date', required: true },
  { name: 'toDate', label: 'To', type: 'date' },
  { name: 'reasonForLeaving', label: 'Reason for Leaving', maxLength: 500 },
  { name: 'lastDrawnSalary', label: 'Last Drawn Salary', type: 'number', validate: (v) => (+v >= 0 ? null : 'Cannot be negative') },
];

const DEPENDENT_FIELDS: FieldSpec[] = [
  { name: 'name', label: 'Name', required: true, maxLength: 100 },
  { name: 'relationship', label: 'Relationship', required: true, maxLength: 50 },
  { name: 'dateOfBirth', label: 'Date of Birth', type: 'date' },
  { name: 'isDependent', label: 'Financially dependent', type: 'checkbox' },
];

const SKILL_FIELDS: FieldSpec[] = [
  { name: 'skillName', label: 'Skill', required: true, maxLength: 100 },
  { name: 'skillCategory', label: 'Category', maxLength: 100 },
  { name: 'proficiencyLevel', label: 'Proficiency', type: 'select', options: ['Beginner', 'Intermediate', 'Advanced', 'Expert'] },
  { name: 'certified', label: 'Certified', type: 'checkbox' },
  { name: 'certificateNumber', label: 'Certificate No.', maxLength: 50 },
  { name: 'certifiedDate', label: 'Certified On', type: 'date' },
  { name: 'expiryDate', label: 'Certificate Expiry', type: 'date' },
];

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{value || '—'}</div>
    </div>
  );
}

// useSearchParams (the ?tab= deep link, e.g. the dashboard's My Assets → Assets) needs a Suspense boundary.
export default function EssProfilePage() {
  return (
    <Suspense fallback={null}>
      <EssProfileContent />
    </Suspense>
  );
}

function EssProfileContent() {
  const searchParams = useSearchParams();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 403 means the login has no linked Employee row — an expected state for
  // admin accounts, not a failure, so it renders as info, not an error.
  const [noEmployeeLink, setNoEmployeeLink] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteContact, setDeleteContact] = useState<EmergencyContact | null>(null);
  const toast = useToast();

  const linkedTab = searchParams.get('tab');
  const [tab, setTab] = useState<TabKey>(() => TABS.find((t) => t.key === linkedTab)?.key ?? 'overview');
  const [extra, setExtra] = useState<ExtraProfile | null>(null);
  // Bumped after each save so FormSections re-seed from the reloaded data.
  const [version, setVersion] = useState(0);
  const selfEdit = extra?.selfEditEnabled === true;
  const more = useMoreProfile(MORE_TABS.includes(tab));

  const refreshExtra = useCallback(async () => {
    try {
      const res = await fetch('/api/ess/my-profile');
      setExtra(res.ok ? ((await res.json()) as ExtraProfile) : null);
      setVersion((v) => v + 1);
    } catch {
      setExtra(null);
    }
  }, []);

  async function saveSection(section: 'personal' | 'bank' | 'kyc' | 'passport', payload: Record<string, unknown>) {
    await essSend(`/api/ess/my-profile/${section}`, 'PUT', payload);
    await refreshExtra();
  }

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
      await refreshExtra();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load profile';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [toast, refreshExtra]);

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

          <Alert tone="info">
            Changes you save here update your Employee Master record immediately.
          </Alert>
          {!selfEdit && (
            <Alert tone="warning">
              Profile editing is turned off by HR. Your details below are read-only
              (address, contact and emergency contacts can still be updated).
            </Alert>
          )}

          <Tabs tabs={extra?.salaryVisible === false ? TABS.filter((t) => t.key !== 'salary') : TABS} active={tab} onChange={setTab} />

          {tab === 'overview' && (
            <>
            <SectionCard title="Basic Details">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Field label={EMP_ID_LABEL} value={empId(profile)} />
                <Field label="Name" value={[profile.firstName, profile.lastName].filter(Boolean).join(' ')} />
                <Field label="Father's Name" value={profile.fatherName} />
                <Field label="Status" value={profile.status} />
                <Field label="Company" value={profile.companyName} />
                <Field label="Department" value={profile.department} />
                <Field label="Designation" value={profile.designation} />
                <Field label="Join Date" value={profile.joinDate ? new Date(profile.joinDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : null} />
              </div>
            </SectionCard>
            </>
          )}

          {tab === 'job' && <MoreGate state={more}>{(d) => <JobEmploymentTab job={d.job} />}</MoreGate>}
          {tab === 'salary' && extra?.salaryVisible !== false && (
            <MoreGate state={more}>{(d) => (d.salary ? <SalaryTab salary={d.salary} /> : <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Salary details are not shown here. Contact HR for your salary structure.</p>)}</MoreGate>
          )}
          {tab === 'benefits' && <MoreGate state={more}>{(d) => <BenefitsTab benefits={d.benefits} />}</MoreGate>}
          {tab === 'assets' && <MoreGate state={more}>{(d) => <AssetsTab assets={d.assets} />}</MoreGate>}
          {tab === 'projects' && <MoreGate state={more}>{(d) => <ProjectsTab projects={d.projects} />}</MoreGate>}
          {tab === 'training' && <MoreGate state={more}>{(d) => <TrainingTab training={d.training} />}</MoreGate>}
          {tab === 'kra' && <MoreGate state={more}>{(d) => <KraTab sets={d.kra} />}</MoreGate>}

          {tab === 'personal' && extra && (
            <>
              <FormSection
                key={`personal-${version}`}
                title="Personal Details"
                description="Name, date of birth and other personal information."
                fields={PERSONAL_FIELDS}
                data={{ ...extra.names, ...(extra.personal ?? {}) }}
                editable={selfEdit}
                onSave={(payload) => saveSection('personal', payload)}
              />
              <PersonalHrFlags state={more} />
            </>
          )}

          {tab === 'bank' && extra && (
            <FormSection
              key={`bank-${version}`}
              title="Bank Account"
              description="Where your salary is paid."
              fields={BANK_FIELDS}
              data={extra.bank}
              editable={selfEdit}
              editNote="Bank changes take effect now and are flagged for HR to review. Double-check the account number and IFSC."
              onSave={(payload) => saveSection('bank', payload)}
            />
          )}

          {tab === 'kyc' && extra && (
            <>
              <FormSection
                key={`kyc-${version}`}
                title="ID & Statutory Numbers"
                description="PAN, Aadhaar, UAN and other IDs. Stored encrypted and shown masked."
                fields={KYC_FIELDS}
                data={extra.kyc}
                editable={selfEdit}
                editNote="Changing an ID resets its verification — HR will verify it again."
                onSave={(payload) => saveSection('kyc', payload)}
              />
              <FormSection
                key={`passport-${version}`}
                title="Passport"
                fields={PASSPORT_FIELDS}
                data={extra.passport}
                editable={selfEdit}
                onSave={(payload) => saveSection('passport', payload)}
              />
              <SectionCard title="Verification Status" description="Set by HR once your documents are checked.">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field label="KYC Verification Status" value={str(extra.kyc.verificationStatus)} />
                  <Field label="Passport Verification Status" value={str(extra.passport?.verificationStatus)} />
                </div>
              </SectionCard>
            </>
          )}

          {tab === 'education' && extra && (
            <RecordsSection
              kind="education" title="Education" singular="Qualification"
              fields={EDUCATION_FIELDS} rows={extra.education} editable={selfEdit}
              columns={[
                { label: 'Qualification', render: (r) => str(r.qualification) },
                { label: 'Institution', render: (r) => str(r.institution) },
                { label: 'University', render: (r) => str(r.university) },
                { label: 'Year', render: (r) => str(r.yearOfPassing) },
                { label: '%', render: (r) => str(r.percentage) },
              ]}
              labelOf={(r) => str(r.qualification)} onChanged={refreshExtra}
            />
          )}

          {tab === 'experience' && extra && (
            <RecordsSection
              kind="experience" title="Work Experience" singular="Experience"
              fields={EXPERIENCE_FIELDS} rows={extra.experience} editable={selfEdit}
              columns={[
                { label: 'Company', render: (r) => str(r.companyName) },
                { label: 'Designation', render: (r) => str(r.designation) },
                { label: 'From', render: (r) => dateStr(r.fromDate) },
                { label: 'To', render: (r) => dateStr(r.toDate) },
                { label: 'Reason for leaving', render: (r) => str(r.reasonForLeaving) },
              ]}
              labelOf={(r) => str(r.companyName)} onChanged={refreshExtra}
            />
          )}

          {tab === 'family' && extra && (
            <RecordsSection
              kind="dependents" title="Family & Dependents" singular="Family member"
              fields={DEPENDENT_FIELDS} rows={extra.dependents} editable={selfEdit}
              columns={[
                { label: 'Name', render: (r) => str(r.name) },
                { label: 'Relationship', render: (r) => str(r.relationship) },
                { label: 'Date of birth', render: (r) => dateStr(r.dateOfBirth) },
                { label: 'Dependent', render: (r) => (r.isDependent ? 'Yes' : 'No') },
              ]}
              labelOf={(r) => str(r.name)} onChanged={refreshExtra}
            />
          )}

          {tab === 'skills' && extra && (
            <RecordsSection
              kind="skills" title="Skills" singular="Skill"
              fields={SKILL_FIELDS} rows={extra.skills} editable={selfEdit}
              columns={[
                { label: 'Skill', render: (r) => str(r.skillName) },
                { label: 'Category', render: (r) => str(r.skillCategory) },
                { label: 'Level', render: (r) => str(r.proficiencyLevel) },
                { label: 'Certified', render: (r) => (r.certified ? 'Yes' : 'No') },
                { label: 'Expiry', render: (r) => dateStr(r.expiryDate) },
                { label: 'Level %', render: (r) => str(r.levelPercentage) },
                { label: 'Evaluated By', render: (r) => str(r.evaluatedBy) },
                { label: 'Remarks', render: (r) => str(r.remarks) },
              ]}
              labelOf={(r) => str(r.skillName)} onChanged={refreshExtra}
            />
          )}

          {tab === 'documents' && <ProfileDocumentsPanel />}

          {EXTRA_TABS.includes(tab) && !extra && (
            <Alert tone="danger">Could not load these details. Refresh the page to try again.</Alert>
          )}

          {tab === 'contact' && (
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

          )}

          {tab === 'emergency' && (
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
                        <RowIconButton kind="edit" label="Edit contact" onClick={() => {
                            setEditingId(c.id);
                            setNewContact({ contactName: c.contactName, relationship: c.relationship, mobile: c.mobile ?? '', isPrimary: c.isPrimary });
                          }} disabled={saving} />
                        <RowIconButton kind="delete" label="Remove contact" onClick={() => setDeleteContact(c)} disabled={saving} />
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
          )}

          {tab === 'emergency' && <EmergencyExtras state={more} />}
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
