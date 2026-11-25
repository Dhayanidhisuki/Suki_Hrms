/**
 * Bulk Upload — segment-wise Excel import. One sheet per Employee-page tab
 * (Basic, Job Profile, Personal & Contact, Education, Experience, Passport,
 * Dependents, Emergency Contacts, Benefits, Assets, Skills, KYC &
 * Statutory), joined by a Device ID (Biometric) column. See
 * docs/EMPLOYEE_EXCEL_IMPORT_PLAN_2026-09-18.md. CTC and Salary are not
 * part of bulk upload — both are entered afterward from the employee's own
 * profile page (CTC tab, Salary Details tab).
 *
 * Flow: download template → upload → client-side validation report (no
 * writes yet) → download error file to fix and re-upload, or import the
 * employees that passed. Each employee is written with the same section
 * APIs the Employee page itself uses (POST/PUT /basic, PUT /job-profile,
 * PUT /personal, PUT /contact, PUT /passport, POST /education, /experience,
 * /dependents, /emergency-contacts, /assets, /skills, PUT /benefits, PUT
 * /kyc) so it shares their validation and side effects instead of
 * duplicating them.
 *
 * These are many separate requests per employee, not one transaction — if
 * Basic succeeds but a later sheet fails, the employee record already
 * exists; it's reported as PARTIAL rather than silently lost, and can be
 * completed from the employee's own profile page or by re-running the
 * import with that person's Device ID. The mandatory sheets (Basic, Job
 * Profile, KYC) are attempted in parallel after Basic succeeds; the
 * optional/repeatable sheets are then attempted the same way, and a bad
 * repeatable row never blocks its siblings.
 */

