/**
 * Employee Profile — header + tab shell.
 *
 * All 15 tabs are wired end-to-end. Each editable tab saves itself
 * (no page-level Save) — see docs/EMPLOYEE_PROFILE_INVENTORY_2026-09-25.md
 * for the full map of which tab writes what and how.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button, Checkbox, Field, DataTable, FormModal, ConfirmDialog, StatusBadge, Tabs, useToast, PreviewButton, type BadgeTone, type FieldDef, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import RepeatableListTab from '@/components/employees/RepeatableListTab';
import AssetPhotosDialog from '@/components/employees/AssetPhotosDialog';
import { assetMasterPrefill } from '@/lib/assetMaster';
import {
  ASSIGNMENT_DETAIL_FIELDS,
  ASSIGNMENT_STATUS_LABEL,
  ASSIGNMENT_STATUS_TONE,
  formatPercent,
  type ProjectAssignmentRow,
} from '@/components/masters/ProjectAssignmentsPanel';
import EmployeeDocumentsTab from '@/components/employees/EmployeeDocumentsTab';
import EmployeeAcknowledgements from '@/components/employees/EmployeeAcknowledgements';
import EmployeeKraTab from '@/components/employees/EmployeeKraTab';
import EmployeeAssignedTraining from '@/components/employees/EmployeeAssignedTraining';
import EmployeeAvatarUpload from '@/components/employees/EmployeeAvatarUpload';
import { SectionCard, DetailGrid, EditButton, SectionIcon } from '@/components/employees/SectionCard';
import EmployeeAttendanceSites from '@/components/employees/EmployeeAttendanceSites';
import EmployeeSalaryDetails from '@/components/employees/salary/EmployeeSalaryDetails';
import KycRevealPanel from '@/components/employees/KycRevealPanel';
import { formatDate } from '@/lib/format-date';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import {
  buildBasicFields,
  buildPersonalFields,
  buildContactFields,
  buildJobProfileFields,
  buildEducationFields,
  buildExperienceFields,
  buildDependentFields,
  buildEmergencyContactFields,
  buildSkillFields,
  buildPassportFields,
  buildAssetFields,
  buildProjectAssignmentFields,
  buildKycFields,
  fetchAllMaster,
  fetchEmployeeRefs,
  applyEmployeeFieldChange,
  subDepartmentsForDepartment,
  toOptions,
  toReportingManagerOptions,
  type OptionList,
  type EmployeeRef,
} from '@/lib/employee-form-fields';
import PreJoiningNegotiation from '@/components/employees/PreJoiningNegotiation';
import { EmployeeTabReadOnlyContext, useEmployeeTabReadOnly } from '@/components/employees/tabAccess';
import EmployeeSkillLevelsCard from '@/components/learning/EmployeeSkillLevelsCard';
import { fetchCurrentUser } from '@/lib/currentUser';
import { employeeMasterLevel, employeeTabLevels } from '@/lib/pageAccess/employeeTabs';
import type { PageLevel } from '@/lib/pageAccess/catalog';
import { Camera, Lock } from 'lucide-react';

interface EducationRow { id: number; qualification: string; institution: string | null; university: string | null; yearOfPassing: number | null; percentage: string | null; }
interface ExperienceRow { id: number; companyName: string; designation: string; fromDate: string; toDate: string | null; lastDrawnSalary: string | null; }
interface DependentRow { id: number; name: string; relationship: string; dateOfBirth: string | null; isDependent: boolean; }
interface EmergencyContactRow { id: number; contactName: string; relationship: string; mobile: string | null; isPrimary: boolean; }
interface SkillRow { id: number; skillCategory: string | null; skillName: string; proficiencyLevel: string | null; certified: boolean; expiryDate: string | null; }
interface AssetRow { id: number; assetMasterId: number; assetTypeName: string; serialNumber: string | null; make: string | null; model: string | null; ram: string | null; rom: string | null; os: string | null; ipAddress: string | null; assetValue: string | null; allocatedDate: string; expectedReturnDate: string | null; returnedDate: string | null; notes: string | null; photoCount: number; }
interface ActivityRow { id: number; activityAt: string; module: string; activityType: string; remarks: string | null; oldValue: string | null; newValue: string | null; }
interface TrainingHistoryRow {
  id: number;
  programName: string;
  scheduledDate: string | null;
  method: string | null;
  attendanceStatus: string;
  attendancePercent: number | null;
  result: string;
  status: string;
}

/**
 * Tab strip. Contact + Emergency Contacts live inside Personal Details,
 * CTC inside Salary Details, and Experience alongside Education — each of
 * those is still its own API/section card, just stacked on the one tab.
 */
type TabKey =
  | 'basic' | 'personal' | 'job_profile' | 'salary' | 'education'
  | 'passport' | 'dependents' | 'assets' | 'projects' | 'skills' | 'kyc' | 'documents' | 'kra' | 'activity' | 'benefits' | 'training';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'basic', label: 'Basic Details' },
  { key: 'personal', label: 'Personal Details' },
  { key: 'job_profile', label: 'Job Profile' },
  { key: 'salary', label: 'Salary Details' },
  { key: 'education', label: 'Education & Experience' },
  { key: 'passport', label: 'Passport' },
  { key: 'dependents', label: 'Dependents' },
  { key: 'benefits', label: 'Benefits' },
  { key: 'assets', label: 'Assets' },
  { key: 'projects', label: 'Projects' },
  { key: 'skills', label: 'Skill Matrix' },
  { key: 'training', label: 'Training' },
  { key: 'kyc', label: 'KYC & Statutory' },
  { key: 'documents', label: 'Documents' },
  { key: 'kra', label: 'KPI / KRA' },
  { key: 'activity', label: 'Activity' },
];

interface SiblingRef {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  oldEmployeeCode: string | null;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success',
  'on-leave': 'warning',
  terminated: 'danger',
  resigned: 'danger',
};

function StatusPill({ status }: { status: string }) {
  const label = status.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <StatusBadge tone={STATUS_TONE[status] ?? 'neutral'} dot>
      {label}
    </StatusBadge>
  );
}

interface ProfileHeader {
  id: number;
  prev: SiblingRef | null;
  next: SiblingRef | null;
  companyId: number;
  company: { id: number; name: string } | null;
  title: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  fatherName: string | null;
  employeeCode: string;
  oldEmployeeCode: string | null;
  profilePhotoPath: string | null;
  status: string;
  lifecycleState: string | null;
  isActive: boolean;
  reportingManager: { id: number; firstName: string; lastName: string; employeeCode: string } | null;
  secondReportingManager: { id: number; firstName: string; lastName: string; employeeCode: string } | null;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  joinDate: string | null;
  confirmationDate: string | null;
}

type FormValues = Record<string, string | number | boolean | undefined>;

/** Human-readable display of one field's stored value. */
function displayValue(def: FieldDef, value: string | number | boolean | undefined): ReactNode {
  if (value === undefined || value === null || value === '') return '—';
  if (def.type === 'checkbox') return value ? 'Yes' : 'No';
  if (def.type === 'select') {
    const opt = def.options?.find((o) => String(o.value) === String(value));
    return opt?.label ?? String(value);
  }
  if (def.type === 'date') return formatDate(String(value));
  return String(value);
}

/**
 * Generic lazy-loaded, per-tab section: fetch on first activation, show a
 * read-only label/value grid, and switch to the editable form (atomic PUT
 * save) when the header's Edit button is clicked.
 */
