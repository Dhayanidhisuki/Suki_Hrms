/**
 * Add Employee — captures just Basic Details, the minimum needed to create
 * the Employee + current JobInfo row. Every other tab (Personal, Contact,
 * Job Profile, Salary, CTC, Assets, KYC, Education, ...) is a child record
 * that needs a real employee id to save against, so it isn't reachable until
 * the employee exists — "Create & Continue" redirects straight to the full
 * profile (src/app/employees/[id]/page.tsx) where every tab is live.
 *
 * Presented as a 5-step wizard purely for readability on a ~27-field form —
 * the field set and submit behavior are unchanged from the single-page
 * version, this only splits the same fields into smaller screens:
 *   1. Basic Details      — who: name, identifiers, company/unit
 *   2. Organization       — department/designation/type/category/grade/level
 *   3. Role & Team        — production line, role, team, reporting manager
 *   4. Employment Terms   — status, dates, probation, shift
 *   5. Benefits           — benefit components the employee is eligible for
 *
 * Unsaved-data protection: Cancel asks before discarding once anything has
 * been entered, and the browser's own "leave page?" prompt is armed while
 * the form is dirty (disarmed after a successful save).
 */

'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, ConfirmDialog, Field, PageHeader, SectionCard, Stepper, useToast, type FieldDef, type StepDef } from '@/components/ui';
import {
  buildBasicFields,
  departmentCostCentreId,
  fetchAllMaster,
  fetchCostCentres,
  fetchEmployeeRefs,
  applyEmployeeFieldChange,
  type OptionList,
  type EmployeeRef,
} from '@/lib/employee-form-fields';

// Same fields buildBasicFields always returned — just grouped into smaller
// screens. Keeping the split as name lists (rather than editing
// employee-form-fields.ts) means the profile page's Basic tab, which uses
// the same buildBasicFields() and needs every field on one screen, is
// untouched.
const WIZARD_STEPS: { key: string; label: string; short: string; fieldNames: string[] }[] = [
  {
    key: 'basic',
    label: 'Basic Details',
    short: 'Basic',
    fieldNames: ['title', 'firstName', 'lastName', 'fatherName', 'oldEmployeeCode', 'companyId', 'unitId'],
  },
  {
    key: 'organization',
    label: 'Organization',
    short: 'Org',
    fieldNames: ['departmentId', 'subDepartmentId', 'costCentreId', 'designationId', 'employeeTypeId', 'categoryId', 'subCategory', 'gradeId', 'levelId'],
  },
  {
    key: 'role',
    label: 'Role & Team',
    short: 'Role',
    fieldNames: ['productionLine', 'additionalRole', 'teamGroup', 'reportingManagerId', 'secondReportingManagerId'],
  },
  {
    key: 'terms',
    label: 'Employment Terms',
    short: 'Terms',
    fieldNames: ['status', 'joinDate', 'probationPeriodMonths', 'probationEndDate', 'confirmationDate', 'shiftAssignmentType', 'shiftMasterId', 'shiftRotationPlanId'],
  },
  {
    key: 'benefits',
    label: 'Benefits',
    short: 'Benefits',
    fieldNames: [],
  },
];

/** Values the form starts with — anything beyond these counts as "entered". */
// Pre-filled by the form itself, not typed by the user — never "unsaved changes".
const DEFAULT_KEYS = new Set(['status', 'companyId']);