'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  KPICard,
  KPIGrid,
  PageHeader,
  PreviewButton,
  SectionCard,
  StatusBadge,
  type BadgeTone,
  type Column,
} from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import FilePicker from '@/components/ui/FilePicker';
import { fetchAllMaster, fetchCostCentres, fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import {
  buildTemplateWorkbook,
  templateReferenceColumns,
  parseImportWorkbook,
  validateBatch,
  buildErrorWorkbook,
  type BulkImportMasters,
  type EmployeeImportRow,
} from '@/lib/employee-bulk-import';

type Phase = 'basic' | 'jobProfile' | 'kyc';
type PhaseStatus = 'pending' | 'ok' | 'failed' | 'skipped';
type RowState = 'blocked' | 'ready' | 'running' | 'imported' | 'partial' | 'failed';

interface RuntimeRow {
  data: EmployeeImportRow;
  state: RowState;
  resolvedEmployeeId?: number;
  resolvedEmployeeCode?: string;
  phase: Record<Phase, PhaseStatus>;
  phaseError: Partial<Record<Phase, string>>;
  extraErrors: string[]; // failures on optional/repeatable sheets during the actual write
}

const TEMPLATE_FILENAME = 'employee-bulk-upload-template.xlsx';
const ERROR_FILENAME = 'employee-bulk-upload-errors.xlsx';

/** A SheetJS workbook as an .xlsx Blob — what XLSX.writeFile would save. */
function xlsxBlob(wb: XLSX.WorkBook): Blob {
  return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
}
const PHASES: Phase[] = ['basic', 'jobProfile', 'kyc'];
const PHASE_LABEL: Record<Phase, string> = { basic: 'Basic', jobProfile: 'Job Profile', kyc: 'KYC' };

/** Mirrors the "Read Me First" sheet built into the template — keep the two in sync. */
const SHEET_GUIDE: { sheet: string; mandatory: boolean; rows: 'One' | 'Many'; covers: string }[] = [
  { sheet: 'Basic', mandatory: true, rows: 'One', covers: 'Name, company, department, designation, join date, reporting manager, probation/confirmation' },
  { sheet: 'Job Profile', mandatory: true, rows: 'One', covers: 'Wage type, payment mode, PF/ESI/bonus/LTA flags, overtime rules, leave allowance' },
  { sheet: 'Personal & Contact', mandatory: false, rows: 'One', covers: 'Date of birth, gender, marital status, permanent and present address' },
  { sheet: 'Education', mandatory: false, rows: 'Many', covers: 'Qualifications — one row per qualification' },
  { sheet: 'Experience', mandatory: false, rows: 'Many', covers: 'Previous employment — one row per past employer' },
  { sheet: 'Passport', mandatory: false, rows: 'One', covers: 'Passport number and validity, if applicable' },
  { sheet: 'Dependents', mandatory: false, rows: 'Many', covers: 'Family members marked as dependents — one row per person' },
  { sheet: 'Emergency Contacts', mandatory: false, rows: 'Many', covers: 'Who to contact in an emergency — one row per contact' },
  { sheet: 'Benefits', mandatory: false, rows: 'Many', covers: 'Benefit rates assigned to this employee — one row per benefit, by its code' },
  { sheet: 'Assets', mandatory: false, rows: 'Many', covers: 'Company assets issued to this employee — one row per asset' },
  { sheet: 'Skills', mandatory: false, rows: 'Many', covers: 'Skill / machine / operation proficiency — one row per skill' },
  { sheet: 'KYC & Statutory', mandatory: true, rows: 'One', covers: 'Bank account and IFSC (required for payroll); PAN and Aadhaar can be added later' },
];

function initRuntime(rows: EmployeeImportRow[]): RuntimeRow[] {
  return rows.map((data) => ({
    data,
    state: data.blocked ? 'blocked' : 'ready',
    phase: { basic: 'pending', jobProfile: 'pending', kyc: 'pending' },
    phaseError: {},
    extraErrors: [],
  }));
}

async function callApi(url: string, method: 'POST' | 'PUT', body: unknown): Promise<{ ok: boolean; data: { error?: string; id?: number; employeeCode?: string } }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/** Error text, or null when the employee is now (or already was) in the cost centre. */
async function changeCostCentre(employeeId: number, costCentreId: number): Promise<string | null> {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const res = await fetch('/api/masters/cost-structure/assign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ employeeIds: [employeeId], effectiveFrom: today, costCentreId }),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; results?: { ok: boolean; message: string | null }[] };
  if (!res.ok) return json.error ?? 'failed';
  const result = json.results?.[0];
  return result?.ok ? null : (result?.message ?? 'failed');
}

export default function BulkUploadEmployeesPage() {
  const [downloading, setDownloading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [rows, setRows] = useState<RuntimeRow[]>([]);
  const [mastersCache, setMastersCache] = useState<BulkImportMasters | null>(null);
  const [allEmployees, setAllEmployees] = useState<EmployeeRef[]>([]);
  const [importing, setImporting] = useState(false);
  const [sheetsSeen, setSheetsSeen] = useState<string[]>([]);
  const [blankCodeCount, setBlankCodeCount] = useState(0);
  const [showHelp, setShowHelp] = useState(true);
  const [fileName, setFileName] = useState<string | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [hasRun, setHasRun] = useState(false);
  const importRunRef = useRef(false);

  // Closing the tab mid-batch abandons it half-written — arm the browser's
  // own prompt only while a run is in progress.
  useEffect(() => {
    if (!importing) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [importing]);

  const loadMasters = useMemo(
    () => async (): Promise<{ masters: BulkImportMasters; employees: EmployeeRef[] }> => {
      const [
        companies, units, departments, subDepartments, designations, employeeTypes, categories, grades, levels,
        assetMasters, benefitRates, costCentres, managers, employees,
      ] = await Promise.all([
        fetchAllMaster('companies'),
        fetchAllMaster('units'),
        fetchAllMaster('departments'),
        fetchAllMaster('sub-departments'),
        fetchAllMaster('designations'),
        fetchAllMaster('employee-types'),
        fetchAllMaster('categories'),
        fetchAllMaster('grades'),
        fetchAllMaster('levels'),
        fetchAllMaster('asset-masters'),
        fetchAllMaster('benefit-rates'),
        fetchCostCentres(),
        fetchEmployeeRefs(undefined, true),
        fetchEmployeeRefs(undefined, false),
      ]);
      // Managers: active employees only. Everyone (inactive too) is needed to know which Device IDs already exist.
      const masters: BulkImportMasters = {
        companies, units, departments, subDepartments, designations, employeeTypes, categories, grades, levels,
        assetMasters, benefitRates, costCentres, reportingManagers: managers,
      };
      setMastersCache(masters);
      setAllEmployees(employees);
      return { masters, employees };
    },
    []
  );

  /** The template workbook as a Blob — shared by Download and the in-app Preview. */
  const templateBlob = async (): Promise<Blob> => {
    const { masters } = await loadMasters();
    // The styled template is built server-side (exceljs can't run in the
    // browser); if that fails, fall back to the plain one built here —
    // same sheets and columns, just unstyled.
    const res = await fetch('/api/employees/bulk-upload/template', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceColumns: templateReferenceColumns(masters) }),
    }).catch(() => null);
    if (!res?.ok) return xlsxBlob(buildTemplateWorkbook(masters));
    return res.blob();
  };

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      saveBlob(await templateBlob(), TEMPLATE_FILENAME);
    } finally {
      setDownloading(false);
    }
  };

  const handleFile = async (file: File) => {
    setFileError(null);
    setRows([]);
    setParsing(true);
    try {
      const { masters, employees } = mastersCache && allEmployees.length ? { masters: mastersCache, employees: allEmployees } : await loadMasters();
      // Device ID (Biometric) is the sole join key now — an employee is
      // "existing" only if this Device ID is already stored as their
      // oldEmployeeCode, never by matching the real employeeCode.
      const existingCodes = new Set<string>();
      for (const e of employees) {
        if (e.oldEmployeeCode) existingCodes.add(e.oldEmployeeCode.toUpperCase());
      }
      const buf = await file.arrayBuffer();
      const { rows: parsedRows, sheetsFound, blankCodeRows } = parseImportWorkbook(buf, masters, existingCodes);
      if (parsedRows.length === 0) {
        setFileError('No rows found — check that the workbook still has the Basic, Job Profile and KYC & Statutory sheets with a Device ID (Biometric) on every row.');
        return;
      }
      validateBatch(parsedRows);
      setSheetsSeen(sheetsFound);
      setBlankCodeCount(blankCodeRows.length);
      setRows(initRuntime(parsedRows));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to read the uploaded file');
    } finally {
      setParsing(false);
    }
  };

  const codeToExistingId = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of allEmployees) {
      if (e.oldEmployeeCode) map.set(e.oldEmployeeCode.toUpperCase(), e.id);
    }
    return map;
  }, [allEmployees]);

  const errorWorkbook = () => {
    if (!mastersCache) return null;
    const failing = rows.filter((r) => r.state !== 'imported').map((r) => r.data);
    if (failing.length === 0) return null;
    return buildErrorWorkbook(failing, mastersCache);
  };

  const downloadErrorFile = () => {
    const wb = errorWorkbook();
    if (wb) XLSX.writeFile(wb, ERROR_FILENAME);
  };

  /** Writes every optional/repeatable sheet for one employee; each item is independent — one failing row never blocks another. */
  async function writeOptionalSheets(employeeId: number, d: EmployeeImportRow): Promise<string[]> {
    const errors: string[] = [];
    const tasks: Promise<void>[] = [];

    if (d.personal.payload) {
      tasks.push(
        callApi(`/api/employees/${employeeId}/personal`, 'PUT', d.personal.payload.personal).then(({ ok, data }) => {
          if (!ok) errors.push(`Personal: ${data.error ?? 'failed'}`);
        })
      );
      tasks.push(
        callApi(`/api/employees/${employeeId}/contact`, 'PUT', d.personal.payload.contact).then(({ ok, data }) => {
          if (!ok) errors.push(`Contact: ${data.error ?? 'failed'}`);
        })
      );
    }
    if (d.passport.payload) {
      tasks.push(
        callApi(`/api/employees/${employeeId}/passport`, 'PUT', d.passport.payload).then(({ ok, data }) => {
          if (!ok) errors.push(`Passport: ${data.error ?? 'failed'}`);
        })
      );
    }
    if (d.benefits.some((b) => b.payload)) {
      const benefitRateIds = d.benefits.filter((b) => b.payload).map((b) => b.payload!.benefitRateId);
      tasks.push(
        callApi(`/api/employees/${employeeId}/benefits`, 'PUT', { benefitRateIds }).then(({ ok, data }) => {
          if (!ok) errors.push(`Benefits: ${data.error ?? 'failed'}`);
        })
      );
    }

    const repeatable: { name: string; url: string; items: { payload?: unknown }[] }[] = [
      { name: 'Education', url: `/api/employees/${employeeId}/education`, items: d.education },
      { name: 'Experience', url: `/api/employees/${employeeId}/experience`, items: d.experience },
      { name: 'Dependents', url: `/api/employees/${employeeId}/dependents`, items: d.dependents },
      { name: 'Emergency Contacts', url: `/api/employees/${employeeId}/emergency-contacts`, items: d.emergencyContacts },
      { name: 'Assets', url: `/api/employees/${employeeId}/assets`, items: d.assets },
      { name: 'Skills', url: `/api/employees/${employeeId}/skills`, items: d.skills },
    ];
    for (const group of repeatable) {
      for (const item of group.items) {
        if (!item.payload) continue; // already flagged as a warning at parse/validate time
        tasks.push(
          callApi(group.url, 'POST', item.payload).then(({ ok, data }) => {
            if (!ok) errors.push(`${group.name}: ${data.error ?? 'failed'}`);
          })
        );
      }
    }

    await Promise.allSettled(tasks);
    return errors;
  }

  const runImport = async () => {
    // Synchronous re-entry guard: `importing` state alone leaves a gap
    // before the re-render in which a double-click could start the loop
    // twice — and this import is not transactional.
    if (importRunRef.current) return;
    importRunRef.current = true;
    const total = rows.filter((r) => r.state !== 'blocked').length;
    setProgress({ done: 0, total });
    setImporting(true);
    try {
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].state === 'blocked') continue;
        setProgress((p) => ({ ...p, done: p.done + 1 }));
        setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, state: 'running' } : r)));

        const row = rows[i];
        const d = row.data;
        let employeeId: number | undefined;
        let employeeCode: string | undefined;
        const phase: Record<Phase, PhaseStatus> = { basic: 'pending', jobProfile: 'pending', kyc: 'pending' };
        const phaseError: Partial<Record<Phase, string>> = {};

        // ── Basic (create or update) ──
        try {
          if (d.isNewEmployee) {
            const { ok, data } = await callApi('/api/employees', 'POST', {
              ...d.basic.payload,
              costCentreId: d.basic.payload?.costCentreId ?? d.basic.payload?.defaultCostCentreId,
            });
            if (!ok) throw new Error(data.error ?? 'Failed to create employee');
            employeeId = data.id;
            employeeCode = data.employeeCode;
          } else {
            const existingId = codeToExistingId.get(d.code.toUpperCase());
            if (!existingId) throw new Error('Device ID not found among existing employees');
            // Kept for older servers: the system code goes along unchanged; the sheet only carries the Device ID.
            const existingRef = allEmployees.find((e) => e.id === existingId)?.employeeCode;
            const { ok, data } = await callApi(`/api/employees/${existingId}/basic`, 'PUT', { ...d.basic.payload, employeeCode: existingRef });
            if (!ok) throw new Error(data.error ?? 'Failed to update employee');
            employeeId = existingId;
            employeeCode = d.code;
          }
          phase.basic = 'ok';
        } catch (err) {
          phase.basic = 'failed';
          phaseError.basic = err instanceof Error ? err.message : 'Failed';
          phase.jobProfile = phase.kyc = 'skipped';
          setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, state: 'failed', phase, phaseError } : r)));
          continue;
        }

        // ── Job Profile, KYC — independent, both attempted even if one fails ──
        const results = await Promise.allSettled([
          callApi(`/api/employees/${employeeId}/job-profile`, 'PUT', d.jobProfile.payload),
          callApi(`/api/employees/${employeeId}/kyc`, 'PUT', d.kyc.payload),
        ]);

        (['jobProfile', 'kyc'] as Phase[]).forEach((p, idx) => {
          const settled = results[idx];
          if (settled.status === 'fulfilled' && settled.value.ok) {
            phase[p] = 'ok';
          } else {
            phase[p] = 'failed';
            phaseError[p] =
              settled.status === 'fulfilled' ? settled.value.data?.error ?? 'Failed' : settled.reason instanceof Error ? settled.reason.message : 'Failed';
          }
        });

        const extraErrors = employeeId ? await writeOptionalSheets(employeeId, d) : [];
        // Existing employee with a cost centre in the sheet: a dated job change from today (nothing when it is already theirs).
        if (employeeId && !d.isNewEmployee && d.basic.payload?.costCentreId) {
          const error = await changeCostCentre(employeeId, d.basic.payload.costCentreId);
          if (error) extraErrors.push(`Cost Centre: ${error}`);
        }

        const allOk = PHASES.every((p) => phase[p] === 'ok') && extraErrors.length === 0;
        const finalState: RowState = allOk ? 'imported' : 'partial';

        setRows((prev) =>
          prev.map((r, idx) =>
            idx === i ? { ...r, state: finalState, resolvedEmployeeId: employeeId, resolvedEmployeeCode: employeeCode, phase, phaseError, extraErrors } : r
          )
        );
      }
    } finally {
      setImporting(false);
      setHasRun(true);
      importRunRef.current = false;
    }
  };

  const blockedCount = rows.filter((r) => r.state === 'blocked').length;
  const readyCount = rows.filter((r) => r.state === 'ready').length;
  const importedCount = rows.filter((r) => r.state === 'imported').length;
  const partialCount = rows.filter((r) => r.state === 'partial').length;
  const failedCount = rows.filter((r) => r.state === 'failed').length;
  const finishedCount = importedCount + partialCount + failedCount;
  const newCount = rows.filter((r) => r.state === 'ready' && r.data.isNewEmployee).length;
  const updateCount = readyCount - newCount;

  const STATE_LABEL: Record<RowState, string> = {
    blocked: 'Blocked', ready: 'Ready', running: 'Importing…', imported: 'Imported', partial: 'Partial', failed: 'Failed',
  };
  const STATE_TONE: Record<RowState, BadgeTone> = {
    blocked: 'danger', ready: 'neutral', running: 'warning', imported: 'success', partial: 'warning', failed: 'danger',
  };
  const CELL_TONE: Record<string, BadgeTone> = {
    ok: 'success', missing: 'danger', error: 'danger', failed: 'danger', pending: 'neutral', skipped: 'neutral',
  };

  /** Per-sheet status for one row — the same rule the table cells use. */
  const phaseCell = (r: RuntimeRow, p: Phase): string => {
    if (r.state !== 'blocked') return r.phase[p];
    const presence: Record<Phase, { present: boolean; errors: string[] }> = {
      basic: r.data.basic, jobProfile: r.data.jobProfile, kyc: r.data.kyc,
    };
    return !presence[p].present ? 'missing' : presence[p].errors.length > 0 ? 'error' : 'ok';
  };
  const failedSheets = (r: RuntimeRow): string[] => [
    ...PHASES.filter((p) => phaseCell(r, p) !== 'ok' && phaseCell(r, p) !== 'pending').map((p) => PHASE_LABEL[p]),
    ...r.extraErrors.map((e) => e.split(':')[0]),
  ];
  const rowDetails = (r: RuntimeRow): string[] =>
    r.state === 'blocked'
      ? r.data.blockReasons
      : [...Object.entries(r.phaseError).map(([p, e]) => `${PHASE_LABEL[p as Phase]}: ${e}`), ...r.extraErrors].length
        ? [...Object.entries(r.phaseError).map(([p, e]) => `${PHASE_LABEL[p as Phase]}: ${e}`), ...r.extraErrors]
        : r.data.warnings;

  /** Result CSV from the finished run: one line per employee, which sheets failed, and why. */
  const resultCsvBlob = () => {
    const header = ['Device ID (Biometric)', 'Name', 'New?', 'Result', 'Failed sheets', 'Details'];
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = rows.map((r) => [
      r.resolvedEmployeeCode ?? r.data.code,
      r.data.displayName,
      r.data.isNewEmployee ? 'Yes' : 'No',
      STATE_LABEL[r.state],
      failedSheets(r).join('; '),
      rowDetails(r).join('; '),
    ]);
    const csv = [header, ...lines].map((l) => l.map(esc).join(',')).join('\r\n');
    return new Blob([csv], { type: 'text/csv;charset=utf-8' });
  };
  const resultCsvName = `employee-bulk-upload-result-${new Date().toISOString().slice(0, 10)}.csv`;

  const downloadResultCsv = () => saveBlob(resultCsvBlob(), resultCsvName);

  type TableRow = RuntimeRow & { id: number };
  const tableRows: TableRow[] = rows.map((r, id) => ({ ...r, id }));

  const columns: Column<TableRow>[] = [
    { key: 'code', label: 'Device ID (Biometric)', className: 'font-medium', stickyWidth: 150, render: (r) => r.resolvedEmployeeCode ?? r.data.code },
    { key: 'name', label: 'Name', render: (r) => r.data.displayName },
    { key: 'new', label: 'New?', render: (r) => (r.data.isNewEmployee ? 'Yes' : 'No') },
    {
      key: 'state',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={STATE_TONE[r.state]} dot>
          {STATE_LABEL[r.state]}
        </StatusBadge>
      ),
    },
    ...PHASES.map<Column<TableRow>>((p) => ({
      key: p,
      label: PHASE_LABEL[p],
      render: (r) => {
        const v = phaseCell(r, p);
        return <StatusBadge tone={CELL_TONE[v] ?? 'neutral'}>{v}</StatusBadge>;
      },
    })),
    {
      key: 'details',
      label: 'Details',
      render: (r) => {
        const items = rowDetails(r);
        if (items.length === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return (
          <ul className="max-w-md list-disc space-y-0.5 pl-4 text-xs" style={{ color: 'var(--text-muted)' }}>
            {items.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        );
      },
    },
  ];

  const importDisabled = importing || hasRun || readyCount === 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Profile"
        title="Bulk Upload Employees"
        description="Download the segment-wise template — one sheet per Employee page tab — fill one row per employee per sheet keyed by Device ID (Biometric), then upload it here. Basic, Job Profile and KYC & Statutory are mandatory for every employee; the rest are optional. CTC and Salary are entered afterward from each employee's own profile page."
        actions={
          <Button variant="secondary" onClick={() => (window.location.href = '/employees')}>
            Back to Employee Master
          </Button>
        }
      />

      <SectionCard
        title="How to fill this in"
        actions={
          <Button variant="ghost" size="sm" onClick={() => setShowHelp((v) => !v)}>
            {showHelp ? 'Hide' : 'Show'}
          </Button>
        }
      >
        {showHelp && (
          <div className="space-y-4 text-sm" style={{ color: 'var(--text-primary)' }}>
            <ol className="list-decimal list-inside space-y-1.5" style={{ color: 'var(--text-muted)' }}>
              <li>
                Start with the <strong style={{ color: 'var(--text-primary)' }}>Basic</strong> sheet — every other sheet is
                matched to it by the <strong style={{ color: 'var(--text-primary)' }}>Device ID (Biometric)</strong> column.
              </li>
              <li>
                Use the same Device ID on every sheet you fill in for that person — it works whether they&apos;re a brand-new
                joiner or already in the system.
              </li>
              <li>A Device ID that matches an existing employee updates them; one that doesn&apos;t creates a new employee (their real Employee Code is generated by the system). Two Basic rows sharing a Device ID are rejected as a duplicate.</li>
              <li>The 3 sheets marked <strong style={{ color: 'var(--color-danger)' }}>Mandatory</strong> below need one row per employee, or that employee is not imported. CTC and Salary are not part of this upload — enter those afterward from the employee&apos;s own profile page.</li>
              <li>The rest are optional — leave a sheet blank for someone if it does not apply. Several can have more than one row per employee (add as many rows as needed, repeating the Device ID).</li>
              <li>
                For Company / Department / Designation / Employee Type / Category / Grade / Level / Cost Centre / Asset Type, type the
                name exactly as it appears on the <strong style={{ color: 'var(--text-primary)' }}>Reference Lists</strong>{' '}
                sheet — copy-paste from there is safest.
              </li>
              <li>Dates go in YYYY-MM-DD. Yes/No columns take the word &quot;Yes&quot; or &quot;No&quot;.</li>
              <li>Upload the filled file below — nothing is saved yet. You get a report first, per employee, per sheet.</li>
              <li>
                Anyone marked <strong style={{ color: 'var(--color-danger)' }}>Blocked</strong> was not imported.{' '}
                <strong style={{ color: 'var(--text-primary)' }}>Download Error File</strong> — it&apos;s this same template
                with only the people still needing fixes, showing exactly what&apos;s wrong. Fix those cells and upload it
                again.
              </li>
            </ol>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                    <th className="py-1.5 pr-4">Sheet</th>
                    <th className="py-1.5 pr-4">Mandatory?</th>
                    <th className="py-1.5 pr-4">Rows / employee</th>
                    <th className="py-1.5 pr-4">Covers</th>
                  </tr>
                </thead>
                <tbody>
                  {SHEET_GUIDE.map((s) => (
                    <tr key={s.sheet} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className="py-1.5 pr-4 font-medium">{s.sheet}</td>
                      <td className="py-1.5 pr-4">
                        <StatusBadge tone={s.mandatory ? 'danger' : 'neutral'}>{s.mandatory ? 'Mandatory' : 'Optional'}</StatusBadge>
                      </td>
                      <td className="py-1.5 pr-4" style={{ color: 'var(--text-muted)' }}>{s.rows}</td>
                      <td className="py-1.5 pr-4" style={{ color: 'var(--text-muted)' }}>{s.covers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              The same instructions are built into the workbook itself, on its first sheet — &quot;Read Me First&quot; —
              so they travel with the file even if someone else opens it later.
            </p>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Step 1 — Download template">
        <div className="flex flex-wrap items-center gap-2">
          <PreviewButton size="md" source={templateBlob} title="Employee bulk upload template" fileName={TEMPLATE_FILENAME} />
          <Button variant="primary" onClick={downloadTemplate} loading={downloading} leftIcon={<Icon name="download" size={16} />}>
            {downloading ? 'Preparing…' : 'Download Excel Template'}
          </Button>
        </div>
      </SectionCard>

      <SectionCard title="Step 2 — Upload filled template">
        <div className="space-y-3">
          <FilePicker
            accept=".xlsx,.xls"
            fileName={fileName}
            hint="Excel workbook (.xlsx / .xls) built from the template above — nothing is saved on upload"
            onChange={(f) => {
              setFileName(f?.name ?? null);
              if (f) handleFile(f);
            }}
          />
          {parsing && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Reading and validating…</p>}
          {fileError && <Alert tone="danger">{fileError}</Alert>}
          {blankCodeCount > 0 && (
            <Alert tone="warning">
              {blankCodeCount} row{blankCodeCount !== 1 ? 's' : ''} had a blank Device ID (Biometric) and could not be matched to anyone — skipped.
              (A new employee on the Basic sheet with a blank Device ID is given the next Emp ID automatically; other sheets are linked by Device ID.)
            </Alert>
          )}
          {rows.length > 0 && sheetsSeen.length < 3 && (
            <Alert tone="warning">
              Only found sheet(s): {sheetsSeen.join(', ') || 'none'}. Missing mandatory sheets are treated as missing for every
              employee.
            </Alert>
          )}
        </div>
      </SectionCard>

      {rows.length > 0 && (
        <>
          <KPIGrid columns={finishedCount > 0 ? 4 : 3}>
            <KPICard label="Found" value={rows.length} tone="info" subtitle="employees in the workbook" />
            <KPICard label="Ready" value={readyCount} tone={readyCount > 0 ? 'success' : 'warning'} subtitle={`${newCount} new · ${updateCount} update${updateCount === 1 ? '' : 's'}`} />
            <KPICard label="Blocked" value={blockedCount} tone={blockedCount > 0 ? 'danger' : 'success'} subtitle="not imported — see Details" />
            {finishedCount > 0 && (
              <KPICard
                label="Result"
                value={`${importedCount} / ${partialCount} / ${failedCount}`}
                tone={failedCount + partialCount > 0 ? 'warning' : 'success'}
                subtitle="imported / partial / failed"
              />
            )}
          </KPIGrid>

          <SectionCard
            title="Step 3 — Review & import"
            count={rows.length}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {importing && (
                  <span className="text-sm font-medium" style={{ color: 'var(--color-warning)' }}>
                    Importing {progress.done} of {progress.total}…
                  </span>
                )}
                <PreviewButton
                  size="md"
                  disabled={blockedCount + failedCount + partialCount === 0}
                  source={async () => {
                    const wb = errorWorkbook();
                    if (!wb) throw new Error('No failing rows to show.');
                    return xlsxBlob(wb);
                  }}
                  title="Employee bulk upload — error file"
                  fileName={ERROR_FILENAME}
                />
                <Button variant="secondary" onClick={downloadErrorFile} disabled={blockedCount + failedCount + partialCount === 0} leftIcon={<Icon name="download" size={16} />}>
                  Download Error File
                </Button>
                {finishedCount > 0 && !importing && (
                  <>
                    <PreviewButton size="md" source={async () => resultCsvBlob()} title="Employee bulk upload — result" fileName={resultCsvName} />
                    <Button variant="secondary" onClick={downloadResultCsv} leftIcon={<Icon name="download" size={16} />}>
                      Download Result (CSV)
                    </Button>
                  </>
                )}
                <Button variant="primary" onClick={() => setConfirmImport(true)} disabled={importDisabled} loading={importing}>
                  {importing
                    ? `Importing ${progress.done} of ${progress.total}…`
                    : hasRun
                      ? 'Import finished'
                      : `Import ${readyCount} Employee${readyCount !== 1 ? 's' : ''}`}
                </Button>
              </div>
            }
            flush
          >
            <DataTable variant="card" columns={columns} data={tableRows} rowKey={(r) => r.id} emptyMessage="No rows." />
          </SectionCard>
        </>
      )}

      <ConfirmDialog
        title={`Import ${readyCount} employee${readyCount !== 1 ? 's' : ''}?`}
        confirmLabel={`Import ${readyCount} Employee${readyCount !== 1 ? 's' : ''}`}
        isOpen={confirmImport}
        onConfirm={runImport}
        onClose={() => setConfirmImport(false)}
        message={
          <span className="block space-y-2">
            <span className="block">
              This creates <strong style={{ color: 'var(--text-primary)' }}>{newCount}</strong> new employee record{newCount === 1 ? '' : 's'} and
              updates <strong style={{ color: 'var(--text-primary)' }}>{updateCount}</strong>, and writes their Job Profile and KYC
              (plus any optional sheets).
            </span>
            <span className="block" style={{ color: 'var(--color-danger-text)' }}>
              It can&apos;t be undone from here. The import is not one transaction: a sheet that fails after Basic leaves that
              employee partially imported — you&apos;ll see exactly which sheets in the result.
            </span>
          </span>
        }
      />
    </div>
  );
}