function ProfileTabForm({
  title,
  icon,
  fetchUrl,
  saveUrl,
  fields,
  onSaved,
  onDirtyChange,
  children,
}: {
  title: string;
  icon?: ReactNode;
  fetchUrl: string;
  saveUrl: string;
  fields: FieldDef[] | ((values: FormValues) => FieldDef[]);
  onSaved?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Extra read-only content rendered under the grid (view mode only). */
  children?: ReactNode;
}) {
  const toast = useToast();
  const readOnly = useEmployeeTabReadOnly();
  const [values, setValues] = useState<FormValues>({});
  const [savedValues, setSavedValues] = useState<FormValues>({});
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    onDirtyChange?.(dirty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  // Clear the parent's dirty flag when this tab unmounts (e.g. after a
  // confirmed tab switch discards changes) so it doesn't linger stale.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(fetchUrl)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const normalized: Record<string, string | number | boolean | undefined> = {};
        for (const [k, v] of Object.entries(data)) {
          if (v === null || v === undefined) continue;
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
            normalized[k] = v.slice(0, 10);
          } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            normalized[k] = v;
          }
        }
        setValues(normalized);
        setSavedValues(normalized);
      })
      .catch(() => toast.error('Failed to load'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchUrl]);

  // Routed through applyEmployeeFieldChange — a no-op outside Contact
  // Details / Date of Joining / Probation Period, and live-mirrors
  // present-address fields and the computed Probation End Date respectively.
  const handleChange = (name: string, value: string | number | boolean) => {
    setValues((v) => applyEmployeeFieldChange(v, name, value));
    setDirty(true);
    setErrors((prev) => (prev[name] ? { ...prev, [name]: '' } : prev));
  };

  const resolvedFields = typeof fields === 'function' ? fields(values) : fields;

  const handleSave = async () => {
    setSaving(true);
    setErrors({});
    try {
      const res = await fetch(saveUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const err = await res.json();
        // A plain "Validation failed" doesn't say which field, or why — surface
        // the first Zod field error (e.g. "ifscCode: Invalid IFSC format") when present,
        // both inline on the field and as a toast.
        const fieldErrors = err.details?.fieldErrors as Record<string, string[]> | undefined;
        if (fieldErrors) {
          const next: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(fieldErrors)) if (msgs?.length) next[k] = msgs[0];
          setErrors(next);
        }
        const firstFieldError = fieldErrors && Object.entries(fieldErrors).find(([, msgs]) => msgs?.length);
        throw new Error(firstFieldError ? `${firstFieldError[0]}: ${firstFieldError[1][0]}` : (err.error ?? 'Save failed'));
      }
      setDirty(false);
      toast.success('Saved.');
      setSavedValues(values);
      setEditing(false);
      onSaved?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const discardEdits = () => {
    setValues(savedValues);
    setDirty(false);
    setErrors({});
    setEditing(false);
  };

  const handleCancel = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    discardEdits();
  };

  const action = loading ? undefined : editing ? (
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" type="button" onClick={handleCancel} disabled={saving}>
        Cancel
      </Button>
      <Button variant="primary" size="sm" type="button" onClick={handleSave} disabled={!dirty} loading={saving}>
        {saving ? 'Saving...' : 'Save'}
      </Button>
    </div>
  ) : readOnly ? undefined : (
    <EditButton onClick={() => setEditing(true)} />
  );

  return (
    <SectionCard title={title} icon={icon} action={action}>
      {loading ? (
        <div className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Loading...
        </div>
      ) : editing ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {resolvedFields.map((f) => (
              <Field key={f.name} def={f} value={values[f.name]} error={errors[f.name]} onChange={(v) => handleChange(f.name, v)} />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <DetailGrid items={resolvedFields.map((f) => ({ label: f.label, value: displayValue(f, values[f.name]) }))} />
          {children}
        </div>
      )}
      <ConfirmDialog
        title="Discard unsaved changes?"
        message={`You have unsaved changes on ${title}. Discard them?`}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        isOpen={confirmDiscard}
        onConfirm={discardEdits}
        onClose={() => setConfirmDiscard(false)}
      />
    </SectionCard>
  );
}

interface EmployeeBenefitRow {
  id: number;
  code: string;
  name: string;
  employeeType: string;
  amount: number;
}

/** Benefits tab — shows available benefit components and allows toggling enrollment. */
function EmployeeBenefitsTab({
  employeeId,
  onDirtyChange,
}: {
  employeeId: string;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const readOnly = useEmployeeTabReadOnly();
  const [available, setAvailable] = useState<EmployeeBenefitRow[]>([]);
  const [selected, setSelected] = useState<EmployeeBenefitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchBenefits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/benefits`);
      if (!res.ok) throw new Error('Failed to fetch benefits');
      const json = await res.json();
      setAvailable(json.available ?? []);
      setSelected(json.selected ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [employeeId, toast]);

  useEffect(() => {
    fetchBenefits();
  }, [fetchBenefits]);

  const selectedIds = new Set(selected.map((s) => s.id));

  const toggle = (benefit: EmployeeBenefitRow) => {
    const exists = selected.some((s) => s.id === benefit.id);
    const next = exists ? selected.filter((s) => s.id !== benefit.id) : [...selected, benefit];
    setSelected(next);
    onDirtyChange?.(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/benefits`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ benefitRateIds: selected.map((s) => s.id) }),
      });
      if (!res.ok) throw new Error('Save failed');
      const json = await res.json();
      setSelected(json.selected ?? []);
      onDirtyChange?.(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard title="Benefits" icon={<SectionIcon.Gift />}>
      <div className="space-y-3">
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>
        ) : available.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No benefit components configured yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {available.map((b) => {
              const checked = selectedIds.has(b.id);
              return (
                <label
                  key={b.id}
                  className="flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer transition hover:opacity-80"
                  style={{ borderColor: checked ? 'var(--primary)' : 'var(--border-main)', backgroundColor: checked ? 'var(--primary-light)' : 'transparent' }}
                >
                  <span className="mt-0.5 shrink-0">
                    <Checkbox
                      checked={checked}
                      disabled={readOnly}
                      onChange={() => toggle(b)}
                    />
                  </span>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{b.name}</span>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {b.code} · {b.employeeType} · ₹{b.amount.toFixed(2)}/mo
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {!loading && available.length > 0 && !readOnly && (
          <div className="flex justify-end">
            <Button variant="primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save Benefits'}
            </Button>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

/** Per-profile Activity tab — reuses the global activity API, filtered to this employee. */
/**
 * Old → new for one activity row. Values are stored as JSON (see
 * src/lib/activity-log.ts); one nested level is flattened so salary
 * component amounts show by name. Only changed keys are listed; a delete
 * (no new value) lists what was removed.
 */
function ActivityChange({ oldValue, newValue }: { oldValue: string | null; newValue: string | null }) {
  const parse = (s: string | null): Record<string, unknown> | null => {
    if (!s) return null;
    try {
      const v = JSON.parse(s);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  };
  const flat = (o: Record<string, unknown> | null) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o ?? {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v)) out[k2] = String(v2);
      else out[k] = Array.isArray(v) ? v.join('; ') : v == null ? '—' : String(v);
    }
    return out;
  };
  const o = parse(oldValue);
  const n = parse(newValue);
  if (!o && !n) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const label = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  const fo = flat(o);
  const fn = flat(n);
  const lines = n
    ? [...new Set([...Object.keys(fo), ...Object.keys(fn)])].filter((k) => (fo[k] ?? '—') !== (fn[k] ?? '—')).map((k) => ({ k, from: o ? fo[k] ?? '—' : null, to: fn[k] ?? '—' }))
    : Object.keys(fo).map((k) => ({ k, from: fo[k], to: null }));
  if (lines.length === 0) return <span style={{ color: 'var(--text-muted)' }}>No value change</span>;
  return (
    <div className="space-y-0.5 text-xs">
      {lines.slice(0, 8).map((l) => (
        <div key={l.k}>
          <span style={{ color: 'var(--text-secondary)' }}>{label(l.k)}: </span>
          {l.from !== null && <span style={{ color: 'var(--text-muted)', textDecoration: l.to !== null ? 'line-through' : undefined }}>{l.from}</span>}
          {l.from !== null && l.to !== null && <span style={{ color: 'var(--text-muted)' }}> → </span>}
          {l.to !== null && <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{l.to}</span>}
        </div>
      ))}
      {lines.length > 8 && <div style={{ color: 'var(--text-muted)' }}>+{lines.length - 8} more</div>}
    </div>
  );
}

function EmployeeActivityTab({ employeeId }: { employeeId: string }) {
  const [items, setItems] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/employees/activity?employeeId=${employeeId}&limit=100`)
      .then((res) => res.json())
      .then((json) => setItems(json.data ?? []))
      .finally(() => setLoading(false));
  }, [employeeId]);

  const columns: Column<ActivityRow>[] = [
    { key: 'activityAt', label: 'Date/Time', render: (r) => new Date(r.activityAt).toLocaleString() },
    { key: 'module', label: 'Module' },
    { key: 'activityType', label: 'Activity Type', render: (r) => r.activityType.replace(/_/g, ' ') },
    { key: 'change', label: 'Change', render: (r) => <ActivityChange oldValue={r.oldValue} newValue={r.newValue} /> },
    { key: 'remarks', label: 'Remarks', render: (r) => r.remarks ?? '—' },
  ];

  return (
    <SectionCard title="Activity" icon={<SectionIcon.Activity />}>
      <DataTable columns={columns} data={items} loading={loading} emptyMessage="No activity recorded for this employee yet." variant="card" />
    </SectionCard>
  );
}

/**
 * Training tab (BRD §36) — read-only training history fed by the Learning
 * closed loop: each row is a TrainingHistory record written when a training
 * schedule is closed (/api/training-schedules/[id]/complete).
 */
function EmployeeTrainingTab({ employeeId }: { employeeId: string }) {
  const [items, setItems] = useState<TrainingHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/training-history?employeeId=${employeeId}`)
      .then((res) => res.json())
      .then((json) => { if (!cancelled) setItems(json.data ?? []); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [employeeId]);

  const columns: Column<TrainingHistoryRow>[] = [
    { key: 'programName', label: 'Program' },
    { key: 'scheduledDate', label: 'Date', render: (r) => (r.scheduledDate ? r.scheduledDate.slice(0, 10) : '—') },
    { key: 'method', label: 'Method', render: (r) => r.method ?? '—' },
    { key: 'attendanceStatus', label: 'Attendance' },
    { key: 'attendancePercent', label: 'Attendance %', render: (r) => (r.attendancePercent != null ? `${r.attendancePercent}%` : '—') },
    { key: 'result', label: 'Result' },
    { key: 'status', label: 'Status' },
  ];

  return (
    <div className="space-y-4">
      <EmployeeAssignedTraining employeeId={employeeId} />
      <SectionCard title="Training History" icon={<SectionIcon.Award />}>
        <DataTable columns={columns} data={items} loading={loading} emptyMessage="No training history recorded yet." variant="card" />
      </SectionCard>
    </div>
  );
}

// ─── Lifecycle (BRD 01 §8) ───────────────────────────────────────────────────

interface LifecycleInfo {
  state: string;
  derived: boolean;
  legacyStatus: string;
  allowedTargets: string[];
  history: Array<{ id: number; fromState: string | null; toState: string; trigger: string; effectiveDate: string; reason: string | null; referenceNo: string | null; createdAt: string }>;
}

const LIFECYCLE_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  CANDIDATE_CONVERTED: 'info',
  PROBATION: 'warning',
  CONFIRMED: 'success',
  ON_NOTICE: 'warning',
  SUSPENDED: 'danger',
  LONG_LEAVE: 'info',
  SEPARATED: 'danger',
  REHIRED: 'accent',
};

function LifecycleBadge({ state }: { state: string | null | undefined }) {
  if (!state) return null;
  return (
    <StatusBadge tone={LIFECYCLE_TONE[state] ?? 'neutral'} title="Lifecycle state (BRD §8)">
      {state.replace(/_/g, ' ')}
    </StatusBadge>
  );
}

const LIFECYCLE_TRIGGERS: Record<string, string> = {
  CANDIDATE_CONVERTED: 'MANDATORY_FIELDS_COMPLETE',
  PROBATION: 'JOINING_CONFIRMED',
  CONFIRMED: 'CONFIRMATION',
  ON_NOTICE: 'RESIGNATION_ACCEPTED',
  SUSPENDED: 'SUSPENSION_ORDER',
  LONG_LEAVE: 'LONG_LEAVE_COMMENCED',
  SEPARATED: 'LAST_WORKING_DAY',
  REHIRED: 'REHIRE',
};

/** "Change state" dialog — target list limited to what the §8.2 table permits from the current state. */
function LifecycleChangeModal({
  employeeId,
  lifecycle,
  isOpen,
  onClose,
  onChanged,
}: {
  employeeId: string;
  lifecycle: LifecycleInfo | null;
  isOpen: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const targets = lifecycle?.allowedTargets ?? [];
  const fields: FieldDef[] = [
    {
      name: 'toState',
      label: 'New State',
      type: 'select',
      required: true,
      options: targets.map((t) => ({ label: t.replace(/_/g, ' '), value: t })),
      helpText: lifecycle ? `Current: ${lifecycle.state.replace(/_/g, ' ')}` : undefined,
    },
    { name: 'effectiveDate', label: 'Effective Date', type: 'date', required: true, defaultValue: today },
    { name: 'referenceNo', label: 'Reference No.', type: 'text', placeholder: 'Order / letter reference (optional)', maxLength: 60 },
    { name: 'reason', label: 'Reason', type: 'textarea', placeholder: 'Optional' },
    ...(targets.includes('REHIRED')
      ? [{ name: 'rehireTo', label: 'Rehire lands in', type: 'select', options: [{ label: 'Probation', value: 'PROBATION' }, { label: 'Confirmed (probation waived)', value: 'CONFIRMED' }], defaultValue: 'PROBATION', helpText: 'Only used when the new state is REHIRED' } as FieldDef]
      : []),
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const toState = String(values.toState);
    const res = await fetch(`/api/employees/${employeeId}/lifecycle/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toState,
        trigger: LIFECYCLE_TRIGGERS[toState] ?? 'HR_ACTION',
        effectiveDate: values.effectiveDate || undefined,
        reason: values.reason || null,
        referenceNo: values.referenceNo || null,
        rehireTo: toState === 'REHIRED' ? values.rehireTo || 'PROBATION' : undefined,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Transition failed');
    }
    onChanged();
  };

  return (
    <FormModal
      title="Change Lifecycle State"
      fields={fields}
      initialValues={{ effectiveDate: today, rehireTo: 'PROBATION' }}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitLabel="Apply"
    />
  );
}

// ─── Job history (BRD 01 §15 / §18 / §19) ────────────────────────────────────

interface JobHistoryRow {
  id: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
  superseded: boolean;
  changeReason: string | null;
  changeReference: string | null;
  department: { name: string } | null;
  subDepartment: { name: string } | null;
  designation: { name: string } | null;
  grade: { name: string } | null;
  level: { name: string } | null;
  employeeType: { name: string } | null;
  unit: { name: string } | null;
  location: { code: string; name: string } | null;
  costCentre: { code: string; name: string } | null;
  noticePeriodDays: number | null;
  noticePeriodSource: string | null;
}
interface ReportingHistoryRow {
  id: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  primaryManager: { firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;
  secondaryManager: { firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;
}
interface CodedRef { id: number; code: string; name: string }

const JOB_CHANGE_REASON_OPTIONS = [
  { label: 'Transfer', value: 'TRANSFER' },
  { label: 'Promotion', value: 'PROMOTION' },
  { label: 'Designation change', value: 'DESIGNATION_CHANGE' },
  { label: 'Departmental change', value: 'DEPARTMENT_CHANGE' },
  { label: 'Employee type change', value: 'EMPLOYEE_TYPE_CHANGE' },
  { label: 'Reporting change', value: 'REPORTING_CHANGE' },
  { label: 'Correction', value: 'CORRECTION' },
  { label: 'Policy', value: 'POLICY' },
  { label: 'Demotion (HR Admin)', value: 'DEMOTION' },
];

function JobHistorySection({
  employeeId,
  masters,
}: {
  employeeId: string;
  masters: {
    departments: OptionList; subDepartments: OptionList; designations: OptionList; grades: OptionList; levels: OptionList;
    employeeTypes: OptionList; categories: OptionList; units: OptionList; reportingManagers: EmployeeRef[];
  };
}) {
  const toast = useToast();
  const readOnly = useEmployeeTabReadOnly();
  const [rows, setRows] = useState<JobHistoryRow[]>([]);
  const [reporting, setReporting] = useState<ReportingHistoryRow[]>([]);
  const [costCentres, setCostCentres] = useState<CodedRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  // Department picked in the job-change form — narrows its Sub-Department list.
  const [changeDeptId, setChangeDeptId] = useState<string>('');

  const load = useCallback(() => {
    Promise.all([
      fetch(`/api/employees/${employeeId}/lifecycle/job-history`),
      fetch('/api/masters/cost-centres?limit=500'),
    ])
      .then(async ([histRes, ccRes]) => {
        if (!histRes.ok) throw new Error('Failed to load job history');
        const hist: { data: JobHistoryRow[]; reporting: ReportingHistoryRow[] } = await histRes.json();
        const ccs = ccRes.ok ? ((await ccRes.json()) as { data: CodedRef[] }).data : [];
        return { hist, ccs };
      })
      .then(({ hist, ccs }) => {
        setRows(hist.data);
        setReporting(hist.reporting);
        setCostCentres(ccs);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load job history'))
      .finally(() => setLoading(false));
  }, [employeeId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const current = rows.find((r) => r.isCurrent) ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const codedOptions = (list: CodedRef[]) => list.map((l) => ({ label: `${l.name} (${l.code})`, value: l.id }));

  const changeFields: FieldDef[] = [
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true, defaultValue: today, helpText: 'Closes the current row the day before' },
    { name: 'changeReason', label: 'Change Reason', type: 'select', required: true, options: JOB_CHANGE_REASON_OPTIONS },
    { name: 'changeReference', label: 'Reference', type: 'text', placeholder: 'Letter / order no. (optional)', maxLength: 60 },
    { name: 'departmentId', label: 'Department', type: 'select', options: toOptions(masters.departments) },
    {
      name: 'subDepartmentId',
      label: 'Sub-Department',
      type: 'select',
      // No new department picked → the current department's sub-departments.
      options: toOptions(
        subDepartmentsForDepartment(
          masters.subDepartments,
          changeDeptId || masters.departments.find((d) => d.name === current?.department?.name)?.id
        )
      ),
    },
    { name: 'designationId', label: 'Designation', type: 'select', options: toOptions(masters.designations) },
    { name: 'gradeId', label: 'Grade', type: 'select', options: toOptions(masters.grades) },
    { name: 'levelId', label: 'Level', type: 'select', options: toOptions(masters.levels) },
    { name: 'employeeTypeId', label: 'Employee Type', type: 'select', options: toOptions(masters.employeeTypes) },
    { name: 'unitId', label: 'Branch / Unit', type: 'select', options: toOptions(masters.units) },
    { name: 'costCentreId', label: 'Cost Centre', type: 'select', options: codedOptions(costCentres) },
    { name: 'noticePeriodDays', label: 'Notice Period (days)', type: 'number', min: 0, max: 365, helpText: 'Forward-dated only; blank keeps / re-derives the current value' },
    { name: 'reportingManagerId', label: 'Reporting Manager', type: 'select', options: toReportingManagerOptions(masters.reportingManagers) },
    { name: 'secondReportingManagerId', label: 'Second Reporting Manager', type: 'select', options: toReportingManagerOptions(masters.reportingManagers) },
    { name: 'remarks', label: 'Remarks', type: 'textarea', placeholder: 'Optional' },
  ];

  const handleChange = async (values: Record<string, string | number | boolean>) => {
    // Only fields the user actually set travel; everything else is carried forward server-side.
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
      if (v === '' || v === undefined || v === null) continue;
      body[k] = v;
    }
    const res = await fetch(`/api/employees/${employeeId}/lifecycle/job-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json();
      const fieldErrors = err.details?.fieldErrors as Record<string, string[]> | undefined;
      const first = fieldErrors && Object.entries(fieldErrors).find(([, m]) => m?.length);
      throw new Error(first ? `${first[0]}: ${first[1][0]}` : (err.error ?? 'Job change failed'));
    }
    toast.success('Job change recorded.');
    setChangeDeptId('');
    load();
  };

  const period = (r: { effectiveFrom: string; effectiveTo: string | null }) => `${formatDate(r.effectiveFrom)} → ${r.effectiveTo ? formatDate(r.effectiveTo) : 'current'}`;

  return (
    <SectionCard
      title="Job History"
      icon={<SectionIcon.Briefcase />}
      action={
        readOnly ? undefined : (
          <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
            + Record Job Change
          </Button>
        )
      }
    >
      {loading ? (
        <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading...</div>
      ) : (
        <div className="space-y-6">
          <div>
            <h3 className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Current posting &amp; notice period</h3>
            <DetailGrid
              items={[
                { label: 'Branch / Unit', value: current?.unit?.name ?? '—' },
                { label: 'Cost Centre', value: current?.costCentre ? `${current.costCentre.name} (${current.costCentre.code})` : '—' },
                { label: 'Notice Period', value: current?.noticePeriodDays !== null && current?.noticePeriodDays !== undefined ? `${current.noticePeriodDays} days` : '—' },
                { label: 'Notice Source', value: current?.noticePeriodSource ?? '—' },
                { label: 'Effective From', value: current ? formatDate(current.effectiveFrom) : '—' },
                { label: 'Change Reason', value: current?.changeReason ?? '—' },
              ]}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  <th className="py-2 pr-3">Period</th>
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Designation</th>
                  <th className="py-2 pr-3">Grade / Level</th>
                  <th className="py-2 pr-3">Branch / Unit</th>
                  <th className="py-2 pr-3">Cost Centre</th>
                  <th className="py-2 pr-3">Notice</th>
                  <th className="py-2 pr-3">Reason</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr><td colSpan={8} className="py-3 text-sm" style={{ color: 'var(--text-secondary)' }}>No job history rows.</td></tr>
                )}
                {rows.map((r) => (
                  <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', opacity: r.superseded ? 0.55 : 1 }}>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {period(r)}
                      {r.isCurrent && <span className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>current</span>}
                      {r.superseded && <span className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>superseded</span>}
                    </td>
                    <td className="py-2 pr-3">{r.department?.name ?? '—'}{r.subDepartment ? ` / ${r.subDepartment.name}` : ''}</td>
                    <td className="py-2 pr-3">{r.designation?.name ?? '—'}</td>
                    <td className="py-2 pr-3">{[r.grade?.name, r.level?.name].filter(Boolean).join(' / ') || '—'}</td>
                    <td className="py-2 pr-3">{r.unit?.name ?? '—'}</td>
                    <td className="py-2 pr-3">{r.costCentre?.code ?? '—'}</td>
                    <td className="py-2 pr-3">{r.noticePeriodDays ?? '—'}{r.noticePeriodSource ? ` (${r.noticePeriodSource})` : ''}</td>
                    <td className="py-2 pr-3">{r.changeReason ?? '—'}{r.changeReference ? ` · ${r.changeReference}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {reporting.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Reporting line history</h3>
              <ul className="space-y-1 text-sm" style={{ color: 'var(--text-primary)' }}>
                {reporting.map((r) => (
                  <li key={r.id}>
                    <span className="whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>{period(r)}:</span>{' '}
                    {r.primaryManager ? `${r.primaryManager.firstName} ${r.primaryManager.lastName} (${empId(r.primaryManager)})` : 'no primary manager'}
                    {r.secondaryManager ? `; secondary ${r.secondaryManager.firstName} ${r.secondaryManager.lastName} (${empId(r.secondaryManager)})` : ''}
                    {r.changeReason ? ` — ${r.changeReason}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <FormModal
        title="Record Job Change"
        fields={changeFields}
        initialValues={{ effectiveFrom: today }}
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setChangeDeptId('');
        }}
        onFieldChange={(name, value) => {
          if (name !== 'departmentId') return;
          setChangeDeptId(String(value ?? ''));
          return { subDepartmentId: '' };
        }}
        onSubmit={handleChange}
        submitLabel="Record"
      />
    </SectionCard>
  );
}

export default function EmployeeProfilePage() {
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const employeeId = params.id;

  const [header, setHeader] = useState<ProfileHeader | null>(null);
  const [loadingHeader, setLoadingHeader] = useState(true);
  const [headerError, setHeaderError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('basic');
  const [activeTabDirty, setActiveTabDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<TabKey | null>(null);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [lifecycle, setLifecycle] = useState<LifecycleInfo | null>(null);
  const [changeStateOpen, setChangeStateOpen] = useState(false);

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && TABS.some((t) => t.key === tab)) setActiveTab(tab as TabKey);
  }, [employeeId, searchParams]);

  // Per-role tab access (Admin > Roles → Employee Master tabs): Hidden tabs leave the
  // strip, Read only tabs lose their edit controls. The server enforces both.
  const [tabLevels, setTabLevels] = useState<Record<string, PageLevel> | null>(null);
  // The whole page is view-only: its own notice (ViewOnlyNotice) already says so.
  const [pageViewOnly, setPageViewOnly] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => {
      if (cancelled) return;
      const access = me?.isSuperAdmin ? null : me?.pageAccess;
      setTabLevels(employeeTabLevels(access));
      setPageViewOnly(!!access && employeeMasterLevel(access) === 'VIEW');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const visibleTabs = useMemo(() => TABS.filter((t) => (tabLevels?.[t.key] ?? 'EDIT') !== 'NONE'), [tabLevels]);
  const shownTab: TabKey | null = visibleTabs.some((t) => t.key === activeTab) ? activeTab : (visibleTabs[0]?.key ?? null);
  const tabReadOnly = shownTab !== null && tabLevels?.[shownTab] === 'VIEW';

  const handleTabClick = useCallback(
    (key: TabKey) => {
      if (key === activeTab) return;
      if (activeTabDirty) {
        setPendingTab(key);
        return;
      }
      setActiveTabDirty(false);
      setActiveTab(key);
    },
    [activeTab, activeTabDirty]
  );

  const confirmTabSwitch = () => {
    if (pendingTab) {
      setActiveTabDirty(false);
      setActiveTab(pendingTab);
    }
    setPendingTab(null);
  };

  const [companies, setCompanies] = useState<OptionList>([]);
  const [departments, setDepartments] = useState<OptionList>([]);
  const [subDepartments, setSubDepartments] = useState<OptionList>([]);
  const [designations, setDesignations] = useState<OptionList>([]);
  const [employeeTypes, setEmployeeTypes] = useState<OptionList>([]);
  const [categories, setCategories] = useState<OptionList>([]);
  const [subCategories, setSubCategories] = useState<OptionList>([]);
  const [grades, setGrades] = useState<OptionList>([]);
  const [levels, setLevels] = useState<OptionList>([]);
  const [units, setUnits] = useState<OptionList>([]);
  const [shiftMasters, setShiftMasters] = useState<OptionList>([]);
  const [shiftRotationPlans, setShiftRotationPlans] = useState<OptionList>([]);
  const [reportingManagers, setReportingManagers] = useState<EmployeeRef[]>([]);
  const [assetMasters, setAssetMasters] = useState<OptionList>([]);
  // Assets tab: the allocation whose Photos dialog is open, and a key that
  // refetches the list after photos change (its photo count).
  const [photoAsset, setPhotoAsset] = useState<{ id: number; label: string } | null>(null);
  const [assetsRefresh, setAssetsRefresh] = useState(0);
  // Asset Masters → Allocate lands here with ?tab=assets&allocate=<asset type id>: the
  // Allocate Asset form opens filled from that type once the types and tab access are
  // known, and the parameter is dropped so a reload doesn't open it again.
  const allocateParam = Number(searchParams.get('allocate')) || 0;
  const openAllocate = useMemo(() => {
    if (!allocateParam || !tabLevels || shownTab !== 'assets' || tabReadOnly) return null;
    if (!assetMasters.some((m) => m.id === allocateParam)) return null;
    return {
      key: `${employeeId}:${allocateParam}`,
      values: { assetMasterId: allocateParam, ...assetMasterPrefill(assetMasters, allocateParam) },
    };
  }, [allocateParam, tabLevels, shownTab, tabReadOnly, assetMasters, employeeId]);
  useEffect(() => {
    if (!openAllocate) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('allocate');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [openAllocate]);
  const [projectMasters, setProjectMasters] = useState<OptionList>([]);

  useEffect(() => {
    if (!activeTabDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [activeTabDirty]);

  const fetchHeader = useCallback(() => {
    setLoadingHeader(true);
    setHeaderError(null);
    fetch(`/api/employees/${employeeId}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          setHeaderError(json.error ?? 'Failed to load employee');
          setHeader(null);
          return;
        }
        setHeader(json);
      })
      .catch(() => setHeaderError('Failed to load employee'))
      .finally(() => setLoadingHeader(false));
  }, [employeeId]);

  const fetchLifecycle = useCallback(() => {
    fetch(`/api/employees/${employeeId}/lifecycle`)
      .then(async (res) => (res.ok ? ((await res.json()) as LifecycleInfo) : null))
      .then((info) => setLifecycle(info))
      .catch(() => setLifecycle(null));
  }, [employeeId]);

  useEffect(() => {
    fetchLifecycle();
  }, [fetchLifecycle]);

  useEffect(() => {
    fetchHeader();
    Promise.all([
      fetchAllMaster('companies'),
      fetchAllMaster('departments'),
      fetchAllMaster('sub-departments'),
      fetchAllMaster('designations'),
      fetchAllMaster('employee-types'),
      fetchAllMaster('categories'),
      fetchAllMaster('grades'),
      fetchAllMaster('levels'),
      fetchAllMaster('units'),
      fetchAllMaster('shift-masters'),
      fetchAllMaster('shift-rotation-plans'),
      fetchEmployeeRefs(Number(employeeId), true),
      fetchAllMaster('asset-masters'),
      fetchAllMaster('sub-categories'),
      fetchAllMaster('projects'),
    ]).then(
      ([co, dept, subDept, desig, empType, cat, grade, level, unit, shiftM, shiftR, mgrs, assetM, subCat, projectM]) => {
        setCompanies(co);
        setDepartments(dept);
        setSubDepartments(subDept);
        setDesignations(desig);
        setEmployeeTypes(empType);
        setCategories(cat);
        setGrades(grade);
        setLevels(level);
        setUnits(unit);
        setShiftMasters(shiftM);
        setShiftRotationPlans(shiftR);
        setReportingManagers(mgrs);
        setAssetMasters(assetM);
        setSubCategories(subCat);
        setProjectMasters(projectM);
      }
    );
  }, [fetchHeader, employeeId]);

  // Function form — the Level select is narrowed to the Grade currently
  // chosen on the form, which only ProfileTabForm's own values can drive.
  const basicFields = useCallback(
    (v: FormValues) =>
      buildBasicFields(
        {
          companies, units, departments, subDepartments, designations,
          employeeTypes, categories, subCategories, grades, levels, shiftMasters, shiftRotationPlans,
          reportingManagers,
        },
        v
      ),
    [companies, units, departments, subDepartments, designations, employeeTypes, categories, subCategories, grades, levels, shiftMasters, shiftRotationPlans, reportingManagers]
  );

  const personalFields: FieldDef[] = useMemo(() => buildPersonalFields(), []);
  // Function form — Contact Details' present-address fields need to be
  // disabled/re-enabled live as "Present Same as Permanent" is toggled,
  // which only ProfileTabForm's own internal values can drive.
  const contactFields = useCallback(
    (v: Record<string, string | number | boolean | undefined>) => buildContactFields(Boolean(v.sameAsPermanent)),
    []
  );
  // Insurance slabs (e.g. 1000 / 600) from the component marked "Insurance
  // deduction" in Masters — offered once Insurance Applicable is ticked.
  const [insuranceSlabs, setInsuranceSlabs] = useState<number[]>([]);
  useEffect(() => {
    fetch('/api/masters/salary-components')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: { isInsurance?: boolean; insuranceSlabs?: string | null; type?: string; isActive?: boolean }[] } | null) => {
        const comp = (j?.data ?? []).find((c) => c.isInsurance && c.type === 'deduction' && c.isActive !== false);
        const slabs = (comp?.insuranceSlabs ?? '').split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0);
        setInsuranceSlabs(slabs);
      })
      .catch(() => setInsuranceSlabs([]));
  }, []);
  const jobProfileFields = useCallback(
    (v: Record<string, string | number | boolean | undefined>) => buildJobProfileFields(insuranceSlabs, v),
    [insuranceSlabs]
  );

  if (loadingHeader) {
    return (
      <div className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
        Loading employee profile...
      </div>
    );
  }

  const handleToggleActive = async () => {
    if (!header) return;
    setToggling(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}${header.isActive ? '' : '/reactivate'}`, {
        method: header.isActive ? 'DELETE' : 'POST',
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Action failed');
      }
      setConfirmToggle(false);
      fetchHeader();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setToggling(false);
    }
  };

  if (headerError || !header) {
    return (
      <div className="space-y-3 rounded-2xl border p-8 text-center" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <p className="text-sm font-medium" style={{ color: 'var(--color-danger)' }}>
          {headerError ?? 'Employee not found'}
        </p>
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" onClick={fetchHeader}>
            Retry
          </Button>
          <Link href="/employees">
            <Button variant="primary" type="button">
              Back to Employee Master
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const siblingName = (s: SiblingRef) => `${s.firstName} ${s.lastName}`;
  const siblingCode = (s: SiblingRef) => empId(s) || '—';

  return (
    <div className="space-y-4">
      {/* Page title */}
      <div className="flex items-center gap-3">
        <Link
          href="/employees"
          aria-label="Back to Employee Master"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg transition hover:opacity-70"
          style={{ color: 'var(--text-primary)' }}
        >
          <Icon name="chevron" size={20} style={{ transform: 'rotate(180deg)' }} />
        </Link>
        <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
          Employees · Profile
        </p>
      </div>

      {/* Profile header */}
      <div className="rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <div className="flex flex-wrap items-center gap-5">
          <EmployeeAvatarUpload
            employeeId={header.id}
            firstName={header.firstName}
            lastName={header.lastName}
            photoPath={header.profilePhotoPath}
            size={88}
            onChanged={(profilePhotoPath) => setHeader((h) => (h ? { ...h, profilePhotoPath } : h))}
          />
          <div className="min-w-[240px] flex-1 space-y-2">
            <h1 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              {header.title ? `${header.title} ` : ''}
              {header.firstName} {header.lastName}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded-md px-2 py-0.5 text-xs font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
              >
                {EMP_ID_LABEL} {empId(header) || '—'}
              </span>
              <StatusPill status={header.status} />
              <LifecycleBadge state={lifecycle?.state ?? header.lifecycleState} />
              {!header.isActive && (
                <StatusBadge tone="danger">Inactive</StatusBadge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" style={{ color: 'var(--text-primary)' }}>
              <span className="inline-flex items-center gap-1.5">
                <span style={{ color: 'var(--text-muted)' }}><SectionIcon.Briefcase /></span>
                {header.department?.name ?? '—'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span style={{ color: 'var(--text-muted)' }}><SectionIcon.User /></span>
                {header.designation?.name ?? '—'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span style={{ color: 'var(--text-muted)' }}>
                  <Icon name="calendar" size={16} />
                </span>
                Joined On {formatDate(header.joinDate)}
              </span>
              {header.confirmationDate && (
                <span className="inline-flex items-center gap-1.5">
                  <span style={{ color: 'var(--text-muted)' }}><SectionIcon.Shield /></span>
                  Confirmed {formatDate(header.confirmationDate)}
                </span>
              )}
            </div>
          </div>

          {/* Right column: prev/next navigator + secondary actions */}
          <div className="flex flex-col items-end gap-2">
            <div
              className="flex items-stretch rounded-xl border"
              style={{ borderColor: 'var(--primary-light)', backgroundColor: 'var(--primary-light)' }}
            >
              <SiblingNav
                direction="prev"
                label="Previous Employee"
                sibling={header.prev}
                code={header.prev ? siblingCode(header.prev) : undefined}
                name={header.prev ? siblingName(header.prev) : undefined}
              />
              <div className="my-3 w-px" style={{ backgroundColor: 'var(--border-main)' }} />
              <SiblingNav
                direction="next"
                label="Next Employee"
                sibling={header.next}
                code={header.next ? siblingCode(header.next) : undefined}
                name={header.next ? siblingName(header.next) : undefined}
              />
            </div>
            <div className="flex items-center gap-2">
              {lifecycle && lifecycle.allowedTargets.length > 0 && (
                <Button variant="secondary" size="sm" onClick={() => setChangeStateOpen(true)}>
                  Change State
                </Button>
              )}
              {header.confirmationDate && (
                <PreviewButton
                  source={`/api/employees/${employeeId}/confirmation/letter`}
                  title="Confirmation Letter"
                  fileName={`confirmation-letter-${employeeId}.pdf`}
                />
              )}
              {header.confirmationDate && (
                <a href={`/api/employees/${employeeId}/confirmation/letter`}>
                  <Button variant="secondary" size="sm" type="button">
                    Confirmation Letter
                  </Button>
                </a>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmToggle(true)}
                style={header.isActive ? { color: 'var(--color-danger)', borderColor: 'var(--color-danger)' } : undefined}
              >
                {header.isActive ? 'Deactivate' : 'Reactivate'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        title={header.isActive ? 'Deactivate Employee' : 'Reactivate Employee'}
        message={
          header.isActive
            ? `Deactivate ${header.firstName} ${header.lastName}? They will be marked inactive; all their data is preserved and this can be reversed at any time.`
            : `Reactivate ${header.firstName} ${header.lastName}?`
        }
        isOpen={confirmToggle}
        onConfirm={handleToggleActive}
        onClose={() => setConfirmToggle(false)}
        confirmLabel={toggling ? 'Working...' : header.isActive ? 'Deactivate' : 'Reactivate'}
      />

      <ConfirmDialog
        title="Discard unsaved changes?"
        message="You have unsaved changes on this tab. Switching tabs discards them."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        isOpen={pendingTab !== null}
        onConfirm={confirmTabSwitch}
        onClose={() => setPendingTab(null)}
      />

      <LifecycleChangeModal
        employeeId={employeeId}
        lifecycle={lifecycle}
        isOpen={changeStateOpen}
        onClose={() => setChangeStateOpen(false)}
        onChanged={() => {
          fetchLifecycle();
          fetchHeader();
        }}
      />

      {/* Tab strip */}
      <div className="overflow-x-auto rounded-2xl border p-2" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <Tabs tabs={visibleTabs.map((t) => ({ key: t.key, label: tabLevels?.[t.key] === 'VIEW' && !pageViewOnly ? `${t.label} (read only)` : t.label }))} active={shownTab ?? activeTab} onChange={handleTabClick} variant="underline" />
      </div>

      {/* Tab content — only once the role's tab levels are known, so a Hidden tab never loads. */}
      {tabLevels && visibleTabs.length === 0 && (
        <p className="rounded-2xl border p-6 text-center text-sm" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
          Your role has no tabs open on an employee profile.
        </p>
      )}
      {tabLevels && tabReadOnly && !pageViewOnly && (
        <p className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium" style={{ backgroundColor: 'var(--color-info-bg, var(--bg-subtle))', color: 'var(--color-info-text, var(--text-secondary))' }}>
          <Lock size={14} aria-hidden /> Read only. Your role can view this tab but not change it.
        </p>
      )}
      {tabLevels && (
      <EmployeeTabReadOnlyContext.Provider value={tabReadOnly}>
      {shownTab === 'basic' && (
        <ProfileTabForm
          key={activeTab}
          title="Basic Details"
          icon={<SectionIcon.IdCard />}
          fetchUrl={`/api/employees/${employeeId}/basic`}
          saveUrl={`/api/employees/${employeeId}/basic`}
          fields={basicFields}
          onSaved={fetchHeader}
          onDirtyChange={setActiveTabDirty}
        />
      )}
      {shownTab === 'personal' && (
        <div className="space-y-4">
          <ProfileTabForm
            key="personal"
            title="Personal Details"
            icon={<SectionIcon.User />}
            fetchUrl={`/api/employees/${employeeId}/personal`}
            saveUrl={`/api/employees/${employeeId}/personal`}
            fields={personalFields}
            onDirtyChange={setActiveTabDirty}
          />
          <ProfileTabForm
            key="contact"
            title="Contact Details"
            icon={<SectionIcon.Phone />}
            fetchUrl={`/api/employees/${employeeId}/contact`}
            saveUrl={`/api/employees/${employeeId}/contact`}
            fields={contactFields}
            onDirtyChange={setActiveTabDirty}
          />
          <RepeatableListTab<EmergencyContactRow>
            apiBasePath={`/api/employees/${employeeId}/emergency-contacts`}
            title="Emergency Contacts"
            icon={<SectionIcon.Phone />}
            addLabel="+ Add Emergency Contact"
            fields={buildEmergencyContactFields()}
            emptyMessage="No emergency contacts yet."
            rowLabel={(r) => `${r.contactName} (${r.relationship})`}
            columns={[
              { key: 'contactName', label: 'Name' },
              { key: 'relationship', label: 'Relationship' },
              { key: 'mobile', label: 'Phone Number', render: (r) => r.mobile ?? '—' },
              {
                key: 'isPrimary',
                label: 'Primary',
                render: (r) => (r.isPrimary ? <span style={{ color: 'var(--primary)' }}>Primary</span> : '—'),
              },
            ]}
          />
        </div>
      )}
      {shownTab === 'job_profile' && (
        <div className="space-y-4">
          <ProfileTabForm
            key={activeTab}
            title="Job Profile"
            icon={<SectionIcon.Briefcase />}
            fetchUrl={`/api/employees/${employeeId}/job-profile`}
            saveUrl={`/api/employees/${employeeId}/job-profile`}
            fields={jobProfileFields}
            onDirtyChange={setActiveTabDirty}
          />
          <JobHistorySection
            employeeId={employeeId}
            masters={{ departments, subDepartments, designations, grades, levels, employeeTypes, categories, units, reportingManagers }}
          />
          <EmployeeAttendanceSites employeeId={employeeId} />
        </div>
      )}
      {shownTab === 'salary' && (
        <div className="space-y-4">
          <EmployeeSalaryDetails employeeId={employeeId} onDirtyChange={setActiveTabDirty} />
          <PreJoiningNegotiation employeeId={employeeId} />
        </div>
      )}
      {shownTab === 'education' && (
        <div className="space-y-4">
          <RepeatableListTab<EducationRow>
            apiBasePath={`/api/employees/${employeeId}/education`}
            title="Education"
            icon={<SectionIcon.GraduationCap />}
            addLabel="+ Add Education"
            fields={buildEducationFields()}
            emptyMessage="No education records yet."
            rowLabel={(r) => `${r.qualification}${r.institution ? `, ${r.institution}` : ''}`}
            columns={[
              { key: 'qualification', label: 'Qualification' },
              { key: 'institution', label: 'Institution', render: (r) => r.institution ?? '—' },
              { key: 'university', label: 'University', render: (r) => r.university ?? '—' },
              { key: 'yearOfPassing', label: 'Year', render: (r) => r.yearOfPassing ?? '—' },
              { key: 'percentage', label: '%', render: (r) => r.percentage ?? '—' },
            ]}
          />
          <RepeatableListTab<ExperienceRow>
            apiBasePath={`/api/employees/${employeeId}/experience`}
            title="Experience"
            icon={<SectionIcon.Briefcase />}
            addLabel="+ Add Experience"
            fields={buildExperienceFields()}
            emptyMessage="No experience records yet."
            rowLabel={(r) => `${r.designation} at ${r.companyName}`}
            columns={[
              { key: 'companyName', label: 'Company' },
              { key: 'designation', label: 'Designation' },
              { key: 'fromDate', label: 'From', render: (r) => formatDate(r.fromDate) },
              { key: 'toDate', label: 'To', render: (r) => (r.toDate ? formatDate(r.toDate) : 'Current') },
              { key: 'lastDrawnSalary', label: 'Last Drawn Salary', render: (r) => r.lastDrawnSalary ?? '—' },
            ]}
          />
        </div>
      )}
      {shownTab === 'passport' && (
        <ProfileTabForm
          key={activeTab}
          title="Passport"
          icon={<SectionIcon.Passport />}
          fetchUrl={`/api/employees/${employeeId}/passport`}
          saveUrl={`/api/employees/${employeeId}/passport`}
          fields={buildPassportFields()}
          onDirtyChange={setActiveTabDirty}
        />
      )}
      {shownTab === 'dependents' && (
        <RepeatableListTab<DependentRow>
          apiBasePath={`/api/employees/${employeeId}/dependents`}
          title="Dependents"
          icon={<SectionIcon.Users />}
          addLabel="+ Add Dependent"
          fields={buildDependentFields()}
          emptyMessage="No dependents added yet."
          rowLabel={(r) => `${r.name} (${r.relationship})`}
          columns={[
            { key: 'name', label: 'Name' },
            { key: 'relationship', label: 'Relationship' },
            { key: 'dateOfBirth', label: 'Date of Birth', render: (r) => formatDate(r.dateOfBirth) },
            { key: 'isDependent', label: 'Is Dependent', render: (r) => (r.isDependent ? 'Yes' : 'No') },
          ]}
        />
      )}
      {shownTab === 'benefits' && (
        <EmployeeBenefitsTab employeeId={employeeId} onDirtyChange={setActiveTabDirty} />
      )}
      {shownTab === 'skills' && <EmployeeSkillLevelsCard employeeId={employeeId} />}
      {shownTab === 'skills' && (
        <RepeatableListTab<SkillRow>
          apiBasePath={`/api/employees/${employeeId}/skills`}
          title="Skill Matrix"
          icon={<SectionIcon.Award />}
          addLabel="+ Add Skill"
          fields={buildSkillFields()}
          emptyMessage="No skills recorded yet."
          rowLabel={(r) => r.skillName}
          columns={[
            { key: 'skillName', label: 'Skill / Machine / Operation' },
            { key: 'skillCategory', label: 'Category', render: (r) => r.skillCategory ?? '—' },
            { key: 'proficiencyLevel', label: 'Proficiency', render: (r) => r.proficiencyLevel ?? '—' },
            { key: 'certified', label: 'Certified', render: (r) => (r.certified ? 'Yes' : 'No') },
            { key: 'expiryDate', label: 'Expiry', render: (r) => (r.expiryDate ? r.expiryDate.slice(0, 10) : '—') },
          ]}
        />
      )}
      {shownTab === 'assets' && (
        <>
        <RepeatableListTab<AssetRow>
          apiBasePath={`/api/employees/${employeeId}/assets`}
          refreshKey={assetsRefresh}
          title="Assets"
          icon={<SectionIcon.Laptop />}
          addLabel="+ Allocate Asset"
          fields={buildAssetFields(assetMasters)}
          onFieldChange={(name, value) => (name === 'assetMasterId' ? assetMasterPrefill(assetMasters, value) : undefined)}
          openAddWith={openAllocate}
          emptyMessage="No assets allocated yet."
          rowLabel={(r) => `${r.assetTypeName}${r.serialNumber ? ` (${r.serialNumber})` : ''}`}
          toFormValues={(r) => ({
            assetMasterId: r.assetMasterId,
            serialNumber: r.serialNumber ?? undefined,
            make: r.make ?? undefined,
            model: r.model ?? undefined,
            ram: r.ram ?? undefined,
            rom: r.rom ?? undefined,
            os: r.os ?? undefined,
            ipAddress: r.ipAddress ?? undefined,
            assetValue: r.assetValue ?? undefined,
            allocatedDate: r.allocatedDate.slice(0, 10),
            expectedReturnDate: r.expectedReturnDate ? r.expectedReturnDate.slice(0, 10) : undefined,
            returnedDate: r.returnedDate ? r.returnedDate.slice(0, 10) : undefined,
            notes: r.notes ?? undefined,
          })}
          columns={[
            { key: 'assetTypeName', label: 'Asset Type' },
            { key: 'serialNumber', label: 'Serial Number', render: (r) => r.serialNumber || '—' },
            { key: 'model', label: 'Make / Model', render: (r) => [r.make, r.model].filter(Boolean).join(' ') || '—' },
            { key: 'ram', label: 'RAM / ROM', render: (r) => [r.ram, r.rom].filter(Boolean).join(' / ') || '—' },
            { key: 'os', label: 'OS', render: (r) => r.os || '—' },
            { key: 'ipAddress', label: 'IP Address', render: (r) => r.ipAddress || '—' },
            { key: 'allocatedDate', label: 'Issue Date', render: (r) => r.allocatedDate.slice(0, 10) },
            {
              key: 'photoCount',
              label: 'Photos',
              render: (r) =>
                r.photoCount === 0 && tabReadOnly ? (
                  '—'
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhotoAsset({ id: r.id, label: `${r.assetTypeName}${r.serialNumber ? ` (${r.serialNumber})` : ''}` });
                    }}
                    className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
                    style={{ color: 'var(--primary)' }}
                    title={r.photoCount > 0 ? 'View photos' : 'Add photos (optional)'}
                  >
                    <Camera size={14} />
                    {r.photoCount > 0 ? r.photoCount : 'Add'}
                  </button>
                ),
            },
            {
              key: 'returnedDate',
              label: 'Status',
              render: (r) =>
                r.returnedDate ? (
                  `Returned ${r.returnedDate.slice(0, 10)}`
                ) : (
                  <span style={{ color: 'var(--primary)' }}>Active</span>
                ),
            },
          ]}
        />
        <AssetPhotosDialog
          key={photoAsset?.id ?? 'closed'}
          employeeId={employeeId}
          asset={photoAsset}
          readOnly={tabReadOnly}
          onClose={() => setPhotoAsset(null)}
          onChanged={() => setAssetsRefresh((k) => k + 1)}
        />
        </>
      )}
      {shownTab === 'projects' && (
        <RepeatableListTab<ProjectAssignmentRow>
          apiBasePath={`/api/employees/${employeeId}/projects`}
          title="Projects"
          icon={<SectionIcon.Briefcase />}
          addLabel="+ Assign to Project"
          fields={buildProjectAssignmentFields(projectMasters, ASSIGNMENT_DETAIL_FIELDS)}
          emptyMessage="Not assigned to any project yet. Assignments can also be made from Masters → Projects."
          rowLabel={(r) => `${r.projectName} (${formatPercent(r.contributionPercent)})`}
          deleteConfirmMessage="The assignment is removed from this profile and from the project in Masters. This cannot be undone."
          toFormValues={(r) => ({
            projectId: r.projectId,
            contributionPercent: r.contributionPercent,
            batchName: r.batchName ?? '',
            effectiveFrom: r.effectiveFrom,
            effectiveTo: r.effectiveTo ?? '',
            remarks: r.remarks ?? '',
          })}
          columns={[
            {
              key: 'project',
              label: 'Project',
              render: (r) => (
                <div className="min-w-0">
                  <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.projectName}</p>
                  <p className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>{r.projectCode}</p>
                </div>
              ),
            },
            { key: 'clientName', label: 'Client', render: (r) => r.clientName ?? '—' },
            { key: 'batchName', label: 'Batch', render: (r) => r.batchName ?? '—' },
            { key: 'contributionPercent', label: 'Contribution', numeric: true, render: (r) => formatPercent(r.contributionPercent) },
            { key: 'effectiveFrom', label: 'From' },
            { key: 'effectiveTo', label: 'To', render: (r) => r.effectiveTo ?? '—' },
            {
              key: 'status',
              label: 'Status',
              render: (r) => (
                <StatusBadge tone={ASSIGNMENT_STATUS_TONE[r.status]} dot size="xs">
                  {ASSIGNMENT_STATUS_LABEL[r.status]}
                </StatusBadge>
              ),
            },
          ]}
        />
      )}
      {shownTab === 'kyc' && (
        <div className="space-y-4">
          <ProfileTabForm
            key={activeTab}
            title="KYC & Statutory"
            icon={<SectionIcon.Shield />}
            fetchUrl={`/api/employees/${employeeId}/kyc`}
            saveUrl={`/api/employees/${employeeId}/kyc`}
            fields={buildKycFields()}
            onDirtyChange={setActiveTabDirty}
          />
          <KycRevealPanel employeeId={employeeId} />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Identity file scans (Aadhaar, PAN, passport) should be uploaded on the Documents tab. This tab keeps the numbers on file.
          </p>
        </div>
      )}
      {shownTab === 'documents' && header && (
        <div className="space-y-4">
          <EmployeeDocumentsTab
            employeeId={employeeId}
            employeeLabel={`${empId(header)} — ${header.firstName} ${header.lastName}`}
          />
          <EmployeeAcknowledgements employeeId={employeeId} />
        </div>
      )}
      {shownTab === 'kra' && <EmployeeKraTab employeeId={employeeId} />}
      {shownTab === 'activity' && <EmployeeActivityTab employeeId={employeeId} />}
      {shownTab === 'training' && <EmployeeTrainingTab employeeId={employeeId} />}
      </EmployeeTabReadOnlyContext.Provider>
      )}
    </div>
  );
}

/** One half of the "Previous / Next Employee" navigator in the profile header. */
function SiblingNav({
  direction,
  label,
  sibling,
  code,
  name,
}: {
  direction: 'prev' | 'next';
  label: string;
  sibling: SiblingRef | null;
  code?: string;
  name?: string;
}) {
  const arrow = (
    <span
      className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border"
      style={{ borderColor: 'var(--primary)', color: 'var(--primary)', opacity: sibling ? 1 : 0.4 }}
    >
      <Icon name="chevron" size={16} style={{ transform: direction === 'prev' ? 'rotate(180deg)' : undefined }} />
    </span>
  );
  const text = (
    <span className="min-w-[120px]">
      <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{code ?? '—'}</span>
      <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{name ?? 'None'}</span>
    </span>
  );
  const inner = direction === 'prev' ? <>{arrow}{text}</> : <>{text}{arrow}</>;
  const cls = `flex items-center gap-3 px-4 py-3 ${direction === 'next' ? 'text-right' : ''}`;

  if (!sibling) {
    return <div className={cls} aria-disabled="true">{inner}</div>;
  }
  return (
    <Link href={`/employees/${sibling.id}`} className={`${cls} rounded-xl transition hover:opacity-80`}>
      {inner}
    </Link>
  );
}