export default function NewEmployeePage() {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string | number | boolean | undefined>>({
    status: 'active',
  });
  const suggestedEmpId = useRef<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pendingFocus = useRef<string | null>(null);
  // Set right before the post-save redirect so beforeunload doesn't fire on it.
  const savedRef = useRef(false);

  const [deviceUserId, setDeviceUserId] = useState('');
  const [biometricLookupLoading, setBiometricLookupLoading] = useState(false);
  const [biometricLookupError, setBiometricLookupError] = useState<string | null>(null);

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
  const [costCentres, setCostCentres] = useState<OptionList>([]);
  // The cost centre the department filled in; one picked by hand is never replaced.
  const suggestedCostCentre = useRef<number | undefined>(undefined);
  const [shiftMasters, setShiftMasters] = useState<OptionList>([]);
  const [shiftRotationPlans, setShiftRotationPlans] = useState<OptionList>([]);
  const [reportingManagers, setReportingManagers] = useState<EmployeeRef[]>([]);

  // Benefits available for selection (BenefitRateByEmployeeType rows for the chosen company)
  interface BenefitOption { id: number; code: string; name: string; employeeType: string; amount: number; }
  const [benefitOptions, setBenefitOptions] = useState<BenefitOption[]>([]);
  const [selectedBenefitIds, setSelectedBenefitIds] = useState<number[]>([]);

  useEffect(() => {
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
      fetchEmployeeRefs(undefined, true),
      fetchAllMaster('sub-categories'),
      fetchCostCentres(),
    ]).then(([co, dept, subDept, desig, empType, cat, grade, level, unit, shiftM, shiftR, mgrs, subCat, cc]) => {
      setCostCentres(cc);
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
      setSubCategories(subCat);

      // Default to the only company when there's exactly one (common case).
      if (co.length === 1) {
        setValues((v) => ({ ...v, companyId: co[0].id }));
      }
    });

    // Masters > Employee ID: fill in the next Emp ID. Only while the box is still
    // empty — one imported from the device, or typed by hand, always wins.
    fetch('/api/masters/employee-code-policy')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { empId?: { auto: boolean; nextEmpId: string } } | null) => {
        if (!json?.empId?.auto) return;
        suggestedEmpId.current = json.empId.nextEmpId;
        setValues((v) => (v.oldEmployeeCode ? v : { ...v, oldEmployeeCode: json.empId!.nextEmpId }));
      })
      .catch(() => {});

    // Fetch benefit components for the checkbox list
    fetch('/api/masters/benefit-rates?limit=500')
      .then((r) => r.json())
      .then((json: { data: Array<{ id: number; code: string; name: string; employeeType: { name: string } | null; amount: number; isActive: boolean }> }) => {
        setBenefitOptions(
          json.data
            .filter((b) => b.isActive)
            .map((b) => ({ id: b.id, code: b.code, name: b.name, employeeType: b.employeeType?.name ?? 'All', amount: Number(b.amount) }))
        );
      })
      .catch(() => { /* optional */ });
  }, []);

  // Sanctioned-headcount guard: warn (don't block) when the picked department
  // or sub-department is already at/over its sanctioned strength. The master
  // list APIs already return currentHeadcount + sanctionedHeadcount on every
  // row — OptionList just doesn't type the extra fields.
  const headcountWarnings = useMemo(() => {
    const warns: string[] = [];
    const check = (list: OptionList, id: unknown, label: string) => {
      const row = list.find((o) => o.id === Number(id)) as (OptionList[number] & { sanctionedHeadcount?: number | null; currentHeadcount?: number }) | undefined;
      if (row && row.sanctionedHeadcount != null && (row.currentHeadcount ?? 0) >= row.sanctionedHeadcount) {
        warns.push(`${label} "${row.name}" is already at sanctioned strength (${row.currentHeadcount ?? 0}/${row.sanctionedHeadcount}) — adding this employee exceeds the approved headcount.`);
      }
    };
    if (values.departmentId) check(departments, values.departmentId, 'Department');
    if (values.subDepartmentId) check(subDepartments, values.subDepartmentId, 'Sub-department');
    return warns;
  }, [departments, subDepartments, values.departmentId, values.subDepartmentId]);

  // `values` is passed so the Level select narrows to the chosen Grade.
  const basicFields: FieldDef[] = useMemo(
    () =>
      buildBasicFields(
        {
          companies, units, departments, subDepartments, designations,
          employeeTypes, categories, subCategories, grades, levels, shiftMasters, shiftRotationPlans,
          reportingManagers,
          // No cost centres in this company yet: no empty field to puzzle over.
          costCentres: costCentres.length > 0 ? costCentres : undefined,
        },
        values
      ),
    [companies, units, departments, subDepartments, designations, employeeTypes, categories, subCategories, grades, levels, shiftMasters, shiftRotationPlans, reportingManagers, costCentres, values]
  );

  const fieldsByStep: FieldDef[][] = useMemo(
    () => WIZARD_STEPS.map((step) => basicFields.filter((f) => step.fieldNames.includes(f.name))),
    [basicFields]
  );

  const stepHasError = (i: number) => fieldsByStep[i].some((f) => Boolean(errors[f.name]));

  const steps: StepDef[] = WIZARD_STEPS.map((step, i) => ({
    key: step.key,
    label: step.label,
    short: step.short,
    // No badge on a step with no form fields (Benefits) — "0" reads as "nothing here".
    count: fieldsByStep[i].length > 0 ? fieldsByStep[i].length : undefined,
    hasError: stepHasError(i),
  }));

  const currentStep = WIZARD_STEPS[stepIndex];
  const currentFields = fieldsByStep[stepIndex] ?? [];
  const isLastStep = stepIndex === WIZARD_STEPS.length - 1;

  // "Entered anything?" — drives the Cancel prompt and the browser leave warning.
  const isDirty =
    Object.entries(values).some(([k, v]) => !DEFAULT_KEYS.has(k) && v !== undefined && v !== '' && v !== false) ||
    selectedBenefitIds.length > 0 ||
    deviceUserId.trim() !== '';

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (savedRef.current) return;
      e.preventDefault();
      // Required for the prompt in older browsers; the text itself isn't shown by modern ones.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Live-recomputes the displayed Probation End Date as Date of Joining /
  // Probation Period change — a no-op for every other field on this tab.
  const handleChange = (name: string, value: string | number | boolean) => {
    const fillCostCentre = name === 'departmentId' && (!values.costCentreId || values.costCentreId === suggestedCostCentre.current);
    const costCentreId = fillCostCentre ? departmentCostCentreId(costCentres, value) : undefined;
    if (fillCostCentre) suggestedCostCentre.current = costCentreId;
    setValues((v) => ({ ...applyEmployeeFieldChange(v, name, value), ...(fillCostCentre ? { costCentreId } : {}) }));
    setErrors((prev) => (prev[name] ? { ...prev, [name]: '' } : prev));
  };

  const importFromBiometric = async () => {
    const userid = deviceUserId.trim();
    if (!userid) return;
    setBiometricLookupLoading(true);
    setBiometricLookupError(null);
    try {
      const res = await fetch(`/api/biometric/lookup-user?userid=${encodeURIComponent(userid)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Lookup failed');

      const [firstName, ...rest] = String(data.username ?? '').trim().split(/\s+/);
      setValues((v) => ({
        ...v,
        oldEmployeeCode: data.userid,
        ...(firstName ? { firstName } : {}),
        ...(rest.length > 0 ? { lastName: rest.join(' ') } : {}),
      }));
    } catch (err) {
      setBiometricLookupError(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setBiometricLookupLoading(false);
    }
  };

  // Validation rule unchanged: required, not disabled, and empty.
  const missingRequired = (fields: FieldDef[]) =>
    fields.filter((f) => f.required && !f.disabled && !values[f.name]);

  const focusField = useCallback((name: string) => {
    fieldRefs.current[name]?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  }, []);

  // Focus after a step switch has rendered the field.
  useEffect(() => {
    if (!pendingFocus.current) return;
    const name = pendingFocus.current;
    pendingFocus.current = null;
    focusField(name);
  }, [stepIndex, focusField]);

  /** Marks the missing fields inline, jumps to the first step that has one, focuses it. */
  const reportMissing = (missing: FieldDef[]) => {
    const next: Record<string, string> = {};
    for (const f of missing) next[f.name] = `${f.label} is required`;
    setErrors((prev) => ({ ...prev, ...next }));
    toast.warning(`Please fill in: ${missing.map((f) => f.label).join(', ')}`);
    const firstStep = WIZARD_STEPS.findIndex((s) => missing.some((f) => s.fieldNames.includes(f.name)));
    const first = missing.find((f) => WIZARD_STEPS[firstStep].fieldNames.includes(f.name))!;
    if (firstStep !== stepIndex) {
      pendingFocus.current = first.name;
      setStepIndex(firstStep);
    } else {
      focusField(first.name);
    }
  };

  const goNext = () => {
    const missing = missingRequired(currentFields);
    if (missing.length > 0) {
      reportMissing(missing);
      return;
    }
    // Sanctioned-headcount gate: the org step can't be left while a picked
    // department/sub-department is already at its approved strength.
    if (currentStep.key === 'organization' && headcountWarnings.length > 0) {
      toast.error(headcountWarnings[0]);
      return;
    }
    setStepIndex((i) => Math.min(i + 1, WIZARD_STEPS.length - 1));
  };

  const goBack = () => {
    setStepIndex((i) => Math.max(i - 1, 0));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Every step, not just the last one — an earlier step's field can have
    // been cleared after it was passed.
    const missing = missingRequired(fieldsByStep.flat());
    if (missing.length > 0) {
      reportMissing(missing);
      return;
    }

    // Same gate on submit — the warning text was already shown on the Org
    // step; this stops anyone who reached the last step before picking a
    // full department, then went back and picked one.
    if (headcountWarnings.length > 0) {
      toast.error(headcountWarnings[0]);
      pendingFocus.current = 'departmentId';
      setStepIndex(WIZARD_STEPS.findIndex((s) => s.key === 'organization'));
      return;
    }

    setSubmitting(true);

    try {
      // The suggested Emp ID is left to the server, which allocates the next free one.
      const untouched = suggestedEmpId.current !== null && values.oldEmployeeCode === suggestedEmpId.current;
      const payload = { ...values, oldEmployeeCode: untouched ? undefined : values.oldEmployeeCode, benefitRateIds: selectedBenefitIds };
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to create employee');
      }
      const created = await res.json();
      savedRef.current = true;
      toast.success('Employee created successfully.');
      router.push(`/employees/${created.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create employee');
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = () => {
    if (isDirty) setConfirmDiscard(true);
    else router.push('/employees');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <PageHeader
        eyebrow="Employees · Profile"
        title="Add Employee"
        description="Just the essentials to create the record — Personal, Contact, Job Profile, Salary, CTC, Assets, KYC and every other tab open up on the profile page right after this."
        actions={
          <>
            <Button variant="secondary" type="button" onClick={cancel}>
              Cancel
            </Button>
            {stepIndex > 0 && (
              <Button variant="secondary" type="button" onClick={goBack}>
                Back
              </Button>
            )}
            {isLastStep ? (
              <Button variant="primary" type="submit" loading={submitting}>
                {submitting ? 'Creating...' : 'Create & Continue'}
              </Button>
            ) : (
              <Button variant="primary" type="button" onClick={goNext}>
                Next
              </Button>
            )}
          </>
        }
      />

      <SectionCard>
        <Stepper steps={steps} activeKey={currentStep.key} completedKeys={WIZARD_STEPS.slice(0, stepIndex).map((s) => s.key)} />
      </SectionCard>

      <SectionCard title={currentStep.label}>
        <div className="space-y-4">
          {currentStep.key === 'basic' && (
            <div
              className="flex flex-wrap items-end gap-2 rounded-xl border p-3"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  Import from Biometric (Device ID)
                </span>
                <input
                  type="text"
                  value={deviceUserId}
                  onChange={(e) => setDeviceUserId(e.target.value)}
                  placeholder="e.g. 105"
                  className="form-control"
                />
              </label>
              <Button
                variant="secondary"
                type="button"
                onClick={importFromBiometric}
                disabled={!deviceUserId.trim() || biometricLookupLoading}
                loading={biometricLookupLoading}
              >
                Fetch name from device
              </Button>
              {biometricLookupError && (
                <span className="form-error mt-0 self-center">{biometricLookupError}</span>
              )}
            </div>
          )}

          {currentStep.key === 'organization' && headcountWarnings.length > 0 && (
            <div
              className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm"
              role="alert"
              style={{ borderColor: 'var(--color-warning, #d97706)', backgroundColor: 'var(--color-warning-bg, #fffbeb)', color: 'var(--color-warning, #92400e)' }}
            >
              <span aria-hidden className="mt-0.5">⚠</span>
              <div className="space-y-1">
                {headcountWarnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {currentFields.map((f) => (
              <div
                key={f.name}
                ref={(el) => {
                  fieldRefs.current[f.name] = el;
                }}
              >
                <Field def={f} value={values[f.name]} error={errors[f.name]} onChange={(v) => handleChange(f.name, v)} />
              </div>
            ))}
          </div>

          {currentStep.key === 'benefits' && (
            <div>
              <p className="mb-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                Select the benefits this employee is eligible for. These are configured in Masters → Benefit Components.
              </p>
              {benefitOptions.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No benefit components configured yet.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                  {benefitOptions.map((b) => {
                    const checked = selectedBenefitIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className="flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 transition hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: checked ? 'var(--primary)' : 'var(--border-main)',
                          backgroundColor: checked ? 'var(--primary-light)' : 'var(--bg-card)',
                        }}
                      >
                        <span className="mt-0.5 shrink-0">
                          <Checkbox
                            checked={checked}
                            onChange={(c) => {
                              setSelectedBenefitIds((prev) =>
                                c ? [...prev, b.id] : prev.filter((id) => id !== b.id)
                              );
                            }}
                          />
                        </span>
                        <span className="flex flex-col">
                          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{b.name}</span>
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {b.code} · {b.employeeType} · ₹{b.amount.toFixed(2)}/mo
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </SectionCard>

      <ConfirmDialog
        title="Discard this new employee?"
        message="Nothing has been saved yet. Leaving now throws away everything entered so far."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        isOpen={confirmDiscard}
        onConfirm={() => {
          savedRef.current = true; // nothing to protect once the user chose to discard
          router.push('/employees');
        }}
        onClose={() => setConfirmDiscard(false)}
      />
    </form>
  );
}
